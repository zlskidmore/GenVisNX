"""
═══════════════════════════════════════════════════════════════════
 cn_generic.py · Read a cohort's calls from one tab-separated table
═══════════════════════════════════════════════════════════════════

 WHO IT'S FOR
   Anyone who already assembled their copy-number calls in R or Python
   and saved one table for the whole cohort, e.g.

     sample   chromosome   start      end         event
     S001     7            140000001  141500000   Deletion
     S002     chr7         139800001  152000000   loss
     S003     8            100000001  145138636   Amplification

   or, instead of `event`, an integer `total_cn` column.

 WHAT IT DOES (in order)
   1. Read every column as text, lower-case the headers
   2. Rename common spellings to our names   (chromosome → chrom, …)
   3. Check we have what we need             (and why, if not)
   4. Convert types                          ("1.4e8" → 140000000)
   5. Coordinates → 0-based half-open        (YOU say which the file uses)
   6. Chromosome names → "chr1"…"chrY"
   7. Direction: from the label, or from total_cn vs the normal copy number
   8. Validate against the manifest and the genome build
   9. Return CN_CALLS_SCHEMA

 WHY YOU MUST STATE `coordinates`
   A table can't tell us whether it's 1-based or 0-based. Both look like
   plain numbers. Guessing wrong shifts every call by one base, which is
   invisible in a plot but changes which samples a click returns at a
   boundary. So the reader has no default: you have to say.
   (Tables from R / GenomicRanges are almost always "one_based_closed".)

 R ANALOGY
   fread() → setnames() → a few := conversions → stopifnot().
═══════════════════════════════════════════════════════════════════
"""

from pathlib import Path

import polars as pl

from genvisnx.cn_records import (
    Coordinates,
    direction_from_label,
    direction_from_total_cn,
    normalize_chroms,
    read_tsv_as_text,
    rename_by_alias,
    to_half_open,
    validate_calls,
)
from genvisnx.schema import CN_CALLS_SCHEMA

# ─────────────────────────────────────────────────────────────────
#  Column spellings we accept (all compared lower-case)
# ─────────────────────────────────────────────────────────────────
COLUMN_ALIASES = {
    "caller":    ["caller"],
    "sample_id": ["sample_id", "sample", "sampleid", "id", "tumor_sample_barcode"],
    "chrom":     ["chrom", "chr", "chromosome", "seqnames", "contig"],
    "start":     ["start", "loc.start", "start_position"],
    "end":       ["end", "loc.end", "end_position"],
    "label":     ["direction", "event", "call", "event_class", "class", "type", "cnv_type"],
    "total_cn":  ["total_cn", "cn", "copy_number", "tcn"],
    "minor_cn":  ["minor_cn", "cn_minor", "lcn"],
    "log2":      ["log2", "log2_ratio", "log2r", "seg.mean", "segment_mean"],
    "filter":    ["filter"],
}


def read_generic_calls(
    path: str | Path,
    samples: pl.DataFrame,
    coordinates: Coordinates,
    genome: str = "GRCh38",
    caller: str | None = None,
) -> pl.DataFrame:
    """Read a cohort-wide calls table into CN_CALLS_SCHEMA.

    Args:
        path:        the TSV file
        samples:     the manifest, from read_manifest()
        coordinates: "one_based_closed" or "zero_based_half_open" (no default, on purpose)
        genome:      "GRCh38" or "GRCh37"; used to check calls fit on their chromosome
        caller:      name to use if the file has no `caller` column
    """
    path = Path(path)
    source = path.name

    # ── 1 + 2. Read as text, rename to our column names ──────────
    df = rename_by_alias(read_tsv_as_text(path), COLUMN_ALIASES, source)

    # ── 3. What do we have? ──────────────────────────────────────
    missing = [c for c in ["sample_id", "chrom", "start", "end"] if c not in df.columns]
    if missing:
        raise ValueError(f"{source}: missing column(s) {missing}")

    if "label" not in df.columns and "total_cn" not in df.columns:
        # A log2-only table describes the SIGNAL, not a call. Turning it
        # into gains/losses would mean choosing thresholds ourselves,
        # which is the caller's job, not ours.
        raise ValueError(
            f"{source}: needs an event column (gain/loss/…) or a total_cn column. "
            "A table with only log2 values can be plotted as signal, but it can't "
            "be counted as gains and losses."
        )

    if "caller" not in df.columns:
        if caller is None:
            raise ValueError(f"{source}: no `caller` column, so pass caller=… (e.g. 'generic')")
        df = df.with_columns(pl.lit(caller).alias("caller"))

    #   Optional columns: add as empty (null) so later steps can rely on them
    for col in ["label", "total_cn", "minor_cn", "log2", "filter"]:
        if col not in df.columns:
            df = df.with_columns(pl.lit(None, dtype=pl.String).alias(col))

    # ── 4. Types ─────────────────────────────────────────────────
    #   Text → Float64 first, so "1.4e8" and "3.0" both parse, then
    #   round to a whole number for the integer columns.
    def whole_number(col: str) -> pl.Expr:
        return pl.col(col).cast(pl.Float64).round(0).cast(pl.Int64)

    df = (
        df.with_row_index("call_id")                     # 0, 1, 2 … in file order
        .with_columns(
            pl.col("call_id").cast(pl.Int64),
            pl.col("caller").str.strip_chars().str.to_lowercase(),
            pl.col("sample_id").str.strip_chars(),
            whole_number("start"),
            whole_number("end"),
            whole_number("total_cn"),
            whole_number("minor_cn"),
            pl.col("log2").cast(pl.Float64),
            pl.lit(source).alias("source"),
        )
    )

    # ── 5. Coordinates → [start, end) ────────────────────────────
    df = to_half_open(df, coordinates)

    # ── 6. Chromosome names ──────────────────────────────────────
    df = normalize_chroms(df, source)

    # ── 7. Direction ─────────────────────────────────────────────
    #   The caller's label wins when there is one. Otherwise compare
    #   the integer copy number with the normal copy number.
    if df["label"].drop_nulls().len() > 0:
        df = direction_from_label(df, "label", source)
    else:
        df = df.with_columns(pl.lit(None, dtype=pl.String).alias("event_class"))
        df = direction_from_total_cn(df, samples)

    # ── 8. Validate ──────────────────────────────────────────────
    validate_calls(df, samples, genome)

    # ── 9. Exactly the schema's columns, in its order ────────────
    return df.select(list(CN_CALLS_SCHEMA))

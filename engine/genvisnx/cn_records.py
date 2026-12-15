"""
═══════════════════════════════════════════════════════════════════
 cn_records.py · Shared helpers for copy-number readers
═══════════════════════════════════════════════════════════════════

 WHAT'S HERE
   Every copy-number reader (generic TSV now; CNVkit and DRAGEN later)
   needs the same few steps after it has pulled columns out of a file:

     1. to_half_open()          fix the coordinate convention
     2. normalize_chroms()      "1" / "chr1" / "23" → "chr1" / "chrX"
     3. direction_from_label()  "Amplification" → "gain"
        direction_from_total_cn()   total CN 3 on chr7 → "gain";
                                    CN 2, minor CN 0 → "loh"
     4. validate_calls()        catch mistakes loudly, before plotting

   Keeping them here means each reader stays short, and every caller's
   data is cleaned in exactly the same way.

 THE BIG RULE
   We never invent gain/loss calls from log2 values. A call's direction
   comes from the CALLER: either its own label, or its integer copy
   number compared with the normal copy number for that chromosome.

 R ANALOGY
   Think of these as the small utility functions you'd keep in
   R/utils.R of a package and call from each read_*() function.
═══════════════════════════════════════════════════════════════════
"""

import warnings
from pathlib import Path
from typing import Literal

import polars as pl

from genvisnx.genome import CHROM_ORDER, CHROM_LENGTHS, expected_copies_expr, normalize_chrom
from genvisnx.schema import CN_DIRECTIONS, CN_SAMPLE_STATUSES

# The two coordinate conventions a file can use.
#   "one_based_closed"      VCF, IGV .seg, most R / Bioconductor tables
#   "zero_based_half_open"  BED, CNVkit
Coordinates = Literal["one_based_closed", "zero_based_half_open"]


# ═════════════════════════════════════════════════════════════════
#  0. Reading a tab-separated table
# ═════════════════════════════════════════════════════════════════
def read_tsv_as_text(path) -> pl.DataFrame:
    """Read a TSV with every column as text, and lower-cased headers.

    Reading everything as text first (infer_schema=False) means a column
    is never silently guessed as the wrong type. Each reader then converts
    the columns it needs, on purpose. Like fread(colClasses = "character").
    """
    df = pl.read_csv(
        path,
        separator="\t",
        comment_prefix="#",
        infer_schema=False,
        null_values=["", "NA", "NaN", "na", "nan", "null"],
    )
    return df.rename({name: name.strip().lower() for name in df.columns})


def read_table_as_text(path: Path) -> pl.DataFrame:
    """Read a .csv or a tab-separated file, every column as text.

    The extension picks the separator: .csv → comma, anything else → tab.
    Same rules as read_tsv_as_text (lower-cased headers, "#" comments,
    NA/blank → null), so both formats behave identically.
    """
    if path.suffix.lower() != ".csv":
        return read_tsv_as_text(path)
    df = pl.read_csv(
        path,
        separator=",",
        comment_prefix="#",
        infer_schema=False,
        null_values=["", "NA", "NaN", "na", "nan", "null"],
    )
    return df.rename({name: name.strip().lower() for name in df.columns})


def accept_short_id_names(df: pl.DataFrame) -> pl.DataFrame:
    """Let a file say `sample` / `subject` for `sample_id` / `subject_id`.

    If the file has both, the full name is the ID and the short one is
    left alone (it's just another column).
    """
    for short, full in [("sample", "sample_id"), ("subject", "subject_id")]:
        if short in df.columns and full not in df.columns:
            df = df.rename({short: full})
    return df


def rename_by_alias(df: pl.DataFrame, aliases: dict[str, list[str]], source: str) -> pl.DataFrame:
    """Rename columns to our names, accepting several spellings of each.

        aliases = {"chrom": ["chrom", "chr", "chromosome"], ...}

    Two file columns matching the same name (e.g. both "chr" and
    "chromosome") is an error, because we can't know which one is right.
    """
    renames: dict[str, str] = {}
    for ours, spellings in aliases.items():
        found = [col for col in df.columns if col in spellings]
        if len(found) > 1:
            raise ValueError(f"{source}: columns {found} all look like '{ours}'. Keep only one.")
        if found:
            renames[found[0]] = ours
    return df.rename(renames)


# ═════════════════════════════════════════════════════════════════
#  1. Coordinates
# ═════════════════════════════════════════════════════════════════
def to_half_open(df: pl.DataFrame, coordinates: Coordinates) -> pl.DataFrame:
    """Convert `start`/`end` to zero-based, half-open [start, end).

        1-based closed  [11, 40]   bases 11 … 40, counted from 1
        0-based open    [10, 40)   the same 30 bases

    Only `start` moves. `end` already means "the base after the
    interval" once you count from 0.
    """
    if coordinates == "zero_based_half_open":
        return df                                   # nothing to do
    if coordinates == "one_based_closed":
        return df.with_columns(pl.col("start") - 1)

    # Anything else is a typo; say so rather than guess
    raise ValueError(
        f"coordinates must be 'one_based_closed' or 'zero_based_half_open', got {coordinates!r}"
    )


# ═════════════════════════════════════════════════════════════════
#  2. Chromosome names
# ═════════════════════════════════════════════════════════════════
def normalize_chroms(df: pl.DataFrame, source: str) -> pl.DataFrame:
    """Rewrite `chrom` as "chrN" and drop contigs we don't plot.

    Dropped rows (e.g. "chrUn_gl000220", "chrM") are reported with a
    warning so they never disappear silently.
    """
    # ── a. Same spelling everywhere ─────────────────────────────
    df = df.with_columns(
        pl.col("chrom").map_elements(normalize_chrom, return_dtype=pl.String)
    )

    # ── b. Keep chr1–22, X, Y; warn about the rest ──────────────
    keep = pl.col("chrom").is_in(CHROM_ORDER)
    dropped = df.filter(~keep)
    if dropped.height > 0:
        names = sorted(dropped["chrom"].unique().to_list())
        warnings.warn(
            f"{source}: dropped {dropped.height} row(s) on contigs that aren't "
            f"chr1–22, X or Y: {names[:5]}{' …' if len(names) > 5 else ''}"
        )
    return df.filter(keep)


# ═════════════════════════════════════════════════════════════════
#  3. Direction: what recurrence counts
# ═════════════════════════════════════════════════════════════════

# ── 3a. From the caller's own text label ──────────────────────────
#   Labels are lower-cased, and spaces/hyphens become "_", before
#   lookup. So "Deep Deletion", "deep-deletion" and "deep_deletion"
#   all match the same key.
DIRECTION_LABELS = {
    # gains
    "gain": "gain", "gained": "gain", "amp": "gain", "amplification": "gain",
    "dup": "gain", "duplication": "gain",
    # losses
    "loss": "loss", "lost": "loss", "del": "loss", "deletion": "loss",
    "homdel": "loss", "deep_deletion": "loss", "hetloss": "loss",
    # no change in total copy number (copy-neutral LOH counts as neutral)
    "neutral": "neutral", "normal": "neutral", "ref": "neutral",
    "cnloh": "neutral", "cn_loh": "neutral", "loh": "neutral",
}


def _clean_label(column: str) -> pl.Expr:
    """ "Deep Deletion " → "deep_deletion" """
    return (
        pl.col(column)
        .str.strip_chars()
        .str.to_lowercase()
        .str.replace_all(r"[\s\-]+", "_")
    )


def direction_from_label(df: pl.DataFrame, label_column: str, source: str) -> pl.DataFrame:
    """Add `direction` (gain/loss/neutral) and `event_class` from a text label.

    `event_class` keeps the caller's own wording (cleaned), so detail like
    "amplification" vs "gain" isn't lost even though both count as gain.

    Unknown labels raise an error listing them, because silently treating
    "dupl" as neutral would quietly change the plot.
    """
    df = df.with_columns(_clean_label(label_column).alias("event_class"))

    # ── Any labels we don't recognise? ──────────────────────────
    labels = df["event_class"].drop_nulls().unique().to_list()
    unknown = sorted(label for label in labels if label not in DIRECTION_LABELS)
    if unknown:
        raise ValueError(
            f"{source}: don't know whether these event labels are gain or loss: "
            f"{unknown}. Add them to DIRECTION_LABELS in cn_records.py."
        )

    # ── Look each label up (like a named-vector lookup in R) ────
    return df.with_columns(
        pl.col("event_class")
        .replace_strict(DIRECTION_LABELS, default=None, return_dtype=pl.String)
        .alias("direction")
    )


# ── 3b. From the caller's integer total copy number ───────────────
def direction_from_total_cn(calls: pl.DataFrame, samples: pl.DataFrame) -> pl.DataFrame:
    """Add `direction` by comparing `total_cn` with the normal copy number.

        total_cn  >  expected   →  gain
        total_cn  <  expected   →  loss
        total_cn  == expected   →  neutral, unless…
          …and minor_cn == 0    →  loh    copy-neutral loss of heterozygosity:
                                          the right number of copies, but both
                                          from ONE parent. Only where normal is
                                          2 copies (an XY sample's chrX has one
                                          copy, so nothing to lose), and only
                                          if the caller gave a minor copy number
        either one unknown      →  null   (not counted)

    In R:  fcase(cn > exp, "gain", cn < exp, "loss",
                 exp >= 2 & minor == 0, "loh", default = "neutral")

    `expected` is 2 on autosomes and depends on sex on chrX/chrY
    (see expected_copies_expr in genome.py), so we join in each
    sample's sex from the manifest first.
    """
    sexes = samples.select("caller", "sample_id", "sex")

    return (
        calls
        # ── a. Bring in the sample's sex (a left join, like merge(all.x=TRUE))
        .join(sexes, on=["caller", "sample_id"], how="left")
        # ── b. Work out the normal copy number for each row
        .with_columns(expected_copies_expr())
        # ── c. Compare
        .with_columns(
            pl.when(pl.col("total_cn").is_null() | pl.col("expected_cn").is_null())
            .then(pl.lit(None, dtype=pl.String))
            .when(pl.col("total_cn") > pl.col("expected_cn")).then(pl.lit("gain"))
            .when(pl.col("total_cn") < pl.col("expected_cn")).then(pl.lit("loss"))
            .when((pl.col("expected_cn") >= 2) & (pl.col("minor_cn") == 0)).then(pl.lit("loh"))
            .otherwise(pl.lit("neutral"))
            .alias("direction")
        )
        # ── d. Tidy away the helper columns
        .drop("sex", "expected_cn")
    )


# ═════════════════════════════════════════════════════════════════
#  4. Validation: fail loudly, early, and readably
# ═════════════════════════════════════════════════════════════════
def _examples(df: pl.DataFrame, n: int = 5) -> str:
    """A few offending rows, formatted for an error message."""
    cols = [c for c in ["sample_id", "chrom", "start", "end", "direction"] if c in df.columns]
    return "\n" + str(df.select(cols).head(n))


def validate_calls(calls: pl.DataFrame, samples: pl.DataFrame, genome: str) -> None:
    """Raise ValueError listing every problem found in `calls`.

    Checks:
      • start ≥ 0 and end > start           (no empty or negative intervals)
      • end ≤ chromosome length             (catches the wrong genome build)
      • every sample is in the manifest     (no surprise samples)
      • no calls from FAILED samples        (they're outside the denominator)
      • direction is gain / loss / loh / neutral / null
    """
    problems: list[str] = []

    # ── a. Interval sanity ──────────────────────────────────────
    bad = calls.filter((pl.col("start") < 0) | (pl.col("end") <= pl.col("start")))
    if bad.height:
        problems.append(f"{bad.height} call(s) with start < 0 or end ≤ start:{_examples(bad)}")

    # ── b. Past the end of the chromosome? ──────────────────────
    lengths = pl.DataFrame({
        "chrom": list(CHROM_LENGTHS[genome]),
        "chrom_length": list(CHROM_LENGTHS[genome].values()),
    })
    too_long = calls.join(lengths, on="chrom", how="left").filter(
        pl.col("end") > pl.col("chrom_length")
    )
    if too_long.height:
        problems.append(
            f"{too_long.height} call(s) end past the chromosome's length in {genome}. "
            f"Is this the right genome build?{_examples(too_long)}"
        )

    # ── c. Samples must be in the manifest, and profiled ────────
    #   An "anti join" keeps rows of `calls` with NO match in `samples`
    #   (like calls[!samples, on = .(caller, sample_id)] in data.table).
    keys = ["caller", "sample_id"]
    unknown = calls.join(samples, on=keys, how="anti")
    if unknown.height:
        ids = sorted(unknown["sample_id"].unique().to_list())
        problems.append(f"calls for sample(s) not in the manifest: {ids[:10]}")

    failed = samples.filter(pl.col("status") == "failed").select(keys)
    from_failed = calls.join(failed, on=keys, how="semi")
    if from_failed.height:
        ids = sorted(from_failed["sample_id"].unique().to_list())
        problems.append(f"calls for sample(s) marked 'failed' in the manifest: {ids[:10]}")

    # ── d. Direction values ─────────────────────────────────────
    odd = calls.filter(
        pl.col("direction").is_not_null() & ~pl.col("direction").is_in(CN_DIRECTIONS)
    )
    if odd.height:
        problems.append(f"direction must be one of {CN_DIRECTIONS} or null:{_examples(odd)}")

    # ── Report everything at once ───────────────────────────────
    if problems:
        raise ValueError("Copy-number calls failed validation:\n  • " + "\n  • ".join(problems))


# ═════════════════════════════════════════════════════════════════
#  5. Which calls are COUNTED (the numerator rule)
# ═════════════════════════════════════════════════════════════════
#
#  A call counts towards recurrence only if BOTH are true:
#
#    • it passed the caller's filters   filter is "PASS" or empty (null)
#    • it has a direction we can count  gain, loss or loh
#                                       (the page shows loh on its own:
#                                        a switch, never mixed with the others)
#
#  So these are kept in CN_CALLS (you can still inspect them) but never
#  counted:
#    – filtered calls          (e.g. filter = "lowQual")
#    – neutral calls           (no change in copy number)
#    – direction null          (e.g. chrX/chrY when the sample's sex is unknown)
#
#  Both the recurrence counts AND the "which samples?" drill-down must
#  use this one expression, so the number and the list can never disagree.
# ─────────────────────────────────────────────────────────────────
def is_counted_expr() -> pl.Expr:
    passed_filter = pl.col("filter").is_null() | (pl.col("filter").str.to_uppercase() == "PASS")
    countable = pl.col("direction").is_in(["gain", "loss", "loh"])   # null → not counted

    # fill_null(False): a null anywhere means "not counted", never "unknown"
    return (passed_filter & countable).fill_null(False).alias("is_counted")


# ═════════════════════════════════════════════════════════════════
#  6. The denominator
# ═════════════════════════════════════════════════════════════════
def count_profiled(samples: pl.DataFrame, caller: str) -> int:
    """How many samples this caller successfully profiled: the "500" in "90/500".

    Samples with zero events count. Failed samples don't.
    """
    assert set(samples["status"].unique()) <= set(CN_SAMPLE_STATUSES)
    return samples.filter(
        (pl.col("caller") == caller) & (pl.col("status") == "profiled")
    ).height

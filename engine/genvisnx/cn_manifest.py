"""
═══════════════════════════════════════════════════════════════════
 cn_manifest.py · Who was profiled? (the denominator)
═══════════════════════════════════════════════════════════════════

 WHY THIS EXISTS
   "18% of samples have a loss" needs TWO numbers: how many samples have
   the loss (from the calls) and how many samples COULD have shown one.

   The second number can't come from the calls alone. A file of events
   simply has no rows for a sample with no events, and that sample still
   belongs in the denominator. A sample whose profiling failed doesn't.
   So the manifest lists every sample explicitly.

 THE FILE (tab-separated, one row per caller × sample)

     sample_id   caller   status     sex
     S001        cnvkit   profiled   XX
     S002        cnvkit   profiled   XY
     S003        cnvkit   failed     XX
     S004        cnvkit   profiled   NA      ← sex unknown: chrX/Y not counted

   • A sample run through two callers gets two rows, one per caller,
     so it gets one vote in each caller's analysis.
   • `sex` sets the normal copy number on chrX/chrY. Accepted spellings:
     XX / female / F  and  XY / male / M.  Anything else → unknown.

 R ANALOGY
   fread("manifest.tsv") followed by a few stopifnot() checks.
═══════════════════════════════════════════════════════════════════
"""

from pathlib import Path

import polars as pl

from genvisnx.cn_records import read_tsv_as_text
from genvisnx.schema import CN_SAMPLE_STATUSES, CN_SAMPLES_SCHEMA

# Different ways people write sex in a sample sheet
SEX_SPELLINGS = {
    "xx": "XX", "female": "XX", "f": "XX",
    "xy": "XY", "male": "XY", "m": "XY",
}


def read_manifest(path: str | Path) -> pl.DataFrame:
    """Read a sample manifest into CN_SAMPLES_SCHEMA. Raises on mistakes."""
    path = Path(path)
    raw = read_tsv_as_text(path)

    # ── 1. Required columns present? ─────────────────────────────
    #   `sex` is optional; a missing column just means "unknown".
    required = ["sample_id", "caller", "status"]
    missing = [col for col in required if col not in raw.columns]
    if missing:
        raise ValueError(f"{path.name}: manifest is missing column(s) {missing}")
    if "sex" not in raw.columns:
        raw = raw.with_columns(pl.lit(None, dtype=pl.String).alias("sex"))

    # ── 2. Tidy the values ───────────────────────────────────────
    samples = raw.select(
        pl.col("caller").str.strip_chars().str.to_lowercase(),
        pl.col("sample_id").str.strip_chars(),
        pl.col("status").str.strip_chars().str.to_lowercase(),
        pl.col("sex")
        .str.strip_chars()
        .str.to_lowercase()
        .replace_strict(SEX_SPELLINGS, default=None, return_dtype=pl.String),
    )

    # ── 3. Checks ────────────────────────────────────────────────
    #   a. status must be one we understand
    bad_status = samples.filter(~pl.col("status").is_in(CN_SAMPLE_STATUSES))
    if bad_status.height:
        values = sorted(bad_status["status"].unique().to_list())
        raise ValueError(f"{path.name}: status must be one of {CN_SAMPLE_STATUSES}, found {values}")

    #   b. each sample listed only once per caller
    dupes = samples.filter(pl.struct("caller", "sample_id").is_duplicated())
    if dupes.height:
        ids = sorted(dupes["sample_id"].unique().to_list())
        raise ValueError(f"{path.name}: sample(s) listed twice for the same caller: {ids[:10]}")

    # ── 4. Column order from the schema ──────────────────────────
    return samples.select(list(CN_SAMPLES_SCHEMA))

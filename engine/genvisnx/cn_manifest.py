"""
═══════════════════════════════════════════════════════════════════
 cn_manifest.py · Who was profiled? (the denominator)
═══════════════════════════════════════════════════════════════════

 WHY THIS EXISTS
   "18% of samples have a loss" needs TWO numbers: how many samples have
   the loss (from the calls) and how many samples COULD have shown one.

   The second number can't come from the calls alone. A file of events
   simply has no rows for a sample with no events, and that sample still
   belongs in the denominator. A sample that was never profiled doesn't.
   So the manifest lists every profiled sample explicitly.

 THE FILE (.csv; one row per caller × sample)

     sample_id,caller,file
     S001,cnvkit,run7/tumor1.call.cns
     S002,cnvkit,run7/tumor2.call.cns

   • A sample with a file was PROFILED: it's in the denominator.
   • A sample with no file (a blank, or no row at all) has no data from
     that caller. It's still in the study, because the sample sheet
     (cohort.csv) lists it, but it isn't counted here.
   • So there's no `status` column to keep in step with the files.

 MANIFESTS WITH NO `file` COLUMN
   Mutations and SVs have one VCF for everyone, so their manifests only
   list samples. Those may say `status`, profiled or
   failed, and `sex`. No status means profiled.

 R ANALOGY
   fread("manifest.csv") followed by a few stopifnot() checks.
═══════════════════════════════════════════════════════════════════
"""

from pathlib import Path

import polars as pl

from genvisnx.cn_records import accept_short_id_names, read_table_as_text
from genvisnx.schema import CN_SAMPLE_STATUSES, CN_SAMPLES_SCHEMA

# Different ways people write sex in a sample sheet
SEX_SPELLINGS = {
    "xx": "XX", "female": "XX", "f": "XX",
    "xy": "XY", "male": "XY", "m": "XY",
}


def read_manifest(path: str | Path) -> pl.DataFrame:
    """Read a sample manifest into CN_SAMPLES_SCHEMA. Raises on mistakes."""
    path = Path(path)
    raw = accept_short_id_names(read_table_as_text(path))     # `sample` is fine too

    # ── 1. Required columns present? ─────────────────────────────
    #   Optional: `status` (missing = profiled) and `sex` (missing = unknown).
    required = ["sample_id", "caller"]
    missing = [col for col in required if col not in raw.columns]
    if missing:
        raise ValueError(f"{path.name}: manifest is missing column(s) {missing}")
    # ── 1b. A `file` column decides who was profiled ─────────────
    #   Saying it twice (file AND status) invites the two to disagree.
    if "file" in raw.columns:
        if "status" in raw.columns:
            raise ValueError(
                f"{path.name}: remove the `status` column. A sample with a file is "
                "profiled; one without a file isn't counted."
            )
        has_file = pl.col("file").str.strip_chars().fill_null("") != ""
        raw = raw.filter(has_file)
    if "status" not in raw.columns:
        raw = raw.with_columns(pl.lit("profiled").alias("status"))
    if "sex" not in raw.columns:
        raw = raw.with_columns(pl.lit(None, dtype=pl.String).alias("sex"))

    # ── 2. Tidy the values ───────────────────────────────────────
    samples = raw.select(
        pl.col("caller").str.strip_chars().str.to_lowercase(),
        pl.col("sample_id").str.strip_chars(),
        pl.col("status").fill_null("profiled").str.strip_chars().str.to_lowercase(),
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

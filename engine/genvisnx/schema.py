"""
═══════════════════════════════════════════════════════════════════
 STEP 1.1 · The schema (READ ONLY, nothing to fill in)
═══════════════════════════════════════════════════════════════════

 GOAL
   Know the exact columns and types each step must produce.
   This file is the "contract": the tests check your output against it,
   and every future plot will read the VARIANTS table.

 YOU'LL LEARN
   • Python dicts:   {"key": value, ...}   (like a named list in R)
   • Polars dtypes:  pl.String, pl.Int64, pl.Float64

 R ANALOGY
   It's like writing down
     data.table(chrom = character(), pos = integer(), ...)
   before you start, so everyone agrees on the shape.

 WHY THREE TABLES?
   SITES   one row per variant allele: where it is and what VEP said
   CALLS   one row per variant allele × sample: the read counts
   VARIANTS  SITES (annotated) joined to CALLS: the final, tidy table

   Splitting SITES from CALLS means the long CSQ string isn't copied
   once per sample. It's normalized data, like a relational database.
═══════════════════════════════════════════════════════════════════
"""

import polars as pl

# The columns that identify one variant allele. Used as join keys.
SITE_KEYS = ["chrom", "pos", "ref", "alt"]

# ── Output of extract_sites()  (step 1.3) ─────────────────────────
SITES_SCHEMA = {
    "chrom": pl.String,
    "pos": pl.Int64,        # 1-based, exactly as in the VCF
    "ref": pl.String,
    "alt": pl.String,       # ONE alt allele per row (multiallelics split)
    "filter": pl.String,    # "PASS" or the filter name(s), e.g. "LowQual"
    "csq_raw": pl.String,   # the untouched VEP CSQ string (null if none)
}

# ── Output of extract_calls()  (step 1.4) ─────────────────────────
CALLS_SCHEMA = {
    "chrom": pl.String,
    "pos": pl.Int64,
    "ref": pl.String,
    "alt": pl.String,
    "sample_id": pl.String,
    "ref_count": pl.Int64,  # reads supporting REF   (null if missing)
    "alt_count": pl.Int64,  # reads supporting THIS alt (null if missing)
}

# ── Output of build_variants()  (step 1.8): the canonical table ──
VARIANTS_SCHEMA = {
    "sample_id": pl.String,
    "chrom": pl.String,
    "pos": pl.Int64,
    "ref": pl.String,
    "alt": pl.String,
    "filter": pl.String,
    "gene": pl.String,         # from CSQ SYMBOL
    "consequence": pl.String,  # from CSQ Consequence, e.g. "missense_variant"
    "impact": pl.String,       # from CSQ IMPACT: HIGH / MODERATE / LOW / MODIFIER
    "transcript": pl.String,   # from CSQ Feature, e.g. "ENST00000241453"
    "hgvsp": pl.String,        # from CSQ HGVSp, e.g. "p.Asp835Tyr" (null if none)
    "protein_pos": pl.Int64,   # from CSQ Protein_position (null if none)
    "ref_count": pl.Int64,
    "alt_count": pl.Int64,
    "depth": pl.Int64,         # ref_count + alt_count
    "vaf": pl.Float64,         # alt_count / depth
}


# ═════════════════════════════════════════════════════════════════
#  COPY NUMBER: the common records every caller is converted into
# ═════════════════════════════════════════════════════════════════
#
#  Each copy-number caller (CNVkit, DRAGEN, a table you made in R…)
#  writes its own format. A reader per format turns it into the four
#  tables below, so the plots never need to know which tool was used.
#
#  ┌───────────┬──────────────────────────────────────────────────┐
#  │ CN_SAMPLES│ who was profiled → the DENOMINATOR ("of 500")    │
#  │ CN_CALLS  │ the caller's events → the NUMERATOR (recurrence) │
#  │ CN_SEGMENTS│ segment log2 means → signal for one sample      │
#  │ CN_BINS   │ bin log2 ratios    → signal for one sample       │
#  └───────────┴──────────────────────────────────────────────────┘
#
#  COORDINATES: zero-based, half-open  [start, end)
#  ────────────────────────────────────────────────
#    Every start/end below follows the BED convention:
#      • the first base of a chromosome is position 0
#      • `end` is the first base AFTER the interval
#
#        bases (0-based):   0  1  2  3  4  5  6
#        [2, 5)             .  .  ■  ■  ■  .  .     length = end − start = 3
#
#    Why: lengths are just end − start, and touching intervals share a
#    number ([2,5) then [5,9)) with no ±1 fixes. Files that are 1-based
#    (VCF, most R/Bioconductor tables) are converted by the readers:
#        1-based closed [3, 5]  →  0-based half-open [2, 5)
#    so ONLY `start` changes (start − 1).
#
#  CHROMOSOMES: always spelled "chr1" … "chr22", "chrX", "chrY".
# ─────────────────────────────────────────────────────────────────

# The allowed values of a few text columns
CN_DIRECTIONS = ["gain", "loss", "loh", "neutral"]   # loh: copy-neutral loss of heterozygosity
CN_SAMPLE_STATUSES = ["profiled", "failed"]     # who is in the denominator
CN_SEXES = ["XX", "XY"]                         # or null when unknown

# ── One row per (caller, sample): the denominator ─────────────────
#   A sample that was profiled and has ZERO events still belongs here,
#   because it's part of "90 of 500". A failed sample is listed so it
#   isn't forgotten, but it is not counted.
CN_SAMPLES_SCHEMA = {
    "caller": pl.String,      # e.g. "cnvkit", "dragen", "generic"
    "sample_id": pl.String,
    "status": pl.String,      # "profiled" or "failed"
    "sex": pl.String,         # "XX", "XY" or null (sets the chrX/chrY baseline)
}

# ── One row per called event, exactly as the caller reported it ───
#   Overlapping calls in one sample are KEPT here. They are merged
#   later, when counting, so you can still inspect the originals.
#
#   Three separate ideas, three separate columns:
#     direction  what we COUNT      gain / loss / loh / neutral (null = can't tell)
#     total_cn   what was INFERRED  integer copies, e.g. 3
#     log2       what was OBSERVED  the measured log2 ratio, e.g. 0.58
CN_CALLS_SCHEMA = {
    "caller": pl.String,
    "sample_id": pl.String,
    "call_id": pl.Int64,      # row number in the source file (for tracing back)
    "chrom": pl.String,
    "start": pl.Int64,        # 0-based, inclusive
    "end": pl.Int64,          # 0-based, exclusive
    "direction": pl.String,   # "gain" / "loss" / "loh" / "neutral" / null
    "event_class": pl.String, # the caller's own label, lower-cased, e.g. "amplification"
    "total_cn": pl.Int64,     # null if the caller didn't report it
    "minor_cn": pl.Int64,     # null if the caller didn't report it
    "log2": pl.Float64,       # null if the caller didn't report it
    "filter": pl.String,      # "PASS", a filter name, or null (= not filtered)
    "source": pl.String,      # file name the row came from
}

# ── Segment means for one sample (signal only, never counted) ─────
CN_SEGMENTS_SCHEMA = {
    "caller": pl.String,
    "sample_id": pl.String,
    "chrom": pl.String,
    "start": pl.Int64,
    "end": pl.Int64,
    "log2_mean": pl.Float64,
    "n_bins": pl.Int64,       # null if unknown
}

# ── Bin-level log2 ratios for one sample (signal only) ────────────
CN_BINS_SCHEMA = {
    "caller": pl.String,
    "sample_id": pl.String,
    "chrom": pl.String,
    "start": pl.Int64,
    "end": pl.Int64,
    "log2": pl.Float64,
    "weight": pl.Float64,         # caller's bin reliability, null if none
    "is_antitarget": pl.Boolean,  # CNVkit off-target bins; False for others
}

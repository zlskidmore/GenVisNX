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

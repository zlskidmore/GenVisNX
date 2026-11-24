"""
═══════════════════════════════════════════════════════════════════
 STEP 1.8 · Build the canonical VARIANTS table
═══════════════════════════════════════════════════════════════════

 GOAL
   Join the annotated sites (from step 1.7) to the per-sample calls
   (from step 1.4), compute depth and VAF, and return a table matching
   VARIANTS_SCHEMA exactly: same columns, same order, same types.

   Every plot you make from here on reads this table.

 TEST
   uv run pytest -k step_1_8 -v

 YOU'LL LEARN
   • .join()                 ≈ merge()
   • .rename({old: new})     ≈ setnames()
   • .cast()                 ≈ as.integer() / as.numeric()
   • .select()               choose AND order columns

 R ANALOGY
   merged <- merge(calls, sites, by = c("chrom","pos","ref","alt"))
   merged[, depth := ref_count + alt_count]
   merged[, vaf := alt_count / depth]
═══════════════════════════════════════════════════════════════════
"""

import polars as pl

from genvisnx.schema import SITE_KEYS, VARIANTS_SCHEMA

# CSQ field name  →  our column name
CSQ_RENAMES = {
    "SYMBOL": "gene",
    "Consequence": "consequence",
    "IMPACT": "impact",
    "Feature": "transcript",
    "HGVSp": "hgvsp",
    "Protein_position": "protein_pos",
}


def build_variants(annotated_sites: pl.DataFrame, calls: pl.DataFrame) -> pl.DataFrame:
    """Join sites + calls into the canonical VARIANTS table."""

    # Again, one chain inside   return ( ... )   works well here.

    # ── 1. Join calls to annotated_sites on SITE_KEYS ────────────
    #    Start from calls (one row per sample) and add site info.
    #    hint: calls.join(annotated_sites, on=SITE_KEYS, how="left")

    # ── 2. Rename CSQ columns to our names ───────────────────────
    #    hint: .rename(CSQ_RENAMES)

    # ── 3. Make protein_pos an integer ───────────────────────────
    #    It's a string like "835" (or null). VEP sometimes writes
    #    ranges like "835-836"; strict=False turns those into null
    #    instead of crashing.
    #    hint: pl.col("protein_pos").cast(pl.Int64, strict=False)

    # ── 4. Compute depth, then vaf ───────────────────────────────
    #    depth = ref_count + alt_count
    #    vaf   = alt_count / depth
    #    ⚠ vaf needs depth to exist first → use TWO .with_columns() calls
    #    (Polars computes everything inside one with_columns at the same time)

    # ── 5. Select the final columns in schema order ──────────────
    #    hint: .select(list(VARIANTS_SCHEMA))
    #    (list() of a dict gives you its keys, in order)

    # ── 6. (optional) Enforce types exactly ──────────────────────
    #    hint: .cast(VARIANTS_SCHEMA)

    raise NotImplementedError("Step 1.8: build_variants")

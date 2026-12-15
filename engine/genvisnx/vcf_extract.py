"""
═══════════════════════════════════════════════════════════════════
 STEPS 1.3 & 1.4 · Extract raw tables from the VCF
═══════════════════════════════════════════════════════════════════

 GOAL
   Turn VCF records into two Polars DataFrames, doing as little
   interpretation as possible. Interpretation happens later, in Polars.

     extract_sites()  → SITES_SCHEMA  (one row per alt allele)
     extract_calls()  → CALLS_SCHEMA  (one row per alt allele × sample)

   Key idea: a record like  chr17 7675088 C T,A  has TWO alt alleles.
   We split it into two rows, one with alt="T" and one with alt="A".

 TEST
   uv run pytest -k step_1_3 -v
   uv run pytest -k step_1_4 -v

 YOU'LL LEARN
   • Building a list of dicts, then turning it into a DataFrame
   • enumerate():  for i, alt in enumerate(v.ALT)   gives 0, 1, 2...
   • Nested loops
   • None (Python's NULL) and handling missing data

 R ANALOGY
   rows <- list(); for (...) rows[[length(rows)+1]] <- list(...)
   rbindlist(rows)
   In Python:  rows = []; rows.append({...}); pl.DataFrame(rows)

 DOCS
   pl.DataFrame: https://docs.pola.rs/api/python/stable/reference/dataframe/index.html
═══════════════════════════════════════════════════════════════════
"""

import polars as pl
from cyvcf2 import VCF

from genvisnx.schema import CALLS_SCHEMA, SITES_SCHEMA


# ═════════════════════════════════════════════════════════════════
#  STEP 1.3
# ═════════════════════════════════════════════════════════════════
def extract_sites(vcf_path: str) -> pl.DataFrame:
    """One row per (chrom, pos, ref, alt), plus filter and raw CSQ."""

    # ── 1. Make an empty list to collect rows ────────────────────
    #    hint: rows = []

    # ── 2. Open the VCF and loop over records ────────────────────
    #    hint: for v in VCF(vcf_path):

    # ── 3. Inside: loop over each alt allele ─────────────────────
    #    hint: for alt in v.ALT:
    #    (you don't need the index i here, only in step 1.4)

    # ── 4. Inside that: append one dict per alt ──────────────────
    #    Keys must match SITES_SCHEMA exactly (look at schema.py).
    #
    #    rows.append({
    #        "chrom":   ...,
    #        "pos":     ...,
    #        "ref":     ...,
    #        "alt":     ...,
    #        "filter":  ...,   ⚠ v.FILTER is None for PASS records!
    #                          hint: v.FILTER or "PASS"
    #                          ("or" returns the right side if the left is None)
    #        "csq_raw": ...,   hint: v.INFO.get("CSQ")
    #    })

    # ── 5. Build and return the DataFrame ────────────────────────
    #    Passing the schema makes Polars use our exact column types.
    #    hint: return pl.DataFrame(rows, schema=SITES_SCHEMA)

    raise NotImplementedError("Step 1.3: extract_sites")


# ═════════════════════════════════════════════════════════════════
#  STEP 1.4
# ═════════════════════════════════════════════════════════════════
def extract_calls(vcf_path: str) -> pl.DataFrame:
    """One row per (chrom, pos, ref, alt, sample_id) with read counts."""

    # ── 1. Open the VCF, make an empty rows list ─────────────────
    #    You'll need the sample names too:  vcf.samples

    # ── 2. Loop over records ─────────────────────────────────────

    # ── 3. Get the AD matrix once per record ─────────────────────
    #    hint: ad = v.format("AD")
    #    It's a numpy array: one row per sample, columns = [ref, alt1, alt2, ...]
    #    e.g. for chr17 7675088:  [[100, 40, 10],    ← TUMOR
    #                              [200,  0,  0]]    ← NORMAL
    #    ad is None if the record has no AD field at all.

    # ── 4. Loop over alt alleles WITH their index ────────────────
    #    hint: for i, alt in enumerate(v.ALT):
    #    alt allele i lives in AD column i + 1 (column 0 is ref)

    # ── 5. Loop over samples WITH their index ────────────────────
    #    hint: for s, sample in enumerate(vcf.samples):
    #    this sample's counts:  ad[s][0] (ref)  and  ad[s][i + 1] (alt)

    # ── 6. Handle missing values ─────────────────────────────────
    #    cyvcf2 marks missing as a big negative number (-2147483648).
    #    Read counts can't be negative, so: if a value is < 0, use None.
    #    Also use None for both if ad is None.
    #
    #    Writing a tiny helper function is a nice way to do this:
    #        def clean(x):
    #            return None if x < 0 else int(x)
    #    (int(...) turns a numpy number into a plain Python int)

    # ── 7. Append one dict per sample (keys from CALLS_SCHEMA) ───

    # ── 8. Return pl.DataFrame(rows, schema=CALLS_SCHEMA) ────────

    raise NotImplementedError("Step 1.4: extract_calls")

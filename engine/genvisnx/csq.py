"""
═══════════════════════════════════════════════════════════════════
 STEPS 1.5 – 1.7 · Unpack the VEP annotation (CSQ)
═══════════════════════════════════════════════════════════════════

 GOAL
   The CSQ field is one long string per variant:

     A|missense_variant|MODERATE|FLT3|...|YES|p.Asp835Tyr|835,A|missense_variant|...
     └──────────── transcript 1 ────────────────────────┘ └── transcript 2 ...

     ","  separates transcripts
     "|"  separates fields within a transcript (names from step 1.2)

   We turn that into proper columns and keep ONE annotation per variant.

     1.5  to_vep_allele()    plain Python: VEP's allele spelling
     1.6  explode_csq()      Polars: one row per transcript, one column per field
     1.7  pick_transcript()  Polars: keep the matching, canonical transcript

 TEST
   uv run pytest -k step_1_5 -v     (then 1_6, then 1_7)

 YOU'LL LEARN
   • if / elif / else, string slicing  s[1:]
   • Polars expressions: pl.col(), .str.split(), .explode(),
     .list.to_struct(), .unnest(), .filter(), .sort(), .unique()

 R ANALOGY
   1.6 is  tidyr::separate_rows(csq, sep=",")  then
           tidyr::separate(csq, into = csq_fields, sep = "\\|")
═══════════════════════════════════════════════════════════════════
"""

import polars as pl

from genvisnx.schema import SITE_KEYS


# ═════════════════════════════════════════════════════════════════
#  STEP 1.5: the indel allele gotcha
# ═════════════════════════════════════════════════════════════════
def to_vep_allele(ref: str, alt: str) -> str:
    """Return the alt allele the way VEP writes it in the CSQ 'Allele' field.

    VCF indels include a shared first "anchor" base; VEP drops it:

        ref   alt    VEP Allele
        ───   ───    ──────────
        C     A      A      SNV: unchanged
        A     AT     T      insertion: drop the shared first base
        CAG   C      -      deletion: nothing left, so VEP writes "-"
        AC    GT     GT     same length (MNV): unchanged

    We need this to match each CSQ entry to the right alt allele.
    """

    # ── 1. Is it an indel with a shared first base? ──────────────
    #    Condition: lengths differ AND first characters match
    #    hint: len(ref) != len(alt) and ref[0] == alt[0]

    # ── 2. If so: drop the first base of alt ─────────────────────
    #    hint: alt[1:]  is "alt from index 1 to the end"
    #    If that's an empty string "", return "-" instead.
    #    (an empty string counts as False, so  alt[1:] or "-"  works)

    # ── 3. Otherwise return alt unchanged ────────────────────────

    raise NotImplementedError("Step 1.5: to_vep_allele")


# ═════════════════════════════════════════════════════════════════
#  STEP 1.6: one row per transcript, one column per CSQ field
# ═════════════════════════════════════════════════════════════════
def explode_csq(sites: pl.DataFrame, csq_fields: list[str]) -> pl.DataFrame:
    """Expand csq_raw into one row per CSQ entry with a column per field.

    Input:  SITES table (from step 1.3)
    Output: all SITES columns except csq_raw, plus one column per name in
            csq_fields (e.g. "Allele", "Consequence", "SYMBOL", ...),
            all as strings. Empty fields ("") become null.
    """

    # Polars works best as one CHAIN of steps, like data.table [][] or %>%.
    # Wrap the chain in parentheses so you can put each step on its own line:
    #
    #   return (
    #       sites
    #       .with_columns(...)
    #       .explode(...)
    #       ...
    #   )

    # ── 1. Split csq_raw on "," → a list column ──────────────────
    #    hint: .with_columns(pl.col("csq_raw").str.split(","))

    # ── 2. Explode → one row per transcript entry ────────────────
    #    hint: .explode("csq_raw")

    # ── 3. Split each entry on "|" → list of fields ──────────────
    #    Same idea as step 1, different separator.

    # ── 4. Turn the list into named columns ──────────────────────
    #    hint: pl.col("csq_raw").list.to_struct(fields=csq_fields)
    #          then  .unnest("csq_raw")
    #    (a "struct" is a column holding a little named record;
    #     unnest spreads it out into separate columns)

    # ── 5. Turn empty strings into null in the new columns ───────
    #    hint: for each field name f:
    #          pl.when(pl.col(f) == "").then(None).otherwise(pl.col(f)).alias(f)
    #    You can build that list with a "list comprehension":
    #          [ <expression using f> for f in csq_fields ]
    #    and pass the whole list to .with_columns(...)

    raise NotImplementedError("Step 1.6: explode_csq")


# ═════════════════════════════════════════════════════════════════
#  STEP 1.7: keep one annotation per variant
# ═════════════════════════════════════════════════════════════════
def pick_transcript(exploded: pl.DataFrame) -> pl.DataFrame:
    """Keep exactly one CSQ row per site (SITE_KEYS).

    Rules:
      a) the CSQ "Allele" must match this row's alt (in VEP spelling)
      b) among those, prefer CANONICAL == "YES"
      c) if still tied, keep the first one
    Drop any helper columns you add before returning.
    """

    # ── 1. Add a "vep_allele" column using to_vep_allele ─────────
    #    to_vep_allele works on ONE pair of strings, so loop in Python:
    #      vep = [to_vep_allele(r, a) for r, a in zip(exploded["ref"], exploded["alt"])]
    #      df = exploded.with_columns(pl.Series("vep_allele", vep))
    #    (zip pairs up two lists, like mapply in R)

    # ── 2. Filter rows where Allele == vep_allele ────────────────
    #    hint: .filter(pl.col("Allele") == pl.col("vep_allele"))
    #    For the multiallelic chr17 site this is what stops the
    #    alt="T" row from getting the "A" annotation.

    # ── 3. Put canonical transcripts first ───────────────────────
    #    Make a helper boolean column, then sort with it first:
    #      .with_columns((pl.col("CANONICAL") == "YES").alias("is_canonical"))
    #      .sort("is_canonical", descending=True, nulls_last=True, maintain_order=True)

    # ── 4. Keep the first row per site ───────────────────────────
    #    hint: .unique(subset=SITE_KEYS, keep="first", maintain_order=True)
    #    (like unique(DT, by = ...) in data.table)

    # ── 5. Drop the helper columns ───────────────────────────────
    #    hint: .drop("vep_allele", "is_canonical")

    raise NotImplementedError("Step 1.7: pick_transcript")

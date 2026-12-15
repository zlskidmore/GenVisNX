"""
═══════════════════════════════════════════════════════════════════
 STEP 1.2 · Read the VCF header
═══════════════════════════════════════════════════════════════════

 GOAL
   Two small warm-up functions:
     get_samples()     → ["TUMOR", "NORMAL"]
     get_csq_fields()  → ["Allele", "Consequence", "IMPACT", "SYMBOL", ...]

   The CSQ field names live in the header, inside this line:
     ##INFO=<ID=CSQ,...,Description="Consequence annotations from
       Ensembl VEP. Format: Allele|Consequence|IMPACT|SYMBOL|...">
   Every VEP run can use a different field list, so we read it from
   the header instead of hard-coding it.

 TEST
   uv run pytest -k step_1_2 -v

 YOU'LL LEARN
   • def, type hints (vcf_path: str) -> list[str], return
   • string methods: .split(), .strip(), .replace()
   • lists, and indexing from 0 (!)

 R ANALOGY
   strsplit(desc, "Format: ")[[1]][2]   →   desc.split("Format: ")[1]

 DOCS
   Python strings: https://docs.python.org/3/library/stdtypes.html#string-methods
═══════════════════════════════════════════════════════════════════
"""

from cyvcf2 import VCF


def get_samples(vcf_path: str) -> list[str]:
    """Return the sample names in the order they appear in the VCF."""

    # ── 1. Open the VCF ──────────────────────────────────────────
    #    hint: VCF(vcf_path)

    # ── 2. Return its samples ────────────────────────────────────
    #    hint: you printed this in step 0. It's an attribute.
    #    tip:  wrap it in list(...) to make sure it's a plain list.

    raise NotImplementedError("Step 1.2: get_samples")


def get_csq_fields(vcf_path: str) -> list[str]:
    """Return the VEP CSQ sub-field names, in order.

    Return an empty list [] if the VCF has no CSQ annotation.
    """

    # ── 1. Open the VCF ──────────────────────────────────────────

    # ── 2. Ask for the CSQ header entry ──────────────────────────
    #    hint: vcf.get_header_type("CSQ") returns a dict.
    #    It raises a KeyError if CSQ isn't in the header, so wrap it:
    #
    #        try:
    #            info = vcf.get_header_type("CSQ")
    #        except KeyError:
    #            return []
    #
    #    (try/except is like tryCatch() in R)

    # ── 3. Grab the Description ──────────────────────────────────
    #    hint: info["Description"]   (dict lookup, like x[["Description"]])
    #    print it! Notice it has quote characters " at both ends.

    # ── 4. Keep only the part after "Format: " ───────────────────
    #    hint: .split("Format: ") gives a list of 2 pieces; you want
    #    the second one, which is index [1] in Python.

    # ── 5. Remove the stray quote characters ─────────────────────
    #    hint: .strip('"') removes " from both ends

    # ── 6. Split on "|" and return the list ──────────────────────

    raise NotImplementedError("Step 1.2: get_csq_fields")

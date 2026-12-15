"""
═══════════════════════════════════════════════════════════════════
 STEP 0 · Say hello to a VCF (playground, no tests)
═══════════════════════════════════════════════════════════════════

 GOAL
   Get comfortable running Python and poking at a VCF with cyvcf2.
   Nothing here is "graded". Print things, break things, experiment.

 RUN IT
   cd engine
   uv run python scratch/00_hello_vcf.py

 YOU'LL LEARN
   • import statements          (like library())
   • print() and f-strings      f"pos is {v.POS}"  ≈ glue::glue / paste0
   • for loops                  for v in vcf:
   • attribute access with "."  v.CHROM   (like v$CHROM in R)

 DOCS
   cyvcf2: https://brentp.github.io/cyvcf2/
═══════════════════════════════════════════════════════════════════
"""

# ── 1. Imports ───────────────────────────────────────────────────
#    Import the VCF class from the cyvcf2 package.
#    hint: from cyvcf2 import VCF


# ── 2. Open the test VCF ─────────────────────────────────────────
#    The path is relative to the engine/ folder:  "../data/test/tiny.vcf"
#    hint: vcf = VCF("../data/test/tiny.vcf")
#    Later, try one of your own files from ../data/study/


# ── 3. Look at the header ────────────────────────────────────────
#    a) print(vcf.samples)                → what type is it? try type(...)
#    b) print(vcf.raw_header)             → the whole header as one string
#    c) print(vcf.get_header_type("CSQ")) → a dict; notice "Description"


# ── 4. Loop over records ─────────────────────────────────────────
#    For each record v, print CHROM, POS, REF, ALT and FILTER.
#    hint:
#      for v in vcf:
#          print(v.CHROM, v.POS, v.REF, v.ALT, v.FILTER)
#
#    Questions to answer for yourself:
#      • What is v.ALT? A string, or a list?   (look at the chr17 row)
#      • What does v.FILTER give for a PASS record? (surprise!)


# ── 5. Look at FORMAT fields ─────────────────────────────────────
#    Inside the loop, print v.format("AD").
#      • What shape is it? rows = ?, columns = ?
#      • What do you get for the NORMAL sample on the last record?
#        (that weird negative number is cyvcf2's "missing")


# ── 6. Look at INFO fields ───────────────────────────────────────
#    Inside the loop, print v.INFO.get("CSQ").
#      • How are multiple transcripts separated?
#      • How are fields within one transcript separated?


# ── 7. Bonus ─────────────────────────────────────────────────────
#    Count how many records have FILTER == PASS.
#    (A VCF can only be looped over once; re-open it to loop again.)

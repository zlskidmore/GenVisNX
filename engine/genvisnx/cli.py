"""
═══════════════════════════════════════════════════════════════════
 STEP 1.9 · Wire it all together (then run it on YOUR data 🎉)
═══════════════════════════════════════════════════════════════════

 GOAL
   run()   calls each step in order and writes three Parquet files:
             <out_dir>/sites.parquet
             <out_dir>/calls.parquet
             <out_dir>/variants.parquet
   main()  makes it a command-line tool:
             uv run genvisnx ../data/study/your.vcf.gz ../data/processed

 TEST
   uv run pytest -k step_1_9 -v

 YOU'LL LEARN
   • pathlib.Path: the modern way to handle file paths
     (Path("a") / "b.parquet"  →  a/b.parquet   like file.path())
   • argparse: reading command-line arguments (like optparse in R)

 AFTER IT PASSES
   Run it on one of your real VCFs, then explore the output:
     uv run python -c "import polars as pl; print(pl.read_parquet('../data/processed/variants.parquet'))"
   Real VCFs WILL surprise you (other callers, missing AD, no CSQ...).
   That's the fun part. Bring the error message to Claude.
═══════════════════════════════════════════════════════════════════
"""

import argparse
from pathlib import Path

from genvisnx.csq import explode_csq, pick_transcript
from genvisnx.variants import build_variants
from genvisnx.vcf_extract import extract_calls, extract_sites
from genvisnx.vcf_header import get_csq_fields


def run(vcf_path: str, out_dir: str) -> Path:
    """Run the full Stage 1 pipeline. Returns the path to variants.parquet."""

    # ── 1. Make sure the output folder exists ────────────────────
    #    hint: out = Path(out_dir)
    #          out.mkdir(parents=True, exist_ok=True)   (like dir.create(recursive=TRUE))

    # ── 2. Read the header info ──────────────────────────────────
    #    csq_fields = get_csq_fields(vcf_path)

    # ── 3. Extract sites and calls (steps 1.3, 1.4) ──────────────

    # ── 4. Annotate the sites (steps 1.6, 1.7) ───────────────────
    #    annotated = pick_transcript(explode_csq(sites, csq_fields))

    # ── 5. Build the variants table (step 1.8) ───────────────────

    # ── 6. Write all three tables as Parquet ─────────────────────
    #    hint: sites.write_parquet(out / "sites.parquet")

    # ── 7. Return the path to variants.parquet ───────────────────

    raise NotImplementedError("Step 1.9: run")


def main() -> None:
    """Command-line entry point (wired up in pyproject.toml)."""

    # ── 1. Describe the arguments ────────────────────────────────
    #    parser = argparse.ArgumentParser(description="VCF → Parquet")
    #    parser.add_argument("vcf", help="path to a .vcf or .vcf.gz")
    #    parser.add_argument("out_dir", help="folder for the Parquet output")

    # ── 2. Parse them ────────────────────────────────────────────
    #    args = parser.parse_args()

    # ── 3. Call run() and print where the output went ────────────
    #    path = run(args.vcf, args.out_dir)
    #    print(f"Wrote {path}")

    raise NotImplementedError("Step 1.9: main")


# This lets you also run:  uv run python -m genvisnx.cli <vcf> <out_dir>
if __name__ == "__main__":
    main()

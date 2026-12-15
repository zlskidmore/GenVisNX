"""
═══════════════════════════════════════════════════════════════════
 cn_bundle.py · Copy-number calls → the files the Copy number page reads
═══════════════════════════════════════════════════════════════════

 RUN IT (from engine/)

   uv run genvisnx-cn ../data/study/cohort.csv \\
       ../data/study/cn-manifest.csv --name "My cohort" -o ../web/data/study/cn

 WHAT IT WRITES

   web/data/study/cn/
   ├── manifest.json                       chromosomes, callers, N
   ├── recurrence/cnvkit.json              the counts the main plot draws
   ├── calls/cnvkit/<chrom>.json           each sample's gains, losses, CN-LOH
   └── samples/cnvkit/<chrom>/<sample>.json   one sample's log2 segments

   …and the same three for each other caller in the manifest
   (dragen/…), which the page offers side by side.

 THE CALLERS WE CAN READ  (the manifest's `caller` column)
   cnvkit   CNVkit's call.cns         cn_cnvkit.py
   dragen   DRAGEN's cnv.vcf.gz       cn_dragen.py

 The output holds sample IDs and their calls, so it's as private as the
 input. Keep it in web/data/study/, which git ignores.
═══════════════════════════════════════════════════════════════════
"""

import argparse
import os
import warnings
from pathlib import Path

import polars as pl

from genvisnx.cn_cnvkit import read_cnvkit_calls, read_samples
from genvisnx.cn_dragen import read_dragen_calls
from genvisnx.cn_manifest import read_manifest
from genvisnx.cn_recurrence import recurrence
from genvisnx.cn_records import count_profiled
from genvisnx.cohort import CALLER_LABELS, read_sample_sheet
from genvisnx.files import write_json                  # compact JSON, folder made
from genvisnx.genome import chroms_from_text, genome_layout
from genvisnx.progress import progress

# The pages draw GRCh38 only (gene track, circos), so that's what we check against
GENOME = "GRCh38"

# The web app's folder: GenVisNX/web, two up from this file's package
WEB = Path(__file__).resolve().parents[2] / "web"

# Each caller's reader:  (sheet, manifest, genome) → (calls, {sample: purity})
#   CNVkit doesn't estimate purity, so its dict is empty.
READERS = {
    "cnvkit": lambda sheet, manifest, genome: (read_cnvkit_calls(sheet, manifest, genome), {}),
    "dragen": read_dragen_calls,
}


# ─────────────────────────────────────────────────────────────────
#  1. The parts
# ─────────────────────────────────────────────────────────────────
def write_calls(calls: pl.DataFrame, out: Path, caller: str, chroms: list[str]) -> None:
    """Gains, losses and copy-neutral LOH, one file per chromosome.

    Every chromosome gets a file, even an empty one: the page asks for each.
    """
    events = calls.filter(pl.col("direction").is_in(["gain", "loss", "loh"]))
    for chrom in progress(chroms, "Writing gains, losses, CN-LOH"):
        rows = events.filter(pl.col("chrom") == chrom).sort("start", "end", "sample_id")
        columns = rows.select("sample_id", "start", "end", "direction", "filter")
        write_json(out / "calls" / caller / f"{chrom}.json", columns.to_dict(as_series=False))


def write_segments(calls: pl.DataFrame, out: Path, caller: str, purity: dict) -> None:
    """One sample × one chromosome per file: every segment's log2, neutral ones too.

    `bins` is empty: those are in CNVkit's .cnr files (or DRAGEN's tracks),
    which we don't read yet. purity: {sample: 0.25}, or {} if not estimated.
    """
    # partition_by: split into one table per group, like split() in R
    groups = calls.sort("start").partition_by("sample_id", "chrom", as_dict=True)
    for (sample, chrom), rows in progress(groups.items(), "Writing sample profiles"):
        has_level = rows.filter(pl.col("log2").is_not_null())
        write_json(out / "samples" / caller / chrom / f"{sample}.json", {
            "sample_id": sample,
            "chrom": chrom,
            "purity": purity.get(sample),
            "bins": {"start": [], "end": [], "log2": []},
            "segments": has_level.select("start", "end", "log2").to_dict(as_series=False),
        })


def callers_in(manifest_path: str | Path) -> list[str]:
    """The callers the manifest names, in the order we know them; an unknown one is an error."""
    named = set(read_manifest(manifest_path)["caller"].to_list())
    unknown = sorted(named - set(READERS))
    if unknown:
        raise ValueError(f"{Path(manifest_path).name}: can't read caller(s) {unknown}; "
                         f"we can read {sorted(READERS)}")
    if not named:
        raise ValueError(f"{Path(manifest_path).name}: no samples with a file")
    return [c for c in READERS if c in named]


def write_caller(sheet_path, manifest_path, out: Path, caller: str, chroms: list[str]) -> dict:
    """Read one caller's files, write its three parts, return its manifest entry."""
    samples = read_samples(sheet_path, manifest_path, caller)

    # ── a. A sample's ID becomes a file name, so it can't hold a "/" ─
    bad_ids = [s for s in samples["sample_id"].to_list() if "/" in s]
    if bad_ids:
        raise ValueError(f"sample IDs can't contain '/': {bad_ids[:10]}")

    # ── b. Read, count ───────────────────────────────────────────
    calls, purity = READERS[caller](sheet_path, manifest_path, GENOME)
    calls = calls.filter(pl.col("chrom").is_in(chroms))
    n_profiled = count_profiled(samples, caller)
    n_events = calls.filter(pl.col("direction").is_in(["gain", "loss"])).height
    n_loh = calls.filter(pl.col("direction") == "loh").height
    #   CN-LOH needs a minor copy number: DRAGEN gives one, CNVkit only
    #   when it had SNPs. Without any, the page says so instead of 0%.
    has_minor_cn = calls["minor_cn"].null_count() < calls.height

    # ── c. The data files ────────────────────────────────────────
    write_json(out / "recurrence" / f"{caller}.json", {
        "caller": caller, "n_profiled": n_profiled, "chromosomes": recurrence(calls),
    })
    write_calls(calls, out, caller, chroms)
    write_segments(calls, out, caller, purity)

    # ── d. Its entry in the page's manifest ──────────────────────
    #   {chrom} and {sample} are left as they are: the page fills them in.
    return {
        "id": caller,
        "label": CALLER_LABELS[caller],
        "n_profiled": n_profiled,
        "n_failed": samples.height - n_profiled,
        "n_calls": n_events,
        "n_loh": n_loh,
        "has_minor_cn": has_minor_cn,
        "recurrence": f"recurrence/{caller}.json",
        "calls": f"calls/{caller}/{{chrom}}.json",
        "samples": f"samples/{caller}/{{chrom}}/{{sample}}.json",
    }


def write_bundle(
    sheet_path: str | Path, manifest_path: str | Path, out_dir: str | Path, name: str,
    chroms: list[str] | None = None, synthetic: bool = False,
) -> dict:
    """Read every caller's files, write everything, return the page's manifest.

    chroms      only these chromosomes (default: all 24)
    synthetic   the data is made up: the page says so next to its title
    """
    out = Path(out_dir).resolve()
    chroms = chroms or chroms_from_text(None)
    entries = [write_caller(sheet_path, manifest_path, out, caller, chroms)
               for caller in callers_in(manifest_path)]

    # ── The manifest that points at them ─────────────────────────
    #   Genes and cytobands: the study's own folder if it has one (the demo
    #   does), else the one every study shares.
    own = out.parent / "annotation" / GENOME
    annotation = own if own.is_dir() else WEB / "cn-portal" / "data" / "annotation" / GENOME
    page_manifest = {
        "cohort": name,
        "synthetic": synthetic,
        "assembly": GENOME,
        "coordinates": "zero-based, half-open [start, end)",
        "chromosomes": genome_layout(GENOME, chroms).select("chrom", "length", "offset").to_dicts(),
        "annotation": Path(os.path.relpath(annotation, out)).as_posix() + "/",
        "callers": entries,
    }
    write_json(out / "manifest.json", page_manifest)
    return page_manifest


# ─────────────────────────────────────────────────────────────────
#  2. Command line
# ─────────────────────────────────────────────────────────────────
def main(argv: list[str] | None = None) -> None:
    """Entry point for `genvisnx-cn` (wired up in pyproject.toml)."""
    parser = argparse.ArgumentParser(
        description="Turn a cohort's copy-number calls (CNVkit call.cns, DRAGEN cnv.vcf.gz) "
                    "into the Copy number page's data."
    )
    parser.add_argument("sheet", help="sample sheet (cohort.csv): subject, sample, and optionally sex")
    parser.add_argument("manifest", help="cn-manifest.csv: sample_id, caller, file")
    parser.add_argument("--name", default="Cohort", help="cohort name shown on the page")
    parser.add_argument("-o", "--out", required=True, help="output folder, e.g. ../web/data/study/cn")
    parser.add_argument("--chroms", help="only these chromosomes, e.g. chr7,chr12 (default: all 24)")
    parser.add_argument("--synthetic", action="store_true", help="mark the data as made up")
    args = parser.parse_args(argv)

    # ── Notes from the readers (a chrM row dropped, values missing…) ─
    #   print as one plain line, not Python's "file.py:237: UserWarning:"
    warnings.formatwarning = lambda message, *rest, **more: f"note: {message}\n"

    # ── Build. A mistake in the input is shown as one plain message ─
    try:
        callers = write_bundle(args.sheet, args.manifest, args.out, args.name,
                               chroms_from_text(args.chroms), args.synthetic)["callers"]
    except ValueError as error:
        raise SystemExit(f"error: {error}") from None

    # ── Say what happened, one line per caller ───────────────────
    n_study = read_sample_sheet(args.sheet).height
    for caller in callers:
        print(f"{caller['label']}: {caller['n_profiled']} of {n_study} samples have copy-number data, "
              f"{caller['n_calls']} gains and losses"
              + (f", {caller['n_loh']} copy-neutral LOH" if caller["has_minor_cn"] else "")
              + f" → {args.out}")

        # ── Sex unknown: chrX/chrY silently empty would be a nasty surprise
        samples = read_samples(args.sheet, args.manifest, caller["id"])
        no_sex = samples.filter(pl.col("sex").is_null())
        if no_sex.height:
            print(f"  note: {no_sex.height} sample(s) have no sex in the sample sheet, "
                  "so their chrX and chrY calls are not counted")


if __name__ == "__main__":
    main()

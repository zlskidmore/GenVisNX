"""
═══════════════════════════════════════════════════════════════════
 clonal_bundle.py · Every subject's PhyClone folder → the clonal page's data
═══════════════════════════════════════════════════════════════════

 RUN IT (from engine/; genvisnx-mut must have run first, for the genes)

   uv run genvisnx-clonal ../data/study/cohort.csv ../data/study/clonal-manifest.csv \\
       --mut ../web/data/study/mut -o ../web/data/study/clonal

 THE MANIFEST (.csv; one row per subject; paths relative to it, or absolute)

     subject_id,dir,input
     SUBJ-0001,/Volumes/…/clonal/SUBJ-0001,/Volumes/…/inputs/SUBJ-0001.tsv
     SUBJ-0002,/Volumes/…/clonal/SUBJ-0002,       ← no input: no scatter
     SUBJ-0003,,                                  ← blank dir: no clonal data

   `dir`: what your pipeline writes (clonal_records.py reads it). A
   folder without `.complete` hasn't finished: it's left out, and the
   command says which.
   `input` (optional column): the file you gave PyClone-VI (-i). Its read
   counts and copy number give each mutation its OWN CCF, for the scatter
   (§5b). PhyClone's mutations.tsv can't: it gives every mutation its
   clone's CCF, so a clone's mutations would all be one dot.

 WHERE THE GENE COMES FROM (§2)

   PyClone's mutation_id is the text your pipeline wrote, chrom:pos:ref:alt.
   The mutation bundle's coding.tsv.gz already has each protein-changing
   mutation's gene, so we look the site up there:

     mutations.tsv                         mut/coding.tsv.gz
     chr2:25234373:C:T  ──── same site ───► chr2 25234373 C T … DNMT3A|missense_variant
                                                                   │
     a mutation with no match (non-coding, or not in the VCFs)     ▼
     has no gene: it's counted, not shown                      gene, consequence

 WHAT IT WRITES  (web/data/study/clonal/)

   manifest.json   subjects, each one's samples, what was left out
   mutations.json  one row per subject × mutation WITH A GENE:
                   gene, consequence, clone, status, CCF in each sample
   trees.json      each subject's tree and every clone's size per sample
                   (for the fish plots, later)
   samples.csv     sample_id,caller: every sample in a finished run, for
                   genvisnx-cohort's --module clonal=… (next branch)
   ccf/<subject>.json  ┐ EVERY mutation of one subject (gene or not), with
   ccf/<subject>.bin   ┘ its own CCF from the input file, for the scatter;
                         only subjects with an `input` (§5b)

 THE CHECKS (stop, with a message, before anything is written)
   • every subject in the manifest is in cohort.csv
   • every sample in a subject's run belongs to THAT subject in cohort.csv
   • every mutation_id is chrom:pos:ref:alt

 The output holds patients' mutations, so it's as private as the input.
 Keep it in web/data/study/, which git ignores.
═══════════════════════════════════════════════════════════════════
"""

import argparse
import gzip
import json
import struct
from pathlib import Path

import polars as pl

from genvisnx.clonal_records import STATUSES, SubjectClones, is_complete, read_subject
from genvisnx.cn_records import accept_short_id_names, read_table_as_text
from genvisnx.cohort import read_sample_sheet
from genvisnx.files import write_json
from genvisnx.genome import normalize_chrom
from genvisnx.progress import progress

FORMAT_VERSION = 1           # the page checks this
CCF_FORMAT = 2               # …and this, for the ccf/ files (1 was one byte per CCF)
CCF_STEPS = 10_000           # a CCF is stored as round(ccf × 10,000): 0.01% steps
NO_CCF = 65_535              # the value for "no CCF in this sample" (real ones are 0-10,000)
CALLER = "phyclone"          # the caller name in samples.csv (→ "clonal:phyclone" in cohort.json)


# ═════════════════════════════════════════════════════════════════
#  1. The manifest: which folder is whose
# ═════════════════════════════════════════════════════════════════
def read_clonal_manifest(path: str | Path) -> list[dict]:
    """[{"subject_id": "SUBJ-0001", "dir": Path(…), "input": Path(…) or None}, …]
    for rows with a folder.

    A blank `dir` means no clonal data for that subject: it's skipped,
    like a blank `file` in the other manifests. `input` is optional (the
    column, and each cell): without it the subject just has no scatter.
    """
    path = Path(path)
    table = accept_short_id_names(read_table_as_text(path))

    # ── 1. The two columns ───────────────────────────────────────
    missing = [col for col in ["subject_id", "dir"] if col not in table.columns]
    if missing:
        raise ValueError(f"{path.name}: missing column(s) {missing}. Expected: subject_id,dir")

    # ── 2. Each subject once ─────────────────────────────────────
    twice = table.filter(pl.col("subject_id").is_duplicated())["subject_id"].unique().to_list()
    if twice:
        raise ValueError(f"{path.name}: subject(s) listed twice: {sorted(twice)[:10]}")

    # ── 3. Rows with a folder; paths relative to the manifest ────
    def resolve(text: str) -> Path:
        where = Path(text.strip())
        return where if where.is_absolute() else path.parent / where

    if "input" not in table.columns:
        table = table.with_columns(pl.lit(None, dtype=pl.Utf8).alias("input"))

    rows = []
    for subject_id, folder, given in table.select("subject_id", "dir", "input").iter_rows():
        if not folder or not folder.strip():
            continue
        folder = resolve(folder)
        if not folder.is_dir():
            raise ValueError(f"{path.name}: {subject_id}'s folder doesn't exist: {folder}")
        input_file = resolve(given) if given and given.strip() else None
        if input_file is not None and not input_file.is_file():
            raise ValueError(f"{path.name}: {subject_id}'s input file doesn't exist: {input_file}")
        rows.append({"subject_id": subject_id.strip(), "dir": folder, "input": input_file})
    return rows


# ═════════════════════════════════════════════════════════════════
#  2. The gene of each mutation, from the mutation bundle
# ═════════════════════════════════════════════════════════════════
def parse_mutation_id(mutation_id: str) -> tuple[str, int, str, str]:
    """ "chr2:25234373:C:T" → ("chr2", 25234373, "C", "T") """
    parts = mutation_id.split(":")
    if len(parts) != 4 or not parts[1].isdigit():
        raise ValueError(f"mutation_id {mutation_id!r} isn't chrom:pos:ref:alt")
    chrom, pos, ref, alt = parts
    return normalize_chrom(chrom), int(pos), ref.upper(), alt.upper()


def read_gene_lookup(mut_dir: str | Path) -> dict[tuple, dict]:
    """{(chrom, pos, ref, alt): {"gene", "consequence", "hgvsp"}} from coding.tsv.gz.

    coding.tsv.gz has one row per sample carrying a protein-changing
    mutation; its last column is VEP's note for the chosen transcript,
    its fields joined by "|" in the order manifest.json's csqFields gives.
    The gene is a property of the SITE, so any sample's row will do.
    """
    mut_dir = Path(mut_dir)
    coding_path = mut_dir / "coding.tsv.gz"
    manifest_path = mut_dir / "manifest.json"
    if not coding_path.exists() or not manifest_path.exists():
        raise ValueError(
            f"{mut_dir}: no mutation bundle here (coding.tsv.gz + manifest.json). "
            "Run genvisnx-mut first: the genes come from it."
        )

    # ── Which "|" field is which (the VCF header decided the order) ─
    fields = json.loads(manifest_path.read_text())["csqFields"]

    lookup: dict[tuple, dict] = {}
    with gzip.open(coding_path, "rt") as handle:
        columns = handle.readline().rstrip("\n").split("\t")     # the header line
        for line in handle:
            row = dict(zip(columns, line.rstrip("\n").split("\t")))
            key = (normalize_chrom(row["chrom"]), int(row["pos"]), row["ref"].upper(), row["alt"].upper())
            if key in lookup:
                continue                                         # already seen in another sample
            note = dict(zip(fields, row["csq"].split("|")))
            lookup[key] = {
                "gene": note.get("SYMBOL") or note.get("Gene") or None,
                "consequence": note.get("Consequence") or None,
                "hgvsp": note.get("HGVSp") or None,
            }
    return lookup


# ═════════════════════════════════════════════════════════════════
#  3. Checks against the sample sheet
# ═════════════════════════════════════════════════════════════════
def check_against_sheet(subjects: list[SubjectClones], sheet: pl.DataFrame) -> None:
    """Every run's samples must be in cohort.csv, under the run's subject.

    A sample under the wrong subject would put one person's mutations in
    another person's tree, so we stop rather than draw it.
    """
    subject_of = dict(sheet.select("sample_id", "subject_id").iter_rows())

    for subject in subjects:
        for sample in subject.samples:
            if sample not in subject_of:
                raise ValueError(f"{subject.subject_id}: sample {sample} isn't in the sample sheet")
            if subject_of[sample] != subject.subject_id:
                raise ValueError(
                    f"{subject.subject_id}: sample {sample} belongs to {subject_of[sample]} "
                    "in the sample sheet"
                )


# ═════════════════════════════════════════════════════════════════
#  4. One subject → its rows for mutations.json and its tree
# ═════════════════════════════════════════════════════════════════
def mutation_rows(subject: SubjectClones, genes: dict[tuple, dict], skipped: dict) -> list[dict]:
    """One row per mutation that has a gene, CCFs gathered into {sample: ccf}.

    mutations.tsv is LONG (mutation × sample); the page wants one row per
    mutation, so this is a dcast(mutation_id ~ sample_id, value.var = "ccf").
    """
    rows = []
    for (mutation_id,), group in subject.mutations.group_by(["mutation_id"], maintain_order=True):
        annotation = genes.get(parse_mutation_id(mutation_id))
        if annotation is None or annotation["gene"] is None:
            skipped["no_gene"] += 1
            continue

        first = group.row(0, named=True)                   # clone and status are the same in every sample
        row = {
            "subject": subject.subject_id,
            "mutation_id": mutation_id,
            **annotation,
            "clone": first["clone_id"],
            "status": first["status"],
            "ccf": dict(group.select("sample_id", "ccf").iter_rows()),
        }
        # PyClone-VI's certainty is per mutation: it repeats it in every sample's row
        if "pyclone_prob" in group.columns:
            row["pyclone_prob"] = first["pyclone_prob"]
        rows.append(row)
    return rows


def tree_entry(subject: SubjectClones) -> dict:
    """The tree and each clone's size per sample: everything a fish plot needs but time.

        { "parent": {"0": "root", "1": "0"}, "founders": ["0"],
          "ccf":         {"S1_base": {"root": 1.0, "0": 0.95, "1": 0.70}, …},
          "clonal_prev": {"S1_base": {"root": 0.05, "0": 0.25, "1": 0.70}, …} }
    """
    sizes = {"ccf": {}, "clonal_prev": {}}
    for sample, clone, ccf, own in subject.prevalence.select(
        "sample_id", "clone_id", "ccf", "clonal_prev"
    ).iter_rows():
        sizes["ccf"].setdefault(sample, {})[clone] = ccf
        sizes["clonal_prev"].setdefault(sample, {})[clone] = own
    return {"parent": subject.parent, "founders": subject.founders, **sizes}


# ═════════════════════════════════════════════════════════════════
#  5. Build and write
# ═════════════════════════════════════════════════════════════════
def build(sheet_path: str | Path, manifest_path: str | Path, mut_dir: str | Path,
          synthetic: bool = False) -> dict:
    """Read everything and return {"manifest", "mutations", "trees", "samples"}.

    Nothing is written here, so the tests can look at the result directly.
    """
    sheet = read_sample_sheet(sheet_path)
    entries = read_clonal_manifest(manifest_path)
    genes = read_gene_lookup(mut_dir)

    # ── 1. Subjects in the manifest must be in the sheet ─────────
    known = set(sheet["subject_id"])
    unknown = sorted(e["subject_id"] for e in entries if e["subject_id"] not in known)
    if unknown:
        raise ValueError(f"{Path(manifest_path).name}: subject(s) not in the sample sheet: {unknown[:10]}")

    # ── 2. Read each finished folder ─────────────────────────────
    unfinished = [e["subject_id"] for e in entries if not is_complete(e["dir"])]
    subjects = [
        read_subject(e["dir"], e["subject_id"])
        for e in progress(entries, "Reading PhyClone runs")
        if is_complete(e["dir"])
    ]
    check_against_sheet(subjects, sheet)

    # ── 3. Mutations with a gene, and every tree ─────────────────
    skipped = {"no_gene": 0}
    mutations = [row for s in subjects for row in mutation_rows(s, genes, skipped)]
    trees = {s.subject_id: tree_entry(s) for s in subjects}

    # ── 3b. Every mutation's own CCF, for subjects with an input ──
    inputs = {e["subject_id"]: e["input"] for e in entries}
    taken: set[str] = set()
    ccf_counts = {"not_in_tree": 0, "no_reads": 0}
    ccf = {}
    for s in progress([s for s in subjects if inputs.get(s.subject_id)], "Reading PyClone-VI inputs"):
        reads = read_pyclone_input(inputs[s.subject_id])
        reads = reads.filter(pl.col("sample_id").is_in(s.samples))      # this subject's samples only
        ccf[s.subject_id] = (safe_name(s.subject_id, taken), *ccf_files(s, genes, reads, ccf_counts))

    # ── 4. Who's in it ───────────────────────────────────────────
    manifest = {
        "format": FORMAT_VERSION,
        "synthetic": synthetic,                                # made up? The page says so
        "statuses": STATUSES,                                  # earliest first
        "subjects": {s.subject_id: s.samples for s in subjects},
        "several_founders": sorted(s.subject_id for s in subjects if len(s.founders) > 1),
        "nMutations": len(mutations),
        "skipped": {**skipped, "unfinished": sorted(unfinished)},
        "ccf": {
            "format": CCF_FORMAT,
            "files": {subject: f"ccf/{name}" for subject, (name, _, _) in ccf.items()},
            "no_input": sorted(s.subject_id for s in subjects if s.subject_id not in ccf),
            # ── what PhyClone's CCF is a share OF, per subject ──────
            #    "input"      PyClone-VI was given purity (tumour_content):
            #                 the CCF is a share of CANCER cells
            #    "assumed 1"  it wasn't, so it took every cell as cancer:
            #                 the CCF is a share of ALL cells sampled
            #    A subject with no input file isn't listed: we can't tell.
            #    The fish plot words its heights by this.
            "purity": {subject: index["purity"] for subject, (_, index, _) in ccf.items()},
            **ccf_counts,
        },
    }
    samples = [(sample, CALLER) for s in subjects for sample in s.samples]
    return {"manifest": manifest, "mutations": mutations, "trees": trees, "samples": samples, "ccf": ccf}


# ═════════════════════════════════════════════════════════════════
#  5b. Every mutation's OWN CCF, one subject at a time (for the scatter)
# ═════════════════════════════════════════════════════════════════
#
#  WHERE IT COMES FROM: the file you gave PyClone-VI (manifest `input`):
#
#    mutation_id  sample_id  ref_counts alt_counts major_cn minor_cn normal_cn [tumour_content]
#
#  PhyClone's own ccf is its CLONE's, copied onto each mutation, so it
#  can't show whether a clone's mutations agree. From the reads we can.
#
#  THE FILES (docs/plans/clonal-scatter.md §3): small and fast at 50,000
#  mutations a subject.
#
#    ccf/P1.json  column-wise, one entry per mutation, in one order:
#                 { "format": 2, "samples": ["S1", "S2"], "purity": "input" | "assumed 1",
#                   "mutation_id": [...], "clone": [...], "gene": [... or null] }
#    ccf/P1.bin   the CCFs as 2-BYTE whole numbers (unsigned, little-endian),
#                 one per mutation per sample:
#
#                   [ S1: m1 m2 m3 … ][ S2: m1 m2 m3 … ]
#
#                 each = round(ccf × 10,000), so 0.8437 → 8437; 65,535 = none.
#
#  WHY 2 BYTES (format 2): format 1 kept one byte, whole percents. Every
#  dot then sat on a 101 × 101 grid, so the scatter looked like a
#  heatmap of little squares, and zooming in showed only the grid. In
#  0.01% steps the grid is far finer than any real CCF's precision. The
#  file doubles in size: 50,000 mutations × 2 samples is 200 kB.
#
#  Column-wise is how a data.table stores its columns: one list per
#  column, not one object per row (which would repeat every name).
# ─────────────────────────────────────────────────────────────────
INPUT_COLUMNS = ["mutation_id", "sample_id", "ref_counts", "alt_counts", "major_cn", "minor_cn", "normal_cn"]


def read_pyclone_input(path: str | Path) -> pl.DataFrame:
    """PyClone-VI's input file, numbers as numbers. tumour_content is
    optional: PyClone-VI takes 1.0 when it's missing, and so do we."""
    path = Path(path)
    table = read_table_as_text(path)
    missing = [c for c in INPUT_COLUMNS if c not in table.columns]
    if missing:
        raise ValueError(f"{path.name}: missing column(s) {missing}. Expected PyClone-VI's input: "
                         + ", ".join(INPUT_COLUMNS) + " (and optionally tumour_content)")
    if "tumour_content" not in table.columns:
        table = table.with_columns(pl.lit("1").alias("tumour_content"))
    numbers = INPUT_COLUMNS[2:] + ["tumour_content"]
    return table.select(
        pl.col("mutation_id").str.strip_chars(),
        pl.col("sample_id").str.strip_chars(),
        *[pl.col(c).cast(pl.Float64, strict=False) for c in numbers],
    )


def mutation_ccf(ref: float, alt: float, major: float, minor: float, normal: float,
                 purity: float = 1.0) -> float | None:
    """One mutation's CCF in one sample, from its reads and copy number.

    The share of reads with the mutation (VAF) is

        VAF = purity × CCF × m  /  (purity × (major + minor) + (1 − purity) × normal)

    where m (multiplicity) is how many copies carry it. Solved for CCF:

        CCF = VAF × (purity × (major + minor) + (1 − purity) × normal) / (purity × m)

    m is taken as 1, unless that gives a CCF above 1: then the mutation is
    on more copies, so m = the nearest whole number (at most `major`).
    The answer is capped at 1. None when there are no reads, no tumour,
    or no tumour copies of the site (a deletion).
    """
    values = [ref, alt, major, minor, normal, purity]
    if any(v is None for v in values) or ref + alt <= 0 or purity <= 0:
        return None
    total = major + minor
    if total <= 0:
        return None
    vaf = alt / (ref + alt)
    ccf = vaf * (purity * total + (1 - purity) * normal) / purity       # m = 1
    if ccf > 1:
        m = max(1, min(round(ccf), max(int(major), 1)))
        ccf /= m
    return min(ccf, 1.0)


def safe_name(subject_id: str, taken: set[str]) -> str:
    """A file name for a subject: letters, digits, . _ - kept; anything else → _.
    Two subjects that clean to the same name get -2, -3… so neither is lost."""
    base = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in subject_id).lstrip(".") or "subject"
    name, n = base, 1
    while name.lower() in taken:                     # some disks ignore case
        n += 1
        name = f"{base}-{n}"
    taken.add(name.lower())
    return name


def ccf_units(value) -> int:
    """0.8437 → 8437 (CCF × 10,000, kept within 0-10,000); no value → NO_CCF."""
    if value is None:
        return NO_CCF
    return max(0, min(CCF_STEPS, round(float(value) * CCF_STEPS)))


def ccf_files(subject: SubjectClones, genes: dict[tuple, dict], reads: pl.DataFrame,
              counts: dict) -> tuple[dict, bytes]:
    """(the .json part, the .bin part) for one subject: every mutation PhyClone
    placed (outliers too), with its own CCF from `reads` (the input file).

    counts gains "not_in_tree": input rows for mutations PhyClone didn't
    report (they have no clone to colour, so no dot), and "no_reads".
    """
    # ── one entry per mutation, in mutations.tsv's order ────────────
    first = subject.mutations.unique("mutation_id", keep="first", maintain_order=True)
    ids = first["mutation_id"].to_list()
    known = set(ids)
    index = {
        "format": CCF_FORMAT,
        "samples": subject.samples,
        "purity": "input" if (reads["tumour_content"] != 1).any() else "assumed 1",
        "mutation_id": ids,
        "clone": first["clone_id"].to_list(),
        "gene": [(genes.get(parse_mutation_id(m)) or {}).get("gene") for m in ids],
    }

    # ── each (mutation, sample)'s own CCF, from its reads ───────────
    ccf = {}
    for m, sample, ref, alt, major, minor, normal, purity in reads.iter_rows():
        if m not in known:
            counts["not_in_tree"] += 1
            continue
        ccf[(m, sample)] = mutation_ccf(ref, alt, major, minor, normal, purity)

    # ── 2-byte numbers, sample by sample ────────────────────────────
    #    "<H" = little-endian unsigned 16-bit: the order the browser
    #    reads them in (ccf-data.js, DataView.getUint16(…, true))
    units = []
    for sample in subject.samples:
        for m in ids:
            value = ccf.get((m, sample))
            if value is None:
                counts["no_reads"] += 1
            units.append(ccf_units(value))
    return index, struct.pack(f"<{len(units)}H", *units)


def write_bundle(built: dict, out_dir: str | Path) -> Path:
    """Write the four files, and the ccf/ folder, into out_dir."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    def dump(name: str, data) -> None:
        write_json(out / name, data, ensure_ascii=False, end="\n")

    dump("mutations.json", built["mutations"])
    dump("trees.json", built["trees"])
    (out / "samples.csv").write_text(
        "sample_id,caller\n" + "".join(f"{sample},{caller}\n" for sample, caller in built["samples"])
    )
    # ── ccf/: a .json and a .bin per subject (old ones cleared first,
    #    so a subject dropped from the manifest doesn't linger) ────
    folder = out / "ccf"
    if folder.exists():
        for old in folder.glob("*.json"):
            old.unlink()
        for old in folder.glob("*.bin"):
            old.unlink()
    folder.mkdir(exist_ok=True)
    for name, index, data in built["ccf"].values():
        dump(f"ccf/{name}.json", index)
        (folder / f"{name}.bin").write_bytes(data)

    dump("manifest.json", built["manifest"])                  # last: the page reads it first
    return out


# ═════════════════════════════════════════════════════════════════
#  6. Command line
# ═════════════════════════════════════════════════════════════════
def main(argv: list[str] | None = None) -> None:
    """Entry point for `genvisnx-clonal` (wired up in pyproject.toml)."""
    parser = argparse.ArgumentParser(description="PyClone-VI + PhyClone folders → the clonal page's data.")
    parser.add_argument("sheet", help="sample sheet (cohort.csv)")
    parser.add_argument("manifest", help="clonal manifest: subject_id,dir")
    parser.add_argument("--mut", required=True, help="the mutation bundle's folder (genvisnx-mut's -o)")
    parser.add_argument("-o", "--out", required=True, help="folder to write, e.g. ../web/data/study/clonal")
    parser.add_argument("--synthetic", action="store_true", help="mark the data as made up")
    args = parser.parse_args(argv)

    built = build(args.sheet, args.manifest, args.mut, args.synthetic)
    out = write_bundle(built, args.out)

    # ── Say what happened ────────────────────────────────────────
    m = built["manifest"]
    print(f"{len(m['subjects'])} subjects, {len(built['samples'])} samples, "
          f"{m['nMutations']:,} mutations with a gene → {out}")
    print(f"  left out: {m['skipped']['no_gene']:,} mutations with no gene (non-coding, or not in the VCFs)")
    if m["several_founders"]:
        print(f"  {len(m['several_founders'])} subject(s) with several founding clones (co-founders)")
    scatter = m["ccf"]
    print(f"  scatter: {len(scatter['files'])} subject(s) with a PyClone-VI input"
          + (f"; {len(scatter['no_input'])} without" if scatter["no_input"] else ""))
    if scatter["not_in_tree"]:
        print(f"  {scatter['not_in_tree']:,} input row(s) for mutations PhyClone didn't report: not drawn")
    if m["skipped"]["unfinished"]:
        print(f"  not finished (no .complete), left out: {', '.join(m['skipped']['unfinished'])}")


if __name__ == "__main__":
    main()

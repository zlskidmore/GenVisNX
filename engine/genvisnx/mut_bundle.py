"""
═══════════════════════════════════════════════════════════════════
 mut_bundle.py · VEP-annotated VCFs → the files the mutation pages read
═══════════════════════════════════════════════════════════════════

 WHY
   A browser can't open a whole-genome cohort's VCFs: millions of rows,
   gigabytes of text. So we read them ONCE, here, and write only what
   each page needs. Exomes go through the same way.

 RUN IT (from engine/)

   uv run genvisnx-mut ../data/study/mut-manifest.csv -o ../web/data/study/mut

 THE MANIFEST (.csv; paths are relative to it)

     sample_id,caller,file
     S001,vep,vcfs/S001.vep.vcf.gz         one VCF per sample…
     S002,vep,cohort.vep.vcf.gz            …or several samples in one VCF

   Tumour/normal VCF with other column names? Add a column `vcf_sample`
   with the tumour's name in the VCF. (See choose_column, §3.)

   A VCF with no sample columns at all is fine too, if it's one sample's:
   every row is then that sample's mutation, with no allele fraction.

 WHAT IT WRITES

   web/data/study/mut/
   ├── manifest.json            samples, chromosomes, consequence names
   ├── landscape.bin            EVERY mutation, 8 bytes each (§5)
   ├── coding.tsv.gz            the protein-changing ones, in full
   ├── genes.json               which chromosome each gene is on
   └── variants/chr7/140.tsv.gz those in or near genes, in full, in
                                1 Mb pieces: a lollipop plot loads one or two

 WHAT COUNTS
   SOMATIC calls with FILTER = PASS (or "."). Germline variants in the
   file would be counted as mutations, so give it somatic VCFs.

 The output holds patients' mutations, so it's as private as the input.
 Keep it in web/data/study/, which git ignores.
═══════════════════════════════════════════════════════════════════
"""

import argparse
import gzip
import shutil
import sys
import tempfile
from array import array
from collections import Counter
from collections.abc import Iterator
from pathlib import Path

from genvisnx.cn_manifest import read_manifest
from genvisnx.cn_records import accept_short_id_names, read_table_as_text
from genvisnx.files import open_text, write_json
from genvisnx.genome import CHROM_LENGTHS, chroms_from_text, genome_layout, normalize_chrom
from genvisnx.progress import progress

GENOME = "GRCh38"
CALLER = "vep"
FORMAT_VERSION = 1            # the pages check this
TILE = 1_000_000              # bp per file in variants/ (--tile-mb changes it)
FIRST_SAMPLE = 9              # the first sample's column in a VCF


# ─────────────────────────────────────────────────────────────────
#  1. Which consequences change the protein, most severe first
# ─────────────────────────────────────────────────────────────────
#
#  The same list as web/mutation/js/consequence.js (a test compares
#  them). It decides what goes in coding.tsv.gz, and which transcript
#  wins when several disagree. The pages name and colour the classes.
# ─────────────────────────────────────────────────────────────────
SEVERITY = {
    "stop_gained": 0,
    "frameshift_variant": 1,
    "splice_acceptor_variant": 2, "splice_donor_variant": 2,
    "start_lost": 3, "stop_lost": 3,
    "inframe_insertion": 4, "inframe_deletion": 4,
    "missense_variant": 5, "protein_altering_variant": 5,
}
NOT_CODING = 99


def severity(consequence: str) -> int:
    """ "stop_gained&splice_region_variant" → 0.  "intron_variant" → 99."""
    return min(SEVERITY.get(term, NOT_CODING) for term in consequence.split("&"))


# ─────────────────────────────────────────────────────────────────
#  2. VEP's annotation (the same rules as web/mutation/js/vcf.js)
# ─────────────────────────────────────────────────────────────────
def vep_alleles(ref: str, alts: list[str]) -> list[str]:
    """The ALTs as VEP spells them in CSQ's Allele field.

    If REF and EVERY ALT start with the same base, VEP drops it:
        CAG → C   is "-"          C → CT   is "T"
    """
    if all(alt[0] == ref[0] for alt in alts):
        return [alt[1:] or "-" for alt in alts]
    return alts


def pick_entry(entries: list[dict]) -> dict | None:
    """One annotation from the several transcripts VEP reports.

    VEP's own PICK if it made one, else the canonical transcripts, else
    all of them; and of those, the most severe. ("Canonical" alone isn't
    enough: a missense change in one gene can be "upstream" of the next
    gene's canonical transcript.)
    """
    if not entries:
        return None
    candidates = (
        [e for e in entries if e.get("PICK") == "1"]
        or [e for e in entries if e.get("CANONICAL") == "YES"]
        or entries
    )
    return min(candidates, key=lambda e: severity(e["Consequence"]))   # first one, if tied


def annotate(ref: str, alts: list[str], csq: str, fields: list[str]) -> list[dict | None]:
    """The picked annotation of each ALT (None where VEP has nothing)."""
    entries = [dict(zip(fields, entry.split("|"))) for entry in csq.split(",")] if csq else []

    if entries and "ALLELE_NUM" in entries[0]:             # exact, when VEP wrote it
        return [pick_entry([e for e in entries if e["ALLELE_NUM"] == str(k + 1)])
                for k in range(len(alts))]
    return [pick_entry([e for e in entries if e["Allele"] == allele])
            for allele in vep_alleles(ref, alts)]


# ─────────────────────────────────────────────────────────────────
#  3. Reading one VCF
# ─────────────────────────────────────────────────────────────────
def read_header(lines: Iterator[str], path: Path) -> dict:
    """Read up to #CHROM: CSQ's field names, the columns, the tumour's name."""
    fields, tumor = None, None
    for line in lines:
        line = line.rstrip("\n")
        # ── CSQ's fields, in the order THIS file has them ────────
        if line.startswith("##INFO=<ID=CSQ,"):
            fields = line.split("Format: ")[1].rstrip('">').strip().split("|")
        # ── Mutect2 says which column is the tumour ──────────────
        elif line.startswith("##tumor_sample="):
            tumor = line.split("=", 1)[1]
        # ── the wrong genome would misplace every mutation ───────
        elif line.startswith("##contig=<"):
            parts = dict(p.split("=", 1) for p in line[10:].rstrip(">").split(",") if "=" in p)
            expected = CHROM_LENGTHS[GENOME].get(normalize_chrom(parts.get("ID", "")))
            if expected and parts.get("length", str(expected)) != str(expected):
                raise ValueError(f"{path}: {parts['ID']} isn't as long as in {GENOME}. "
                                 "Was this VCF made with another genome build?")
        elif line.startswith("#CHROM"):
            if not fields:
                raise ValueError(f"{path}: no INFO/CSQ in the header. Annotate it with VEP first.")
            names = line.split("\t")
            return {"file": path, "fields": fields, "tumor": tumor,
                    "n_columns": len(names), "columns": names[FIRST_SAMPLE:]}
    raise ValueError(f"{path}: no #CHROM line. Is this a VCF?")


def choose_column(header: dict, sample: str, vcf_sample: str | None, path: Path) -> int | None:
    """Which of the VCF's sample columns is this sample? None if it has no sample columns.

    In order: the manifest's `vcf_sample`; a column named like the sample;
    the one Mutect2 calls the tumour; one named TUMOR; the only column.
    Anything else is an error: guessing could count the normal's variants.
    """
    columns = header["columns"]
    if not columns and not vcf_sample:
        return None
    if vcf_sample:
        names = [vcf_sample]
    else:
        names = [sample, header["tumor"], *[c for c in columns if c.upper() in ("TUMOR", "TUMOUR")]]
        if len(columns) == 1:
            names += columns
    for name in names:
        if name in columns:
            return FIRST_SAMPLE + columns.index(name)
    raise ValueError(f"{path}: which column is {sample}? It has {columns}. "
                     "Say so in a `vcf_sample` column in the manifest.")


def carried_alleles(gt: str | None, n_alts: int) -> list[int]:
    """Genotype → the ALT numbers carried.   "0/1" → [1]   "1|2" → [1, 2]   "0/0" → []

    No genotype at all (Strelka doesn't write one): every ALT. A somatic
    caller only lists a site because the tumour has it.
    """
    if gt is None:
        return list(range(1, n_alts + 1))
    numbers = {int(a) for a in gt.replace("|", "/").split("/") if a.isdigit()}
    return sorted(n for n in numbers if 0 < n <= n_alts)


def allele_fraction(ad: str | None, allele: int) -> str:
    """Variant allele fraction from AD, as text.   "30,10", 1 → "0.25".   "" if unknown."""
    depths = [int(d) if d.isdigit() else 0 for d in (ad or "").split(",")]
    if allele >= len(depths) or sum(depths) == 0:
        return ""
    return f"{depths[allele] / sum(depths):.4g}"


def read_mutations(lines: Iterator[str], header: dict, columns: dict[int, int],
                   skipped: Counter) -> Iterator[dict]:
    """The mutations in the rest of a VCF, one per sample × ALT.

    columns  {VCF column number: sample number}, or {None: sample number}
             for a VCF with no sample columns: every row is that sample's
    skipped  counts what we leave out, by reason (changed in place)
    """
    fields = header["fields"]
    n_columns = header["n_columns"]
    several = len(columns) > 1                         # then the genotypes must say who has it
    for line in lines:
        row = line.rstrip("\n").split("\t")
        if row == [""]:
            continue                                   # a blank line
        if len(row) != n_columns:                      # a broken file: don't guess
            raise ValueError(f"{header['file']}: a row has {len(row)} columns, but the header has "
                             f"{n_columns}. Every row must have the header's columns.")

        # ── a. Does this row count? ──────────────────────────────
        chrom = normalize_chrom(row[0])
        if chrom not in CHROM_LENGTHS[GENOME]:
            skipped["otherContig"] += 1
            continue
        if row[6] not in ("PASS", "."):
            skipped["filtered"] += 1
            continue

        # ── b. Who carries which ALT? ────────────────────────────
        alts = row[4].split(",")
        carriers = []                                  # (sample number, ALT number, VAF)
        for column, sample in columns.items():
            # FORMAT "GT:AD" and "0/1:30,10" → {"GT": "0/1", "AD": "30,10"}
            values = {} if column is None else dict(zip(row[8].split(":"), row[column].split(":")))
            if several and "GT" not in values:
                raise ValueError("a VCF with several samples needs genotypes (FORMAT/GT)")
            for n in carried_alleles(values.get("GT"), len(alts)):
                if alts[n - 1] != "*":                 # "*" = covered by another deletion
                    carriers.append((sample, n, allele_fraction(values.get("AD"), n)))
        if not carriers:
            skipped["notCarried"] += 1
            continue

        # ── c. What does it do? ──────────────────────────────────
        csq = next((p[4:] for p in row[7].split(";") if p.startswith("CSQ=")), "")
        notes = annotate(row[3], alts, csq, fields)
        for sample, n, vaf in carriers:
            note = notes[n - 1]
            if note is None:
                skipped["noAnnotation"] += 1
                continue
            yield {"chrom": chrom, "pos": int(row[1]), "ref": row[3], "alt": alts[n - 1],
                   "sample": sample, "vaf": vaf, "csq": note}


# ─────────────────────────────────────────────────────────────────
#  4. The manifest → which VCF holds which sample
# ─────────────────────────────────────────────────────────────────
def read_files(manifest_path: str | Path) -> list[dict]:
    """[{sample, path, vcf_sample}], in the manifest's order. Raises on mistakes."""
    manifest_path = Path(manifest_path)
    read_manifest(manifest_path)                       # the checks every manifest gets
    raw = accept_short_id_names(read_table_as_text(manifest_path))
    if "file" not in raw.columns:
        raise ValueError(f"{manifest_path.name}: missing column 'file' (each sample's VCF)")

    files = []
    for row in raw.iter_rows(named=True):
        if (row["caller"] or "").strip().lower() == CALLER and (row["file"] or "").strip():
            files.append({
                "sample": row["sample_id"].strip(),
                "path": manifest_path.parent / row["file"].strip(),
                "vcf_sample": (row.get("vcf_sample") or "").strip() or None,
            })
    if not files:
        raise ValueError(f"{manifest_path.name}: no rows with caller '{CALLER}' and a file")
    missing = [f"{f['sample']}: {f['path']}" for f in files if not f["path"].is_file()]
    if missing:
        raise ValueError(f"{len(missing)} VCF(s) not found:\n  " + "\n  ".join(missing))
    return files


# ─────────────────────────────────────────────────────────────────
#  5. Writing
# ─────────────────────────────────────────────────────────────────
#
#  TWO PASSES, so memory stays small however big the cohort:
#
#    VCFs ──► one scratch file per chromosome ──► sort each ──► the outputs
#             (written as we read)                 (one at a time)
#
#  landscape.bin is three lists, one after the other, N = all mutations
#  sorted by chromosome then position. manifest.json says where each
#  chromosome starts in them.
#
#      N × 4 bytes   position, zero-based
#      N × 2 bytes   which consequence  (manifest.consequences[i])
#      N × 2 bytes   which sample       (manifest.samples[i])
# ─────────────────────────────────────────────────────────────────
COLUMNS = ["chrom", "pos", "ref", "alt", "sample", "vaf", "csq"]      # of the .tsv.gz files


def write_gz(path: Path, rows: list[str]) -> None:
    """A gzipped table with a header line."""
    path.parent.mkdir(parents=True, exist_ok=True)
    text = "\n".join(["\t".join(COLUMNS), *rows]) + "\n"
    path.write_bytes(gzip.compress(text.encode(), mtime=0))    # mtime=0: same input, same file


def write_bundle(manifest_path: str | Path, out_dir: str | Path,
                 chroms: list[str] | None = None, tile: int = TILE) -> dict:
    """Read every VCF, write everything, return the page's manifest.

    chroms   only these chromosomes (default: all 24); mutations elsewhere
             are counted as "off the main chromosomes" and left out
    tile     bp per file in variants/: bigger = fewer files, for a small cohort

    The steps, each its own function below:
        a. first pass    every VCF → one scratch file per chromosome
        b. second pass   each chromosome sorted → its tiles and columns
        c. landscape.bin, coding.tsv.gz, genes.json
        d. manifest.json, LAST: its presence means "complete"
    """
    out = Path(out_dir)
    chroms = chroms or chroms_from_text(None)
    files = read_files(manifest_path)
    samples = [f["sample"] for f in files]

    with tempfile.TemporaryDirectory() as scratch_dir:
        scratch_dir = Path(scratch_dir)

        # ── a. First pass: VCFs → scratch files ──────────────────
        tally = read_all_vcfs(files, samples, scratch_dir, chroms)

        # Nothing at all is a mistake somewhere, not a result
        if tally["n_found"] == 0:
            raise ValueError("no mutations in any VCF. Left out: "
                             + ", ".join(f"{n:,} {why}" for why, n in tally["skipped"].items()))

        # ── b. Second pass: sort each chromosome, write ──────────
        #      (last run's pieces first: a gene may have none this time)
        if (out / "manifest.json").exists():
            (out / "manifest.json").unlink()           # until we're done, there IS no bundle
        shutil.rmtree(out / "variants", ignore_errors=True)
        out.mkdir(parents=True, exist_ok=True)

        names = list(tally["consequences"])            # consequence number → its name
        written = write_chromosomes(scratch_dir, out, names, chroms, tile)

    # ── c. The whole-genome files ────────────────────────────────
    write_landscape(out / "landscape.bin", written["positions"], written["kinds"], written["who"])
    write_gz(out / "coding.tsv.gz", written["coding"])
    genes = dict(sorted(tally["genes"].items()))
    write_json(out / "genes.json", genes)

    # ── d. The manifest LAST: its presence means "complete" ──────
    page_manifest = {
        "version": FORMAT_VERSION, "assembly": GENOME, "samples": samples,
        "nMutations": len(written["positions"]), "nCoding": len(written["coding"]),
        "skipped": dict(tally["skipped"]),
        "vcfsWithoutSampleColumns": tally["no_columns"],
        "consequences": names, "csqFields": tally["csq_fields"],
        "chromosomes": written["chromosomes"],
        "tileSize": tile, "tiles": written["tiles"],
    }
    write_json(out / "manifest.json", page_manifest)
    return page_manifest


# ── a. First pass: every VCF → one scratch file per chromosome ───
#
#  Each scratch line is one mutation in one sample:
#      pos  ref  alt  sample#  vaf  consequence#  csq
#  (the chromosome is the file's name). Numbers stand in for the
#  sample and consequence names, to keep the files small.
#
#  Returns the tally the manifest needs:
#      skipped       why rows were left out → how many
#      consequences  "intron_variant" → its number, numbered as met
#      genes         "TP53" → "chr17"
#      csq_fields    CSQ's field names, from the first VCF
#      n_found       mutations written
#      no_columns    VCFs with no sample columns
def read_all_vcfs(files: list[dict], samples: list[str], scratch_dir: Path, chroms: list[str]) -> dict:
    by_path: dict[Path, list[int]] = {}                # each VCF is read once
    for i, f in enumerate(files):
        by_path.setdefault(f["path"], []).append(i)

    tally = {
        "skipped": Counter(filtered=0, notCoding=0, noAnnotation=0, otherContig=0, notCarried=0),
        "consequences": {},
        "genes": {},
        "csq_fields": None,
        "n_found": 0,
        "no_columns": 0,
    }

    scratch = {c: open(scratch_dir / c, "w") for c in chroms}
    try:
        for path, indices in progress(by_path.items(), "Reading VCFs"):
            with open_text(path) as lines:
                header = read_header(lines, path)
                tally["csq_fields"] = tally["csq_fields"] or header["fields"]
                columns = vcf_columns(header, path, indices, files, samples, tally)
                for m in read_mutations(lines, header, columns, tally["skipped"]):
                    if m["chrom"] not in scratch:          # not one of --chroms
                        tally["skipped"]["otherContig"] += 1
                        continue
                    write_scratch_line(m, scratch, tally)
    finally:
        for handle in scratch.values():
            handle.close()
    return tally


# Which VCF column holds which sample: {column: sample number}
#   One sample's VCF may have no sample columns at all (sites only):
#   then its column is None, and that only works for a VCF used once.
def vcf_columns(header: dict, path: Path, indices: list[int], files: list[dict],
                samples: list[str], tally: dict) -> dict:
    columns = {choose_column(header, samples[i], files[i]["vcf_sample"], path): i
               for i in indices}
    if None in columns:
        tally["no_columns"] += 1
        if len(indices) > 1:
            raise ValueError(f"{path}: {len(indices)} samples share this VCF, but it has no "
                             "sample columns to say whose mutation is whose")
    if len(columns) < len(indices):
        raise ValueError(f"{path}: two samples use the same column of this VCF")
    return columns


# One mutation → one line of its chromosome's scratch file
def write_scratch_line(m: dict, scratch: dict, tally: dict) -> None:
    tally["n_found"] += 1
    note = m["csq"]                                    # the chosen CSQ entry, as a dict
    gene = note.get("SYMBOL") or note.get("Gene") or ""
    kind = tally["consequences"].setdefault(note["Consequence"], len(tally["consequences"]))
    if severity(note["Consequence"]) == NOT_CODING:
        tally["skipped"]["notCoding"] += 1
    if gene:
        tally["genes"].setdefault(gene, m["chrom"])
    # the annotation in full, only if it's about a gene
    csq = "|".join(note.get(f, "") for f in tally["csq_fields"]) if gene else ""
    scratch[m["chrom"]].write("\t".join([
        str(m["pos"]), m["ref"], m["alt"], str(m["sample"]), m["vaf"], str(kind), csq,
    ]) + "\n")


# ── b. Second pass: one chromosome at a time, sorted ─────────────
#
#  Sorted by position, then sample, then alt. Each mutation adds to the
#  three landscape columns; one with an annotation also goes in its
#  1 Mb tile (variants/<chrom>/<tile>.tsv.gz), and, if it changes a
#  protein, in coding.tsv.gz.
#
#  names   consequence number → its name (for severity)
def write_chromosomes(scratch_dir: Path, out: Path, names: list[str],
                      chroms: list[str], tile: int) -> dict:
    positions, kinds, who = array("I"), array("H"), array("H")
    coding: list[str] = []
    chromosomes = []
    tiles: dict[str, list[int]] = {}

    layout = genome_layout(GENOME, chroms).select("chrom", "length", "offset").to_dicts()
    for info in progress(layout, "Writing chromosomes"):
        chrom = info["chrom"]
        rows = [line.rstrip("\n").split("\t") for line in open(scratch_dir / chrom)]
        rows.sort(key=lambda r: (int(r[0]), int(r[3]), r[2]))     # pos, sample, alt
        chromosomes.append({**info, "start": len(positions), "count": len(rows)})

        pieces: dict[int, list[str]] = {}              # tile number → its lines
        for pos, ref, alt, sample, vaf, kind, csq in rows:
            positions.append(int(pos) - 1)
            kinds.append(int(kind))
            who.append(int(sample))
            if csq:
                text = "\t".join([chrom, pos, ref, alt, sample, vaf, csq])
                pieces.setdefault((int(pos) - 1) // tile, []).append(text)
                if severity(names[int(kind)]) != NOT_CODING:
                    coding.append(text)
        for piece, lines in pieces.items():
            write_gz(out / "variants" / chrom / f"{piece}.tsv.gz", lines)
        if pieces:
            tiles[chrom] = sorted(pieces)

    return {"positions": positions, "kinds": kinds, "who": who,
            "coding": coding, "chromosomes": chromosomes, "tiles": tiles}


# ── c. landscape.bin: the three columns, one after the other ─────
def write_landscape(path: Path, positions: array, kinds: array, who: array) -> None:
    with open(path, "wb") as f:
        for column in (positions, kinds, who):
            if sys.byteorder == "big":                 # the pages expect little-endian
                column.byteswap()
            column.tofile(f)


# ─────────────────────────────────────────────────────────────────
#  6. Command line
# ─────────────────────────────────────────────────────────────────
def main(argv: list[str] | None = None) -> None:
    """Entry point for `genvisnx-mut` (wired up in pyproject.toml)."""
    parser = argparse.ArgumentParser(
        description="Turn a cohort's VEP-annotated VCFs into the mutation pages' data."
    )
    parser.add_argument("manifest", help="mut-manifest.csv: sample_id, caller (vep), file")
    parser.add_argument("-o", "--out", required=True, help="output folder, e.g. ../web/data/study/mut")
    parser.add_argument("--chroms", help="only these chromosomes, e.g. chr7,chr12 (default: all 24)")
    parser.add_argument("--tile-mb", type=int, default=TILE // 1_000_000,
                        help="Mb per file in variants/ (default 1; a small cohort can use 250: one per chromosome)")
    args = parser.parse_args(argv)

    # ── Build. A mistake in the input is shown as one plain message ─
    try:
        if args.tile_mb < 1:
            raise ValueError("--tile-mb must be at least 1")
        done = write_bundle(args.manifest, args.out, chroms_from_text(args.chroms), args.tile_mb * 1_000_000)
    except ValueError as error:
        raise SystemExit(f"error: {error}") from None

    # ── Say what happened, and what was left out ─────────────────
    print(f"{len(done['samples'])} samples, {done['nMutations']:,} mutations "
          f"({done['nCoding']:,} protein-changing) → {args.out}")
    s = done["skipped"]
    print(f"left out: {s['filtered']:,} filtered rows, {s['otherContig']:,} off the main chromosomes, "
          f"{s['noAnnotation']:,} calls VEP didn't annotate, "
          f"{s['notCarried']:,} rows the sample's genotype says it doesn't have")
    if n := done["vcfsWithoutSampleColumns"]:
        print(f"note: {n:,} VCF(s) have no sample columns. Every row was counted as its sample's, "
              "with no allele fraction")

    # ── A sample with nothing is usually a wrong column or file ──
    seen = set()
    data = array("H")
    with open(Path(args.out) / "landscape.bin", "rb") as f:
        f.seek(done["nMutations"] * 6)                 # skip the 4-byte and the first 2-byte list
        data.fromfile(f, done["nMutations"])
    seen.update(data)
    empty = [s for i, s in enumerate(done["samples"]) if i not in seen]
    if empty:
        print(f"note: no mutations at all in {len(empty)} sample(s): {', '.join(empty[:10])}")


if __name__ == "__main__":
    main()

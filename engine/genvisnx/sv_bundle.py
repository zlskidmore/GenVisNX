"""
═══════════════════════════════════════════════════════════════════
 sv_bundle.py · One SV VCF per sample → the Structural variants page's data
═══════════════════════════════════════════════════════════════════

 WHY
   The SV page can read ONE multi-sample VCF in the browser (a small study,
   or "Open a VCF…"). A cohort usually has one VCF per sample instead:
   DRAGEN and Manta write one per tumour/normal pair. Merging them into
   one VCF would need a column per sample (nearly all "."), so
   this writes what the page actually uses: its list of events, as JSON.

 RUN IT (from engine/)

   uv run genvisnx-sv ../data/study/sv-manifest.csv -o ../web/data/study/sv.json

 THE MANIFEST (.csv; paths are relative to it, or absolute)

     sample_id,caller,file
     S001,dragen,/path/to/S001.sv.vcf.gz
     S002,manta,vcfs/S002.somaticSV.vcf.gz

   caller is dragen or manta (DRAGEN's SV caller IS Manta: same VCF).
   A sample with no file isn't counted.

 TUMOUR / NORMAL: WHICH COLUMN?
   A somatic VCF has two sample columns, the normal and the tumour, and
   the normal often has a few supporting reads. Reading both would count
   the normal as a carrier. So we read ONE column: the one named like
   the manifest's sample_id (or `vcf_sample`, if the names differ), the
   same rule as the mutation bundle (mut_bundle.choose_column).

 WHAT IT WRITES  (the same shape as parseSvVcf in web/sv/js/sv-vcf.js)

   {
     "format": 1,
     "samples": ["S001", …],     every sample with a file, events or not
     "events":  [ event, … ],    see sv-vcf.js for the fields
     "skipped": { filtered, insertions, offGenome, unknownType },
     "chromosomes": ["chr7", …]  the ones round the circle (--chroms; default all 24)
   }

 THE RULES ARE THE PAGE'S, rewritten in Python (§3 mirrors sv-vcf.js §6):
   • FILTER is PASS or "."
   • both breakpoints on chr1-22, X or Y; insertions aren't drawn
   • a translocation's two records (MATEID) count once, within a file
   • the sample has the event: its GT says so, or, with no GT (somatic
     DRAGEN/Manta), it has at least one supporting read (PR or SR)

 THE SAME SV IN SEVERAL SAMPLES (§4)
   Events with the same type and the same two breakpoints, to the base,
   become ONE event with several carriers, as in a jointly called VCF.
   The page's line width (how many samples share that exact event)
   then means what it says.

 The output holds patients' variants, so it's as private as the input.
 Keep it in web/data/study/, which git ignores.
═══════════════════════════════════════════════════════════════════
"""

import argparse
import re
from collections.abc import Iterator
from pathlib import Path

from genvisnx.cn_manifest import read_manifest
from genvisnx.cn_records import accept_short_id_names, read_table_as_text
from genvisnx.genome import CHROM_ORDER, chroms_from_text, normalize_chrom
from genvisnx.files import open_text, write_json
from genvisnx.mut_bundle import choose_column
from genvisnx.progress import progress


# ─────────────────────────────────────────────────────────────────
#  Settings
# ─────────────────────────────────────────────────────────────────
CALLERS = ("dragen", "manta")          # both write Manta's SV VCF
FORMAT_VERSION = 1                     # the page checks this
FIRST_SAMPLE = 9                       # the first sample's column in a VCF
DRAWN_TYPES = ("DEL", "DUP", "INV", "BND")

# What each one-record type joins (sv-vcf.js §4, JOIN_OF_TYPE)
JOIN_OF_TYPE = {"DEL": "3to5", "DUP": "5to3", "INV": "3to3"}

# A breakend ALT: t[p[  t]p]  ]p]t  [p[t   (sv-vcf.js §4, BND_ALT)
BND_ALT = re.compile(r"^([A-Za-z.]*)([\[\]])([^\[\]:]+):(\d+)([\[\]])([A-Za-z.]*)$")


# ═════════════════════════════════════════════════════════════════
#  1. Small readers (each mirrors the function of the same name in sv-vcf.js)
# ═════════════════════════════════════════════════════════════════
def parse_info(text: str) -> dict:
    """"END=100;SVTYPE=DEL;IMPRECISE" → {"END": "100", "SVTYPE": "DEL", "IMPRECISE": True}."""
    info = {}
    if not text or text == ".":
        return info
    for part in text.split(";"):
        key, eq, value = part.partition("=")
        info[key] = value if eq else True
    return info


def parse_pair(text: str | None) -> list[int] | None:
    """"23,11" → [23, 11];  "." or missing → None."""
    if text is None or text in (".", ""):
        return None
    try:
        ref, alt = (int(v) for v in text.split(",")[:2])
    except ValueError:
        return None
    return [ref, alt]


def parse_ci(text) -> list[int] | None:
    """"-230,230" → [-230, 230];  missing → None."""
    if not text or text is True:
        return None
    try:
        pair = [int(v) for v in text.split(",")]
    except ValueError:
        return None
    return pair if len(pair) == 2 else None


def parse_bnd_alt(alt: str) -> dict | None:
    """The partner and the join hidden in a breakend ALT, or None."""
    m = BND_ALT.match(alt)
    if not m:
        return None
    before, bracket, chrom, pos = m.group(1), m.group(2), m.group(3), m.group(4)
    if before:                                          # "t[p[" / "t]p]"
        join = "3to5" if bracket == "[" else "3to3"
    else:                                               # "]p]t" / "[p[t"
        join = "5to3" if bracket == "]" else "5to5"
    return {"chrom": chrom, "pos": int(pos), "join": join}


def main_chrom(name: str) -> str | None:
    """"1" or "chr1" → "chr1"; anything off chr1-22, X, Y → None."""
    chrom = normalize_chrom(name)
    return chrom if chrom in CHROM_ORDER else None


def number(text) -> int | float | None:
    """A VCF number, or None for "." and non-numbers (SVLEN, QUAL)."""
    try:
        value = float(str(text).split(",")[0])
    except ValueError:
        return None
    return int(value) if value.is_integer() else value


# ═════════════════════════════════════════════════════════════════
#  2. Does this sample have it?  (sv-vcf.js §5, for ONE column)
# ═════════════════════════════════════════════════════════════════
def read_carrier(format_text: str, column: str, sample: str) -> dict | None:
    """{sample, gt, pr, sr} if the sample has the event, else None."""
    # FORMAT names the fields, the column holds them: PR:SR  →  "12,0:9,0"
    fields = dict(zip(format_text.split(":"), column.split(":")))

    gt = fields.get("GT")
    pr = parse_pair(fields.get("PR"))
    sr = parse_pair(fields.get("SR"))

    has_gt = gt is not None and re.search(r"[0-9]", gt)
    if has_gt:
        carries = bool(re.search(r"[1-9]", gt))         # 0/1, 1/1 … (not 0/0)
    else:
        carries = (pr[1] if pr else 0) + (sr[1] if sr else 0) > 0
    return {"sample": sample, "gt": gt, "pr": pr, "sr": sr} if carries else None


# ═════════════════════════════════════════════════════════════════
#  3. One sample's VCF → its events  (sv-vcf.js §6, step for step)
# ═════════════════════════════════════════════════════════════════
def read_events(lines: Iterator[str], sample: str, column: int | None, skipped: dict) -> list[dict]:
    """The sample's events. Counts what's left out into `skipped`.

    A VCF line's columns, by number (cols[i]):
        0 CHROM   1 POS   2 ID   3 REF   4 ALT   5 QUAL   6 FILTER
        7 INFO    8 FORMAT    9… one column per sample (`column` picks ours)
    """
    events = []
    seen = set()                                        # IDs kept so far (mates)

    for line in lines:
        if line.startswith("#") or not line.strip():
            continue
        cols = line.rstrip("\n").split("\t")
        info = parse_info(cols[7])
        record_id, alt = cols[2], cols[4]
        sv_type = str(info.get("SVTYPE", alt.replace("<", "").replace(">", ""))).split(":")[0]

        # ── a. a translocation's second record: already counted ──
        mates = [m for m in str(info.get("MATEID", "")).split(",") if m]
        if any(m in seen for m in mates):
            continue
        if record_id != ".":
            seen.add(record_id)

        # ── b. filtered calls never count ────────────────────────
        filter_text = cols[6]
        if filter_text not in ("PASS", "."):
            skipped["filtered"] += 1
            continue

        # ── c. the two breakpoints ───────────────────────────────
        if sv_type == "INS":
            skipped["insertions"] += 1
            continue
        if sv_type not in DRAWN_TYPES:
            skipped["unknownType"] += 1
            continue
        chrom_a = main_chrom(cols[0])
        pos_a = int(cols[1])
        if sv_type == "BND":
            partner = parse_bnd_alt(alt)
            if partner is None:                         # a single breakend: no partner
                skipped["unknownType"] += 1
                continue
            chrom_b, pos_b, join = main_chrom(partner["chrom"]), partner["pos"], partner["join"]
        else:
            chrom_b, join = chrom_a, JOIN_OF_TYPE[sv_type]
            pos_b = number(info.get("END", "."))
        if not chrom_a or not chrom_b or pos_b is None:
            skipped["offGenome"] += 1                   # chrM, alt contigs, a missing END
            continue

        # ── d. does THIS sample have it? ─────────────────────────
        if column is None:                              # no sample columns: it's this sample's
            carrier = {"sample": sample, "gt": None, "pr": None, "sr": None}
        else:
            carrier = read_carrier(cols[8], cols[column], sample) if len(cols) > column else None
        if carrier is None:
            continue

        # ── e. the event, in the shape sv-vcf.js gives the page ──
        #      No CIEND: the end gets the start's uncertainty (CIPOS),
        #      except a BND, whose other end is in another record
        ci_end = info.get("CIEND") or (None if sv_type == "BND" else info.get("CIPOS"))
        qual = None if cols[5] == "." else number(cols[5])
        events.append({
            # IDs restart in every file (DRAGEN:BND:44882:… in many
            # samples), so the key says whose it is
            "key": f"{sample}/{record_id}",
            "id": record_id,
            "type": sv_type,
            "a": {"chrom": chrom_a, "pos": pos_a, "ci": parse_ci(info.get("CIPOS"))},
            "b": {"chrom": chrom_b, "pos": pos_b, "ci": parse_ci(ci_end)},
            "join": join,
            "svlen": number(info["SVLEN"]) if "SVLEN" in info else None,
            "qual": qual,
            "filter": filter_text,
            "imprecise": info.get("IMPRECISE") is True,
            "alt": alt,
            "carriers": [carrier],
        })
    return events


# ═════════════════════════════════════════════════════════════════
#  4. The same SV in several samples → one event
# ═════════════════════════════════════════════════════════════════
#
#  Same type, same two breakpoints to the base. A translocation can be
#  kept from either side (chr9→chr22 in one file, chr22→chr9 in
#  another), so its two ends are compared as an unordered pair.
#  The first sample's record describes the event; the others add
#  themselves as carriers.
# ─────────────────────────────────────────────────────────────────
def merge_same_events(events: list[dict]) -> list[dict]:
    merged = {}
    for event in events:
        ends = sorted([(CHROM_ORDER.index(event["a"]["chrom"]), event["a"]["pos"]),
                       (CHROM_ORDER.index(event["b"]["chrom"]), event["b"]["pos"])])
        key = (event["type"], *ends)
        if key in merged:
            merged[key]["carriers"].extend(event["carriers"])
        else:
            merged[key] = {**event, "carriers": list(event["carriers"])}
    return list(merged.values())


# ═════════════════════════════════════════════════════════════════
#  5. The manifest → the files
# ═════════════════════════════════════════════════════════════════
def read_files(manifest_path: str | Path) -> list[dict]:
    """[{sample, path, vcf_sample}], in the manifest's order. Raises on mistakes."""
    manifest_path = Path(manifest_path)
    read_manifest(manifest_path)                        # the checks every manifest gets
    raw = accept_short_id_names(read_table_as_text(manifest_path))
    if "file" not in raw.columns:
        raise ValueError(f"{manifest_path.name}: missing column 'file' (each sample's SV VCF)")

    files = []
    for row in raw.iter_rows(named=True):
        caller = (row["caller"] or "").strip().lower()
        if caller not in CALLERS:
            raise ValueError(f"{manifest_path.name}: caller {caller!r} for {row['sample_id']}; "
                             f"SV callers read here: {', '.join(CALLERS)}")
        if not (row["file"] or "").strip():
            continue                                    # no file: not counted
        files.append({
            "sample": row["sample_id"].strip(),
            "path": manifest_path.parent / row["file"].strip(),
            "vcf_sample": (row.get("vcf_sample") or "").strip() or None,
        })
    if not files:
        raise ValueError(f"{manifest_path.name}: no rows with a file")
    missing = [f"{f['sample']}: {f['path']}" for f in files if not f["path"].is_file()]
    if missing:
        raise ValueError(f"{len(missing)} VCF(s) not found:\n  " + "\n  ".join(missing))
    return files


def read_columns(lines: Iterator[str], path: Path) -> dict:
    """Read up to #CHROM: the sample columns (choose_column's header)."""
    for line in lines:
        if line.startswith("#CHROM"):
            return {"tumor": None, "columns": line.rstrip("\n").split("\t")[FIRST_SAMPLE:]}
        if not line.startswith("##"):
            break
    raise ValueError(f"{path}: no #CHROM line. Is this a VCF?")


# ═════════════════════════════════════════════════════════════════
#  6. Build
# ═════════════════════════════════════════════════════════════════
def build(manifest_path: str | Path, chroms: list[str] | None = None) -> dict:
    """Read every VCF → what the page reads. chroms: only these (default: all 24)."""
    chroms = chroms or chroms_from_text(None)
    files = read_files(manifest_path)
    skipped = {"filtered": 0, "insertions": 0, "offGenome": 0, "unknownType": 0}
    events = []
    for f in progress(files, "Reading SV VCFs"):
        with open_text(f["path"]) as handle:
            lines = iter(handle)
            header = read_columns(lines, f["path"])
            column = choose_column(header, f["sample"], f["vcf_sample"], f["path"])
            events += read_events(lines, f["sample"], column, skipped)

    # ── Both ends must be on the circle to draw the curve ────────
    on_circle = [e for e in events if e["a"]["chrom"] in chroms and e["b"]["chrom"] in chroms]
    skipped["offGenome"] += len(events) - len(on_circle)
    events = on_circle

    return {
        "format": FORMAT_VERSION,
        "chromosomes": chroms,
        "samples": [f["sample"] for f in files],
        "events": merge_same_events(events),
        "skipped": skipped,
        "nRecords": len(events),                        # before merging (for the summary)
    }


def main(argv: list[str] | None = None) -> None:
    """Entry point for `genvisnx-sv` (wired up in pyproject.toml)."""
    parser = argparse.ArgumentParser(description="Turn a cohort's SV VCFs into the SV page's data.")
    parser.add_argument("manifest", help="sv-manifest.csv: sample_id, caller (dragen or manta), file")
    parser.add_argument("-o", "--out", required=True, help="output file, e.g. ../web/data/study/sv.json")
    parser.add_argument("--chroms", help="only these chromosomes, e.g. chr7,chr12 (default: all 24)")
    args = parser.parse_args(argv)

    try:
        data = build(args.manifest, chroms_from_text(args.chroms))
    except ValueError as error:
        raise SystemExit(f"error: {error}") from None

    n_records = data.pop("nRecords")
    out = Path(args.out)
    write_json(out, data)

    # ── Say what happened, and what was left out ─────────────────
    carriers = {c["sample"] for e in data["events"] for c in e["carriers"]}
    s = data["skipped"]
    print(f"{len(data['samples'])} samples ({len(carriers)} with an SV), {n_records:,} calls "
          f"→ {len(data['events']):,} events → {out} ({out.stat().st_size / 1e6:.1f} MB)")
    print(f"left out: {s['filtered']:,} filtered, {s['insertions']:,} insertions, "
          f"{s['offGenome']:,} off the chromosomes shown, {s['unknownType']:,} of another type")


if __name__ == "__main__":
    main()

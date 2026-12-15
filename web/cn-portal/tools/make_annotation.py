"""
═══════════════════════════════════════════════════════════════════
 make_annotation.py · Genes + cytobands for the chromosome track
═══════════════════════════════════════════════════════════════════

 WHAT IT MAKES
   The chromosome sub-plot under the recurrence plot shows a banded
   ideogram when you look at a whole chromosome, and morphs into genes
   as you zoom in. It reads two kinds of small files:

     <out>/cytobands.json       every chromosome's bands (p36.33, q31.2, …)
     <out>/genes/<chrom>.json   the genes on one chromosome, with the
                                exons of ONE transcript per gene, and
                                where that transcript's protein is coded
                                (its CDS: used by the mutation page's
                                lollipop plot to draw UTRs thinner)

 FROM
   • a GTF or GFF3 gene annotation, e.g. GENCODE:
       gencode.v50.basic.annotation.gtf.gz      (GTF)
       gencode.v50.basic.annotation.gff3.gz     (GFF3; both work)
   • UCSC's cytoBand.txt.gz for the same assembly, or a CSV of it with
     a colour per band (see section 5)

 RUN (from the repo root; plain python3, nothing to install)

     python3 web/cn-portal/tools/make_annotation.py \\
         --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \\
         --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \\
         --out web/cn-portal/data/annotation/GRCh38

   The output folder is gitignored (it's derived from downloads).

 GTF vs GFF3: same columns, different last column
   Both are 9 tab-separated columns:
     seqname  source  feature  start  end  score  strand  frame  attributes
   Only the attributes are written differently:
     GTF    gene_id "ENSG0001"; gene_name "TP53"; gene_type "protein_coding";
     GFF3   ID=ENSG0001;gene_name=TP53;gene_type=protein_coding
   GFF3 links features with ID / Parent (exon → transcript → gene);
   GTF repeats gene_id and transcript_id on every line.

 COORDINATES
   GTF and GFF3 are ONE-based and CLOSED: "100 200" includes both ends.
   The portal is zero-based half-open [start, end), like the engine, so
   we subtract 1 from every start (same rule as cn_records.to_half_open).
   UCSC cytoBand is already zero-based half-open: no change.

 WHICH TRANSCRIPT?
   A gene can have dozens of transcripts. The track draws one: the one
   tagged "Ensembl_canonical" (GENCODE marks one per gene). Without
   tags, the longest transcript.
═══════════════════════════════════════════════════════════════════
"""

import argparse
import csv
import gzip
import re
import json
from collections import defaultdict
from pathlib import Path
from urllib.parse import unquote

# ─────────────────────────────────────────────────────────────────
#  Settings
# ─────────────────────────────────────────────────────────────────
# Only the main chromosomes (no alt contigs, patches or chrM)
CHROMS = [f"chr{i}" for i in range(1, 23)] + ["chrX", "chrY"]

# Gene types kept by default. Pseudogenes and small RNAs are left out:
# there are tens of thousands and they'd bury the genes people look for.
DEFAULT_TYPES = ["protein_coding", "lncRNA"]


# ═════════════════════════════════════════════════════════════════
#  1. Reading lines (gzipped or not)
# ═════════════════════════════════════════════════════════════════
def open_text(path):
    path = Path(path)
    if path.suffix == ".gz":
        return gzip.open(path, "rt")
    return open(path, "rt")


def normalize_chrom(name):
    """'1' → 'chr1', 'chr7' stays. A simpler cousin of genome.normalize_chrom.

    This script runs with plain python3 (nothing to install), so it can't
    import the engine; hence its own copy. Names it doesn't know, like
    'MT' → 'chrMT', pass through and are dropped by CHROMS above.
    """
    return name if name.startswith("chr") else f"chr{name}"


# ═════════════════════════════════════════════════════════════════
#  2. The attributes column: GTF and GFF3 → one dict
# ═════════════════════════════════════════════════════════════════
def parse_gtf_attributes(text):
    """gene_id "A"; tag "basic"; tag "Ensembl_canonical";
         → {"gene_id": "A", "tag": ["basic", "Ensembl_canonical"]}
    A key can repeat (tag), so every value is kept in a list; use first()."""
    out = defaultdict(list)
    for part in text.strip().split(";"):
        part = part.strip()
        if not part:
            continue
        key, _, value = part.partition(" ")
        out[key].append(value.strip().strip('"'))
    return out


def parse_gff3_attributes(text):
    """ID=A;Parent=B;tag=basic,Ensembl_canonical
         → {"ID": ["A"], "Parent": ["B"], "tag": ["basic", "Ensembl_canonical"]}
    GFF3 escapes special characters (%3B = ';'), so values are unquoted."""
    out = defaultdict(list)
    for part in text.strip().split(";"):
        if "=" not in part:
            continue
        key, value = part.split("=", 1)
        out[key.strip()].extend(unquote(v) for v in value.split(","))
    return out


def first(attrs, *keys, default=None):
    """The first value of the first key that's present."""
    for key in keys:
        if attrs.get(key):
            return attrs[key][0]
    return default


def detect_format(path):
    """'gff3' if the file says so (or the first attributes use key=value), else 'gtf'."""
    with open_text(path) as handle:
        for line in handle:
            if line.startswith("##gff-version 3"):
                return "gff3"
            if line.startswith("#") or not line.strip():
                continue
            attributes = line.rstrip("\n").split("\t")[8]
            return "gff3" if "=" in attributes.split(";")[0] else "gtf"
    return "gtf"


# ═════════════════════════════════════════════════════════════════
#  3. Read genes, transcripts and exons
# ═════════════════════════════════════════════════════════════════
def read_annotation(path, keep_types):
    """Returns (genes, transcripts, exons):

      genes        gene_id → {chrom, start, end, strand, name, type}
      transcripts  transcript_id → {gene_id, canonical: bool}
      exons        transcript_id → [(start, end), ...]
      cds          transcript_id → [(start, end), ...]   the coding pieces

    CDS: GENCODE's CDS lines leave out the STOP codon (it codes no amino
    acid), and lists it separately as stop_codon. We count both, so the
    coding region ends after the stop, as genome browsers draw it.

    All coordinates already zero-based half-open.
    """
    fmt = detect_format(path)
    parse = parse_gff3_attributes if fmt == "gff3" else parse_gtf_attributes

    genes, transcripts, exons, cds = {}, {}, defaultdict(list), defaultdict(list)

    with open_text(path) as handle:
        for line in handle:
            if line.startswith("#") or not line.strip():
                continue
            cols = line.rstrip("\n").split("\t")
            if len(cols) < 9:
                continue
            seqname, _, feature, start, end, _, strand, _, attr_text = cols
            chrom = normalize_chrom(seqname)
            if chrom not in CHROMS:
                continue
            attrs = parse(attr_text)

            # one-based closed → zero-based half-open: start − 1, end unchanged
            start0, end0 = int(start) - 1, int(end)

            if feature == "gene":
                gene_id = first(attrs, "gene_id", "ID")
                gene_type = first(attrs, "gene_type", "gene_biotype", "biotype", default="")
                if keep_types and gene_type not in keep_types:
                    continue
                genes[gene_id] = {
                    "chrom": chrom, "start": start0, "end": end0, "strand": strand,
                    "name": first(attrs, "gene_name", "Name", default=gene_id),
                    "type": gene_type,
                }

            elif feature in ("transcript", "mRNA", "lnc_RNA", "ncRNA"):
                transcript_id = first(attrs, "transcript_id", "ID")
                transcripts[transcript_id] = {
                    # GTF: gene_id on the line; GFF3: Parent points at the gene's ID
                    "gene_id": first(attrs, "gene_id", "Parent"),
                    "canonical": "Ensembl_canonical" in attrs.get("tag", []),
                }

            elif feature == "exon":
                # GTF: transcript_id on the line; GFF3: Parent = the transcript's ID
                for transcript_id in (attrs.get("transcript_id") or attrs.get("Parent") or []):
                    exons[transcript_id].append((start0, end0))

            elif feature in ("CDS", "start_codon", "stop_codon"):
                # the coding pieces; linked to their transcript like exons
                for transcript_id in (attrs.get("transcript_id") or attrs.get("Parent") or []):
                    cds[transcript_id].append((start0, end0))

    return fmt, genes, transcripts, exons, cds


# ═════════════════════════════════════════════════════════════════
#  4. One transcript per gene → columnar JSON per chromosome
# ═════════════════════════════════════════════════════════════════
def choose_transcripts(genes, transcripts, exons):
    """gene_id → the ID of its chosen transcript.

    Canonical if tagged; otherwise the one whose exons cover the most bp."""
    by_gene = defaultdict(list)
    for transcript_id, t in transcripts.items():
        if t["gene_id"] in genes and exons.get(transcript_id):
            by_gene[t["gene_id"]].append(transcript_id)

    chosen = {}
    for gene_id, ids in by_gene.items():
        canonical = [t for t in ids if transcripts[t]["canonical"]]
        if canonical:
            best = canonical[0]
        else:
            best = max(ids, key=lambda t: sum(e - s for s, e in exons[t]))
        chosen[gene_id] = best
    return chosen


def cds_span(pieces):
    """[(start, end), ...] → [first coding base, end of the last), or None.

    The span is enough to draw a gene: an exon base is coding if it's
    inside the span, UTR if it's outside (exons cover the rest)."""
    if not pieces:
        return None
    return [min(s for s, _ in pieces), max(e for _, e in pieces)]


def genes_by_chrom(genes, chosen, exons, cds):
    """chrom → { id, name, type, strand, start, end, transcript, exons, cds }
    columns, sorted by start.

    exons[i] is FLAT: [start0, end0, start1, end1, ...] (half as many brackets
    in the file, and easy to walk two at a time in JavaScript).
    cds[i] is [start, end) of the coding region, or null for a gene that
    codes no protein (an lncRNA, say)."""
    rows = defaultdict(list)
    for gene_id, g in genes.items():
        rows[g["chrom"]].append((g["start"], g["end"], gene_id, g))

    out = {}
    for chrom in CHROMS:
        cols = {"id": [], "name": [], "type": [], "strand": [], "start": [], "end": [],
                "transcript": [], "exons": [], "cds": []}
        for start, end, gene_id, g in sorted(rows.get(chrom, []), key=lambda r: (r[0], r[1], r[2])):
            cols["id"].append(gene_id)
            cols["name"].append(g["name"])
            cols["type"].append(g["type"])
            cols["strand"].append(g["strand"])
            cols["start"].append(start)
            cols["end"].append(end)
            transcript_id = chosen.get(gene_id)
            cols["transcript"].append(transcript_id)
            # a gene with no exons listed is drawn as one block
            gene_exons = sorted(exons[transcript_id]) if transcript_id else [(start, end)]
            cols["exons"].append([p for exon in gene_exons for p in exon])
            cols["cds"].append(cds_span(cds.get(transcript_id)) if transcript_id else None)
        out[chrom] = cols
    return out


# ═════════════════════════════════════════════════════════════════
#  5. Cytobands
# ═════════════════════════════════════════════════════════════════
#
#  Two layouts are read:
#
#    UCSC's cytoBand.txt: tab-separated, no header, 5 columns
#        chr1  0  2300000  p36.33  gneg
#
#    A table with a header, tab- or comma-separated, perhaps with a
#    colour per band. E.g. UCSC's file read into R and written back out
#    with write.csv (R names the columns V1, V2, …, in any order):
#        V5,V1,V2,V3,V4,V6
#        acen,chr1,121700000,123400000,p11.1,#660033
#
#  Columns are found by their NAME when there is a header (the aliases
#  below), by POSITION when there isn't. Either way, the colour column
#  is optional; when every band has one, the ideograms paint with it
#  instead of their own grey scale.
#
#  Coordinates are UCSC's: zero-based half-open already, so unchanged.
# ─────────────────────────────────────────────────────────────────
BAND_COLUMNS = {
    #  our name   header names that mean it (lower case)
    "chrom":  {"v1", "chrom", "#chrom", "chr", "chromosome"},
    "start":  {"v2", "chromstart", "start"},
    "end":    {"v3", "chromend", "end"},
    "name":   {"v4", "name", "band"},
    "stain":  {"v5", "giestain", "stain"},
    "color":  {"v6", "color", "colour", "col"},
}
HEX_COLOUR = re.compile(r"^#[0-9a-fA-F]{6}$")


def band_columns(first_row):
    """Which column holds what: (column numbers, does the file have a header?)."""
    names = [cell.strip().lower() for cell in first_row]
    found = {}
    for ours, aliases in BAND_COLUMNS.items():
        for k, name in enumerate(names):
            if name in aliases:
                found[ours] = k
    if {"chrom", "start", "end", "name", "stain"} <= found.keys():
        return found, True

    # No header we recognise: UCSC's order, with a 6th column as the colour
    position = {"chrom": 0, "start": 1, "end": 2, "name": 3, "stain": 4}
    if len(first_row) >= 6:
        position["color"] = 5
    return position, False


def read_cytobands(path):
    """chrom → { start, end, name, stain[, color] } columns.

    stain is the Giemsa staining: gneg (light), gpos25 … gpos100 (darker),
    acen (centromere), gvar (variable), stalk (acrocentric stalks).
    color ("#660033") is the file's own colour for the band, kept only if
    EVERY band kept has a valid one (so the page never mixes two schemes)."""
    with open_text(path) as handle:
        sample = handle.readline()
        delimiter = "\t" if "\t" in sample else ","
        handle.seek(0)
        rows = csv.reader(handle, delimiter=delimiter)     # handles "" quoting
        first = next(rows, [])
        columns, has_header = band_columns(first)
        if not has_header:
            rows = [first, *rows]                          # the first row is data

        out = {}
        for cols in rows:
            if len(cols) <= max(columns.values()):
                continue                                   # short or blank line
            chrom = normalize_chrom(cols[columns["chrom"]].strip())
            if chrom not in CHROMS:
                continue
            bands = out.setdefault(chrom, {"start": [], "end": [], "name": [], "stain": [], "color": []})
            bands["start"].append(int(cols[columns["start"]]))     # already zero-based half-open
            bands["end"].append(int(cols[columns["end"]]))
            bands["name"].append(cols[columns["name"]].strip())
            bands["stain"].append(cols[columns["stain"]].strip())
            colour = cols[columns["color"]].strip() if "color" in columns else ""
            bands["color"].append(colour.upper() if HEX_COLOUR.match(colour) else None)

    # ── The colour: all or nothing ─────────────────────────────────
    every = all(c is not None for bands in out.values() for c in bands["color"])
    for bands in out.values():
        if not every:
            del bands["color"]

    for bands in out.values():                       # make sure they're in order
        order = sorted(range(len(bands["start"])), key=lambda i: bands["start"][i])
        for key in bands:
            bands[key] = [bands[key][i] for i in order]
    return out


# ═════════════════════════════════════════════════════════════════
#  6. Main
# ═════════════════════════════════════════════════════════════════
def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Make the gene + cytoband files for the chromosome track.")
    parser.add_argument("--gtf", required=True, help="GTF or GFF3 (optionally .gz)")
    parser.add_argument("--cytobands", help="UCSC cytoBand.txt(.gz) for the same assembly, or a CSV of it with a colour column")
    parser.add_argument("--out", required=True, help="output folder, e.g. web/cn-portal/data/annotation/GRCh38")
    parser.add_argument("--types", default=",".join(DEFAULT_TYPES),
                        help="gene types to keep, comma-separated, or 'all' (default: protein_coding,lncRNA)")
    parser.add_argument("--chroms", default=",".join(CHROMS),
                        help="only these chromosomes, comma-separated, e.g. chr7,chr12 (default: all 24)")
    args = parser.parse_args(argv)

    # ── Which chromosomes? A typo would quietly write nothing, so check ─
    wanted = [c.strip() for c in args.chroms.split(",") if c.strip()]
    unknown = [c for c in wanted if c not in CHROMS]
    if unknown or not wanted:
        raise SystemExit(f"error: --chroms: unknown {unknown}. Use names like chr7,chr12,chrX")

    out = Path(args.out)
    keep = None if args.types == "all" else set(args.types.split(","))

    fmt, genes, transcripts, exons, cds = read_annotation(args.gtf, keep)
    chosen = choose_transcripts(genes, transcripts, exons)
    tables = genes_by_chrom(genes, chosen, exons, cds)
    tables = {chrom: cols for chrom, cols in tables.items() if chrom in wanted}
    for chrom, cols in tables.items():
        write_json(out / "genes" / f"{chrom}.json", cols)
    n_genes = sum(len(cols["id"]) for cols in tables.values())
    print(f"{fmt.upper()}: {n_genes:,} genes ({', '.join(sorted(keep)) if keep else 'all types'}) "
          f"→ {out / 'genes'}")

    if args.cytobands:
        bands = {chrom: b for chrom, b in read_cytobands(args.cytobands).items() if chrom in wanted}
        write_json(out / "cytobands.json", bands)
        coloured = all("color" in b for b in bands.values()) and bands
        print(f"cytobands: {sum(len(b['start']) for b in bands.values())} bands"
              f"{', with the file' + chr(39) + 's colours' if coloured else ''} → {out / 'cytobands.json'}")

    # Where it all came from, so the page can say so
    write_json(out / "info.json", {
        "genes_from": Path(args.gtf).name,
        "cytobands_from": Path(args.cytobands).name if args.cytobands else None,
        "types": sorted(keep) if keep else "all",
    })


if __name__ == "__main__":
    main()

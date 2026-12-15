"""
═══════════════════════════════════════════════════════════════════
 fetch_variants.py · Real variants, annotated by Ensembl → variants.tsv
═══════════════════════════════════════════════════════════════════

 YOU DON'T NEED TO RUN THIS. Its output, variants.tsv, is committed.
 It's here to show where every variant in the demo comes from.

 WHY
   The demo's PATIENTS are invented, but its variants should be ones that
   could exist: BRAF V600E at the right base, with the right protein change.
   So we ask Ensembl's public VEP service once, and keep its answers.

 TWO KINDS
   hotspot    the well-known driver changes, listed by hand below. Ensembl
              must give back the protein change we expect, or this stops.
   random     changes at random coding positions of a list of genes: the
              passengers, and the scattered hits in tumour suppressors.

 RUN IT (needs the internet; the standard library is enough)

   python3 demo/fetch_variants.py

 WHAT IT SENDS: positions in the public reference genome. Nothing else.
═══════════════════════════════════════════════════════════════════
"""

import csv
import json
import random
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
GENES = HERE.parent / "web" / "data" / "demo" / "annotation" / "GRCh38" / "genes"
ENSEMBL = "https://rest.ensembl.org"
SEED = 1

# ─────────────────────────────────────────────────────────────────
#  1. The hotspots   (GRCh38, as a VCF writes them)
# ─────────────────────────────────────────────────────────────────
#
#  gene, expected change, chromosome, position, REF, ALT
#  "" = no protein change to check (promoter and splice sites)
# ─────────────────────────────────────────────────────────────────
HOTSPOTS = [
    # ── RAS / RAF ────────────────────────────────────────────────
    ("KRAS", "Gly12Asp", "chr12", 25245350, "C", "T"),
    ("KRAS", "Gly12Val", "chr12", 25245350, "C", "A"),
    ("KRAS", "Gly12Ala", "chr12", 25245350, "C", "G"),
    ("KRAS", "Gly12Cys", "chr12", 25245351, "C", "A"),
    ("KRAS", "Gly13Asp", "chr12", 25245347, "C", "T"),
    ("KRAS", "Gln61His", "chr12", 25227341, "T", "G"),
    ("BRAF", "Val600Glu", "chr7", 140753336, "A", "T"),
    ("BRAF", "Val600Lys", "chr7", 140753336, "AC", "TT"),
    ("BRAF", "Lys601Glu", "chr7", 140753334, "T", "C"),
    ("RAC1", "Pro29Ser", "chr7", 6387261, "C", "T"),
    # ── Receptor tyrosine kinases ────────────────────────────────
    ("EGFR", "Leu858Arg", "chr7", 55191822, "T", "G"),
    ("EGFR", "Glu746_Ala750del", "chr7", 55174771, "AGGAATTAAGAGAAGC", "A"),
    ("EGFR", "Thr790Met", "chr7", 55181378, "C", "T"),
    ("EGFR", "Cys797Ser", "chr7", 55181399, "G", "C"),
    ("ERBB2", "Ser310Phe", "chr17", 39711955, "C", "T"),
    ("MET", "", "chr7", 116771990, "G", "A"),            # exon 14 splice donor
    # ── Tumour suppressors ───────────────────────────────────────
    ("TP53", "Arg175His", "chr17", 7675088, "C", "T"),
    ("TP53", "Gly245Ser", "chr17", 7674230, "C", "T"),
    ("TP53", "Arg248Gln", "chr17", 7674220, "C", "T"),
    ("TP53", "Arg248Trp", "chr17", 7674221, "G", "A"),
    ("TP53", "Arg273His", "chr17", 7673802, "C", "T"),
    ("TP53", "Arg273Cys", "chr17", 7673803, "G", "A"),
    ("TP53", "Arg282Trp", "chr17", 7673776, "G", "A"),
    ("TP53", "Arg213Ter", "chr17", 7674894, "G", "A"),
    ("TP53", "Arg158Leu", "chr17", 7675139, "C", "A"),
    ("TP53", "Val157Phe", "chr17", 7675143, "C", "A"),
    ("TP53", "Tyr220Cys", "chr17", 7674872, "T", "C"),
    ("APC", "Arg1450Ter", "chr5", 112839942, "C", "T"),
    ("APC", "Arg876Ter", "chr5", 112838220, "C", "T"),
    ("APC", "Arg1114Ter", "chr5", 112838934, "C", "T"),
    ("SMAD4", "Arg361His", "chr18", 51065549, "G", "A"),
    ("SMAD4", "Arg361Cys", "chr18", 51065548, "C", "T"),
    ("CDKN2A", "Arg80Ter", "chr9", 21971121, "G", "A"),
    ("CDKN2A", "Arg58Ter", "chr9", 21971187, "G", "A"),
    # ── Cell cycle, promoter ─────────────────────────────────────
    ("CDK4", "Arg24Cys", "chr12", 57751648, "G", "A"),
    ("TERT", "", "chr5", 1295113, "G", "A"),             # promoter, "C228T"
    ("TERT", "", "chr5", 1295135, "G", "A"),             # promoter, "C250T"
]

# ─────────────────────────────────────────────────────────────────
#  2. The genes that get random changes
# ─────────────────────────────────────────────────────────────────
# Tumour suppressors: hits are scattered, and mostly break the protein
SUPPRESSORS = ["APC", "TP53", "NF1", "SMAD4", "CDKN2A", "RNF43", "ACVR2A", "MSH6", "ARID2", "PIK3R1", "TSC1", "KMT2C"]

# Passengers: long genes collect mutations just by being long
PASSENGERS = [
    "TTN", "LRP1B", "ERBB4", "XIRP2", "DNAH5", "CDH10", "CDH12", "FAT2", "PCLO", "RELN", "CNTNAP2",
    "GRM3", "GRM8", "TRRAP", "PTPRD", "PAPPA", "TRPM3", "KMT2D", "ERBB3", "ANO4", "CACNA1C",
    "DNAH9", "MYH1", "MYH8", "BPTF", "DCC", "DSG3", "ZNF521", "EGFR", "MET", "ERBB2",
]


# ─────────────────────────────────────────────────────────────────
#  3. Asking Ensembl
# ─────────────────────────────────────────────────────────────────
def ask(path: str, body: dict) -> list:
    """POST a question, get its JSON answer. Waits and retries when it's busy."""
    request = urllib.request.Request(
        ENSEMBL + path, data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(request, timeout=180) as answer:
                return json.load(answer)
        except OSError:
            if attempt == 4:
                raise
            time.sleep(5 * (attempt + 1))


def chunks(items: list, size: int):
    for i in range(0, len(items), size):
        yield items[i:i + size]


def reference_bases(places: list[tuple[str, int]]) -> dict:
    """{(chrom, pos): the two bases at pos-1 and pos}, e.g. "AC"."""
    found = {}
    for part in chunks(places, 50):
        names = {f"{c[3:]}:{p - 1}..{p}:1": (c, p) for c, p in part}
        for answer in ask("/sequence/region/human", {"regions": list(names)}):
            found[names[answer["query"]]] = answer["seq"].upper()
    return found


def annotate(variants: list[tuple]) -> dict:
    """{(chrom, pos, ref, alt): VEP's notes on that gene's main transcript}."""
    found = {}
    for part in chunks(variants, 150):
        lines = [f"{c[3:]} {p} {i} {ref} {alt} . . ." for i, (_, c, p, ref, alt) in enumerate(part)]
        answers = ask("/vep/homo_sapiens/region", {"variants": lines, "canonical": 1, "hgvs": 1, "protein": 1})
        for answer in answers:
            gene, chrom, pos, ref, alt = part[int(answer["input"].split()[2])]
            for t in answer.get("transcript_consequences", []):
                if t.get("gene_symbol") == gene and t.get("canonical") == 1 and t["biotype"] == "protein_coding":
                    found[(chrom, pos, ref, alt)] = t
        print(f"  {len(found)} annotated", flush=True)
    return found


# ─────────────────────────────────────────────────────────────────
#  4. Random coding positions of one gene
# ─────────────────────────────────────────────────────────────────
def load_genes() -> dict:
    """{"TP53": (chrom, [coding positions])} from the demo's gene files."""
    wanted = set(SUPPRESSORS + PASSENGERS)
    genes = {}
    for path in sorted(GENES.glob("chr*.json")):
        table = json.loads(path.read_text())
        for name, exons, cds in zip(table["name"], table["exons"], table["cds"]):
            if name in wanted and cds:
                #   exons = [start, end, start, end, …], zero-based, half-open
                pairs = zip(exons[::2], exons[1::2])
                inside = [(max(a, cds[0]), min(b, cds[1])) for a, b in pairs]
                genes[name] = (path.stem, [p for a, b in inside for p in range(a + 1, b + 1)])
    missing = wanted - set(genes)
    assert not missing, f"not on the demo's chromosomes: {missing}"
    return genes


# ─────────────────────────────────────────────────────────────────
#  5. Main
# ─────────────────────────────────────────────────────────────────
def main() -> None:
    rng = random.Random(SEED)
    genes = load_genes()

    # ── The hotspots first: every one must be what we say it is ──
    notes = annotate([(gene, *where) for gene, _, *where in HOTSPOTS])
    rows, wrong = [], []
    for gene, expected, *where in HOTSPOTS:
        t = notes.get(tuple(where), {})
        got = t.get("hgvsp", "")
        if not t or (expected and not got.endswith(f"p.{expected}")):
            wrong.append(f"{gene} {expected}: VEP says {got or t}")
        rows.append(("hotspot", gene, *where, t))
        print(f"  {gene:7} {expected:20} {'&'.join(t.get('consequence_terms', []))}")
    if wrong:
        raise SystemExit("error: not the change we expect:\n  " + "\n  ".join(wrong))

    # ── a. Pick positions: many for the suppressors, as few of
    #       them break the protein ─────────────────────────────────
    places = []
    for gene in sorted(genes):
        chrom, coding = genes[gene]
        n = min(130 if gene in SUPPRESSORS else 16, len(coding))
        places += [(gene, chrom, pos) for pos in rng.sample(coding, n)]
    print(f"{len(places)} random positions")
    bases = reference_bases([(c, p) for _, c, p in places])

    # ── b. Turn each into a change: a C or G mostly changes (as in
    #       real tumours); some suppressor positions lose a base ───
    candidates = []
    for i, (gene, chrom, pos) in enumerate(places):
        before, here = bases[(chrom, pos)]
        if gene in SUPPRESSORS and i % 7 == 0 and before != here:
            candidates.append((gene, chrom, pos - 1, before + here, before))       # 1-base deletion
        else:
            usual = {"C": "T", "G": "A", "A": "G", "T": "C"}[here]
            other = {"C": "A", "G": "T", "A": "T", "T": "A"}[here]
            candidates.append((gene, chrom, pos, here, usual if rng.random() < 0.65 else other))

    # ── c. Ask VEP about all of them ─────────────────────────────
    notes = annotate(candidates)

    # ── d. Keep the random ones worth keeping ────────────────────
    breaks = {"stop_gained", "frameshift_variant", "splice_donor_variant", "splice_acceptor_variant"}
    taken = {row[2:6] for row in rows}
    for gene, *where in candidates:
        t = notes.get(tuple(where))
        if t is None or tuple(where) in taken:
            continue
        broken = breaks & set(t["consequence_terms"])
        if gene in PASSENGERS or broken or rng.random() < 0.06:
            taken.add(tuple(where))
            rows.append(("random", gene, *where, t))

    # ── e. Write ─────────────────────────────────────────────────
    with open(HERE / "variants.tsv", "w", newline="") as f:
        out = csv.writer(f, delimiter="\t", lineterminator="\n")
        out.writerow(["kind", "gene", "chrom", "pos", "ref", "alt", "consequence", "impact",
                      "gene_id", "transcript", "hgvsp", "protein_position"])
        for kind, gene, chrom, pos, ref, alt, t in rows:
            out.writerow([kind, gene, chrom, pos, ref, alt, "&".join(t["consequence_terms"]), t["impact"],
                          t["gene_id"], t["transcript_id"], t.get("hgvsp", "").replace("%3D", "="),
                          t.get("protein_start", "")])
    print(f"{len(rows)} variants → {HERE / 'variants.tsv'}")


if __name__ == "__main__":
    main()

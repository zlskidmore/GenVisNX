"""
═══════════════════════════════════════════════════════════════════
 make_demo.py · A synthetic VEP-annotated VCF for the mutation page
═══════════════════════════════════════════════════════════════════

 WHAT IT MAKES
   web/data/demo/mutations.vep.vcf     the VCF (NOT committed: .gitignore
                                       keeps every *.vcf out of git)
   web/data/demo/mut-manifest.tsv      who was sequenced: the 160 samples in
                                       the VCF ("profiled") plus a few whose
                                       sequencing "failed". The engine joins it
                                       into cohort.json, which puts Mutations
                                       in the sidebar (see web/data/demo/README.md)

   One multi-sample VCF, annotated the way Ensembl VEP writes it
   (an INFO/CSQ field, one "|"-separated entry per transcript).
   The samples are a subset of the demo cohort (web/data/demo/cohort.csv),
   so the cohort filter on the home page also narrows this page.

   NOTHING here is real data. Gene names are real so the plot reads
   naturally, but every position, protein change and genotype is
   made up. The planted pattern (see PLANTED) gives the oncoprint a
   story to find.

 RUN IT (from the repository root; plain python3, no packages)
       python3 web/mutation/demo/make_demo.py

 THE TRICKY CASES IT INCLUDES ON PURPOSE (so the parser is exercised)
   • multiallelic sites    one record, two ALT alleles (KRAS G12D / G12V)
   • indels                VEP trims the shared first base, so the CSQ
                           Allele is "-" for a deletion, "T" for an insertion
   • several transcripts   a canonical one and a non-canonical one whose
                           consequence differs; only the canonical counts
   • filtered calls        FILTER = LowQual; never counted
   • non-coding calls      synonymous / intron; read, but not plotted
═══════════════════════════════════════════════════════════════════
"""

import csv
import random
import zlib
from pathlib import Path


# ─────────────────────────────────────────────────────────────────
#  Settings
# ─────────────────────────────────────────────────────────────────
ROOT = Path(__file__).resolve().parents[2]            # …/web
COHORT_CSV = ROOT / "data" / "demo" / "cohort.csv"
OUT_VCF = ROOT / "data" / "demo" / "mutations.vep.vcf"
OUT_MANIFEST = ROOT / "data" / "demo" / "mut-manifest.tsv"

SEED = 7                 # same file every run
N_SAMPLES = 160          # how many cohort samples were "sequenced"
N_FAILED = 6             # …and how many more were sent but failed QC
CALLER = "vep"           # the manifest's caller id ("VEP VCF" on the home page)

# The CSQ fields, in the order VEP was told to write them (--fields).
# The page reads this list from the header, so the order could change.
CSQ_FIELDS = [
    "Allele", "Consequence", "IMPACT", "SYMBOL", "Gene", "Feature",
    "BIOTYPE", "CANONICAL", "HGVSp", "Protein_position",
]


# ─────────────────────────────────────────────────────────────────
#  PLANTED: which genes are mutated, and how often
# ─────────────────────────────────────────────────────────────────
#
#   gene    chrom   a made-up position   fraction of samples   favoured class
#
#   The story the plot should show:
#     • TP53 is the most recurrent gene, mostly missense + truncating
#     • KRAS and BRAF are MUTUALLY EXCLUSIVE (a sample never has both),
#       so after the hierarchical sort their blocks sit side by side
#     • Subtype A samples carry most of the TP53 mutations
#     • four "hypermutated" samples have many more mutations than the rest
DRIVERS = [
    ("TP53",   "chr17",  7675000, 0.42, "mixed"),
    ("KRAS",   "chr12", 25245300, 0.28, "hotspot"),
    ("PIK3CA", "chr3", 179218300, 0.20, "missense"),
    ("APC",    "chr5", 112838000, 0.17, "truncating"),
    ("BRAF",   "chr7", 140753300, 0.11, "missense"),
    ("ARID1A", "chr1",  26696000, 0.12, "truncating"),
    ("PTEN",   "chr10", 87925500, 0.09, "mixed"),
    ("SMAD4",  "chr18", 51048000, 0.08, "mixed"),
    ("FBXW7",  "chr4", 152328000, 0.07, "missense"),
    ("CTNNB1", "chr3",  41224600, 0.06, "missense"),
    ("NOTCH1", "chr9", 136496000, 0.05, "mixed"),
    ("ATM",    "chr11",108227000, 0.05, "truncating"),
    ("KMT2D",  "chr12", 49033000, 0.06, "truncating"),
    ("EGFR",   "chr7",  55181000, 0.04, "missense"),
    ("NRAS",   "chr1", 114713900, 0.04, "missense"),
    ("CDKN2A", "chr9",  21971100, 0.04, "truncating"),
    ("RB1",    "chr13", 48360000, 0.03, "truncating"),
    ("ERBB2",  "chr17", 39724000, 0.03, "missense"),
    ("IDH1",   "chr2", 208248400, 0.03, "missense"),
    ("SF3B1",  "chr2", 197402600, 0.03, "missense"),
]

# Background ("passenger") genes: hit now and then at random
PASSENGERS = [
    ("TTN", "chr2", 178527000), ("MUC16", "chr19", 8960000), ("SYNE1", "chr6", 152120000),
    ("RYR2", "chr1", 237420000), ("LRP1B", "chr2", 140990000), ("CSMD3", "chr8", 112230000),
    ("USH2A", "chr1", 215850000), ("OBSCN", "chr1", 228400000), ("FLG", "chr1", 152300000),
    ("DNAH5", "chr5", 13690000), ("PCLO", "chr7", 82750000), ("ZFHX4", "chr8", 76690000),
    ("FAT4", "chr4", 125320000), ("XIRP2", "chr2", 167240000), ("HMCN1", "chr1", 185730000),
    ("APOB", "chr2", 21000000), ("SPTA1", "chr1", 158600000), ("COL11A1", "chr1", 102880000),
    ("DNAH11", "chr7", 21580000), ("AHNAK2", "chr14", 104940000),
]


# ─────────────────────────────────────────────────────────────────
#  1. Which samples
# ─────────────────────────────────────────────────────────────────
def read_cohort():
    """Rows of cohort.csv as dicts (skipping the '#' comment line)."""
    with open(COHORT_CSV) as handle:
        lines = [line for line in handle if not line.startswith("#")]
    return list(csv.DictReader(lines))


# ─────────────────────────────────────────────────────────────────
#  2. One mutation → one VCF record (REF, ALT, CSQ entries)
# ─────────────────────────────────────────────────────────────────
#
#   Each "kind" below returns REF, ALT and the CSQ Allele exactly as
#   VEP would write it. The CSQ Allele is the part that trips people up:
#
#       kind        REF   ALT    CSQ Allele   why
#       SNV         C     T      T            nothing shared, nothing trimmed
#       deletion    CAG   C      -            VEP drops the shared first base
#       insertion   C     CT     T            …and here too
# ─────────────────────────────────────────────────────────────────
BASES = "ACGT"

CLASS_TO_SO = {
    "missense":   "missense_variant",
    "nonsense":   "stop_gained",
    "frameshift": "frameshift_variant",
    "splice":     "splice_acceptor_variant",
    "inframe":    "inframe_deletion",
    "startlost":  "start_lost",
    "silent":     "synonymous_variant",
    "intron":     "intron_variant",
}


def pick_class(rng, style):
    """A mutation class for one hit, given the gene's favoured style."""
    if style == "truncating":
        return rng.choices(["nonsense", "frameshift", "splice", "missense"], [4, 4, 1, 1])[0]
    if style == "missense" or style == "hotspot":
        return rng.choices(["missense", "inframe", "nonsense"], [12, 1, 1])[0]
    # mixed
    return rng.choices(["missense", "nonsense", "frameshift", "splice", "inframe", "startlost"],
                       [8, 3, 3, 2, 1, 1])[0]


def alleles_for(rng, cls):
    """REF, ALT and the VEP-style CSQ Allele for a class."""
    if cls == "frameshift":
        if rng.random() < 0.5:                         # 2-base deletion
            first = rng.choice(BASES)
            ref = first + rng.choice(BASES) + rng.choice(BASES)
            return ref, first, "-"
        first = rng.choice(BASES)                      # 1-base insertion
        ins = rng.choice(BASES)
        return first, first + ins, ins
    if cls == "inframe":                               # 3-base deletion
        first = rng.choice(BASES)
        gone = "".join(rng.choice(BASES) for _ in range(3))
        return first + gone, first, "-"
    ref = rng.choice(BASES)                            # every other class: an SNV
    alt = rng.choice([b for b in BASES if b != ref])
    return ref, alt, alt


AA = "ACDEFGHIKLMNPQRSTVWY"


def protein_change(rng, cls, pos):
    """A made-up HGVSp for the class (one-letter amino acids, kept short)."""
    a = rng.choice(AA)
    if cls == "missense":
        return f"p.{a}{pos}{rng.choice([x for x in AA if x != a])}"
    if cls == "nonsense":
        return f"p.{a}{pos}*"
    if cls == "frameshift":
        return f"p.{a}{pos}fs"
    if cls == "inframe":
        return f"p.{a}{pos}del"
    if cls == "startlost":
        return "p.M1?"
    if cls == "silent":
        return f"p.{a}{pos}="
    return ""                                          # splice / intron: no protein change


def csq_entry(allele, cls, gene, canonical=True, hgvsp="", protein_pos=""):
    """One CSQ entry (one transcript), fields in CSQ_FIELDS order."""
    so = CLASS_TO_SO[cls]
    impact = {"missense": "MODERATE", "inframe": "MODERATE", "silent": "LOW",
              "intron": "MODIFIER"}.get(cls, "HIGH")
    # crc32 (not hash()) so the made-up IDs are the same every run
    transcript_number = zlib.crc32((gene + str(canonical)).encode()) % 10**11
    transcript = f"ENST{transcript_number:011d}"
    values = {
        "Allele": allele, "Consequence": so, "IMPACT": impact, "SYMBOL": gene,
        "Gene": f"ENSG{zlib.crc32(gene.encode()) % 10**11:011d}", "Feature": transcript,
        "BIOTYPE": "protein_coding", "CANONICAL": "YES" if canonical else "",
        "HGVSp": hgvsp, "Protein_position": str(protein_pos) if protein_pos else "",
    }
    return "|".join(values[f] for f in CSQ_FIELDS)


# ─────────────────────────────────────────────────────────────────
#  3. Build the whole callset
# ─────────────────────────────────────────────────────────────────
def main():
    rng = random.Random(SEED)

    # ── a. the sequenced samples: a fixed random subset, in sheet order ─
    cohort = read_cohort()
    chosen = sorted(rng.sample(range(len(cohort)), N_SAMPLES))
    samples = [cohort[i] for i in chosen]
    names = [s["sample_id"] for s in samples]
    hypermutated = set(rng.sample(names, 4))

    # ── b. records: { (chrom, pos): {ref, alts: [(alt, csq_allele, cls, gene, hgvsp)],
    #                                 carriers: {sample: allele_index}, filter} }
    records = {}

    def add(chrom, pos, ref, alt, csq_allele, cls, gene, sample, hgvsp, ppos, flt="PASS",
            extra_csq=None):
        rec = records.setdefault((chrom, pos), {"ref": ref, "alts": [], "carriers": {},
                                                "filter": flt, "extra": extra_csq})
        if rec["ref"] != ref:
            return                                     # rare position clash: skip the hit
        keys = [a[0] for a in rec["alts"]]
        if alt not in keys:
            rec["alts"].append((alt, csq_allele, cls, gene, hgvsp, ppos))
            keys.append(alt)
        rec["carriers"][sample] = keys.index(alt) + 1  # 1 = first ALT, 2 = second…

    # ── c. drivers, with KRAS / BRAF mutually exclusive ──────────
    #       KRAS hits share ONE hotspot site with two ALT alleles
    #       (a multiallelic record): codon 12, G12D or G12V.
    has_kras = set()
    kras_ref = "C"
    for gene, chrom, base, freq, style in DRIVERS:
        for s in samples:
            name = s["sample_id"]
            boost = 1.6 if (gene == "TP53" and s["classification"] == "Subtype A") else 0.8 \
                if gene == "TP53" else 1.0
            if rng.random() >= freq * boost:
                continue
            if gene == "BRAF" and name in has_kras:
                continue                               # mutual exclusivity
            if gene == "KRAS":
                has_kras.add(name)
                alt, change = rng.choice([("T", "p.G12D"), ("A", "p.G12V")])
                add(chrom, base, kras_ref, alt, alt, "missense", gene, name, change, 12)
                continue
            cls = pick_class(rng, style)
            ppos = rng.randint(20, 900)
            pos = base + rng.randint(0, 40000)
            ref, alt, csq_allele = alleles_for(rng, cls)
            hgvsp = protein_change(rng, cls, ppos)
            # Every 4th TP53 hit also has a NON-canonical transcript that says
            # "intron_variant": a parser that ignores CANONICAL gets it wrong.
            extra = None
            if gene == "TP53" and rng.random() < 0.25:
                extra = ("intron", False)
            add(chrom, pos, ref, alt, csq_allele, cls, gene, name, hgvsp, ppos, extra_csq=extra)

    # ── d. passengers: a few per sample, many in the hypermutated ─
    for name in names:
        n = rng.randint(15, 30) if name in hypermutated else rng.randint(0, 4)
        for _ in range(n):
            gene, chrom, base = rng.choice(PASSENGERS)
            cls = rng.choices(["missense", "nonsense", "frameshift", "silent", "intron"],
                              [10, 1, 1, 4, 3])[0]
            ppos = rng.randint(20, 3000)
            ref, alt, csq_allele = alleles_for(rng, cls)
            add(chrom, base + rng.randint(0, 200000), ref, alt, csq_allele, cls, gene, name,
                protein_change(rng, cls, ppos), ppos if cls not in ("intron",) else "")

    # ── e. a few FILTERED calls in driver genes (must never be counted) ─
    for _ in range(12):
        gene, chrom, base, *_ = rng.choice(DRIVERS)
        ref, alt, csq_allele = alleles_for(rng, "missense")
        ppos = rng.randint(20, 900)
        add(chrom, base + 50000 + rng.randint(0, 1000), ref, alt, csq_allele, "missense",
            gene, rng.choice(names), protein_change(rng, "missense", ppos), ppos, flt="LowQual")

    write_vcf(records, names, rng)
    print(f"wrote {OUT_VCF.relative_to(ROOT.parent)}: {len(records)} records × {len(names)} samples")

    # ── f. the manifest: its OWN random stream, so changing it never
    #       changes the VCF above ────────────────────────────────────
    others = [r["sample_id"] for r in cohort if r["sample_id"] not in set(names)]
    failed = sorted(random.Random(SEED + 1).sample(others, N_FAILED))
    write_manifest(names, failed)
    print(f"wrote {OUT_MANIFEST.relative_to(ROOT.parent)}: {len(names)} profiled, {len(failed)} failed")


# ─────────────────────────────────────────────────────────────────
#  5. Write the manifest (same format as the CN one, minus sex)
# ─────────────────────────────────────────────────────────────────
#
#     sample_id   caller   status
#     S003        vep      profiled     ← in the VCF
#     S118        vep      failed       ← sent, but no usable data
#
#   A sample in neither list was never sequenced ("not run").
# ─────────────────────────────────────────────────────────────────
def write_manifest(profiled, failed):
    rows = [(s, "profiled") for s in profiled] + [(s, "failed") for s in failed]
    rows.sort()                                        # by sample ID, so diffs stay small
    with open(OUT_MANIFEST, "w") as out:
        out.write("# Synthetic mutation manifest, made by web/mutation/demo/make_demo.py. No patient data.\n")
        out.write("sample_id\tcaller\tstatus\n")
        for sample, status in rows:
            out.write(f"{sample}\t{CALLER}\t{status}\n")


# ─────────────────────────────────────────────────────────────────
#  4. Write the VCF
# ─────────────────────────────────────────────────────────────────
CHROM_ORDER = [f"chr{c}" for c in list(range(1, 23)) + ["X", "Y"]]


def write_vcf(records, names, rng):
    header = [
        "##fileformat=VCFv4.2",
        "##source=GenVisNX_synthetic_demo (web/mutation/demo/make_demo.py). No patient data.",
        "##reference=GRCh38",
        '##FILTER=<ID=PASS,Description="All filters passed">',
        '##FILTER=<ID=LowQual,Description="Low quality call">',
        '##VEP="v112" (synthetic: written by make_demo.py, not by VEP)',
        '##INFO=<ID=CSQ,Number=.,Type=String,Description="Consequence annotations from '
        'Ensembl VEP. Format: ' + "|".join(CSQ_FIELDS) + '">',
        '##FORMAT=<ID=GT,Number=1,Type=String,Description="Genotype">',
        '##FORMAT=<ID=AD,Number=R,Type=Integer,Description="Allelic depths for the ref and alt alleles">',
        "#" + "\t".join(["CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT"] + names),
    ]

    ordered = sorted(records.items(), key=lambda kv: (CHROM_ORDER.index(kv[0][0]), kv[0][1]))
    with open(OUT_VCF, "w") as out:
        out.write("\n".join(header) + "\n")
        for (chrom, pos), rec in ordered:
            # ── CSQ: one entry per ALT allele (canonical), plus the extra one ─
            entries = [csq_entry(a[1], a[2], a[3], True, a[4], a[5]) for a in rec["alts"]]
            if rec["extra"]:
                cls, canonical = rec["extra"]
                first = rec["alts"][0]
                entries.append(csq_entry(first[1], cls, first[3], canonical))

            # ── genotypes: carriers 0/k with made-up depths, others 0/0 ─
            n_alts = len(rec["alts"])
            fields = []
            for name in names:
                k = rec["carriers"].get(name)
                if k is None:
                    fields.append("0/0:" + ",".join(["40"] + ["0"] * n_alts))
                else:
                    depth = [rng.randint(30, 90)] + [0] * n_alts
                    depth[k] = rng.randint(8, 60)
                    fields.append(f"0/{k}:" + ",".join(map(str, depth)))

            alt_text = ",".join(a[0] for a in rec["alts"])
            out.write("\t".join([chrom, str(pos), ".", rec["ref"], alt_text, ".", rec["filter"],
                                 "CSQ=" + ",".join(entries), "GT:AD"] + fields) + "\n")


if __name__ == "__main__":
    main()

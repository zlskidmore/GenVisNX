"""
═══════════════════════════════════════════════════════════════════
 make_demo.py · A synthetic structural-variant VCF for the SV page
═══════════════════════════════════════════════════════════════════

 WHAT IT MAKES
   web/data/demo/sv.vcf             the VCF (NOT committed: .gitignore
                                    keeps every *.vcf out of git)
   web/data/demo/sv-manifest.tsv    who was sequenced: the samples in the
                                    VCF ("profiled") plus a few that
                                    "failed". The engine joins it into
                                    cohort.json, which puts Structural
                                    variants in the sidebar.

   One multi-sample VCF written the way Manta writes a joint call
   (https://github.com/Illumina/manta/blob/master/docs/userGuide/README.md):

     • deletions, tandem duplications and inversions as ONE record with
       a symbolic ALT (<DEL>, <DUP:TANDEM>, <INV>) and INFO/END;
     • translocations as TWO "breakend" (BND) records, one per side,
       that name each other in INFO/MATEID. The ALT says where the
       other side is and which way the two pieces are joined:
           N[chr9:130854000[     "after N, the piece to the RIGHT of chr9:130,854,000"
     • per sample, FORMAT/PR and FORMAT/SR: the reads supporting the
       reference and the variant, as "ref,alt":
           PR  read PAIRS that straddle (encompass) the breakpoint, each
               mate on a different side ("discordant pairs")
           SR  SPLIT reads: single reads that cross (span) the junction

   The samples are a subset of the demo cohort (web/data/demo/cohort.csv),
   so the cohort filter on the home page also narrows this page.
   NOTHING here is real data. Gene names and positions are real so the
   plot reads naturally; every call and read count is made up.

 THE PLANTED STORY (so the plot has something to find)
   BCR–ABL1       t(9;22), the "Philadelphia" translocation   mostly Subtype A
   TMPRSS2–ERG    a ~3 Mb deletion on chr21                   mostly Subtype B
   MYC–IGH        t(8;14)                                     mostly Subtype C
   EML4–ALK       a ~13 Mb inversion on chr2                  any subtype, rare
   CDKN2A         focal deletions at 9p21, each a different   any subtype
                  size (recurrent by PLACE, not by record)
   chromothripsis one sample with ~30 events packed into
                  chr3:60-110 Mb (click chr3 on the page)
   background     a few random events per sample

   A planted fusion is split over 2-3 records with slightly different
   breakpoints, as a real cohort would be: a thick line is one exact
   breakpoint shared by several samples; a bundle of lines is several.

 THE TRICKY CASES IT INCLUDES ON PURPOSE
   • BND mate pairs     one event, two records; the page must count it once
   • all four BND ALT shapes (N[p[  N]p]  ]p]N  [p[N)
   • IMPRECISE calls    CIPOS given, and no split reads (SR = ".")
   • filtered calls     FILTER = MinQUAL / MaxDepth; never drawn
   • insertions         <INS>: one breakpoint, nothing to connect; counted
                        in the note, not drawn

 RUN IT (from the repository root; plain python3, no packages)
       python3 web/sv/demo/make_demo.py
   then rebuild cohort.json (see web/data/demo/README.md).
═══════════════════════════════════════════════════════════════════
"""

import csv
import random
from pathlib import Path


# ─────────────────────────────────────────────────────────────────
#  1. Settings
# ─────────────────────────────────────────────────────────────────
ROOT = Path(__file__).resolve().parents[2]            # …/web
COHORT_CSV = ROOT / "data" / "demo" / "cohort.csv"
OUT_VCF = ROOT / "data" / "demo" / "sv.vcf"
OUT_MANIFEST = ROOT / "data" / "demo" / "sv-manifest.tsv"

SEED = 11                # same file every run
N_SAMPLES = 140          # how many cohort samples were "sequenced"
N_FAILED = 5             # …and how many more were sent but failed QC
CALLER = "manta"         # the manifest's caller id ("Manta" on the home page)

# GRCh38 chromosome lengths (the ##contig lines, and where events may fall)
CHROM_LENGTHS = {
    "chr1": 248956422, "chr2": 242193529, "chr3": 198295559, "chr4": 190214555,
    "chr5": 181538259, "chr6": 170805979, "chr7": 159345973, "chr8": 145138636,
    "chr9": 138394717, "chr10": 133797422, "chr11": 135086622, "chr12": 133275309,
    "chr13": 114364328, "chr14": 107043718, "chr15": 101991189, "chr16": 90338345,
    "chr17": 83257441, "chr18": 80373285, "chr19": 58617616, "chr20": 64444167,
    "chr21": 46709983, "chr22": 50818468, "chrX": 156040895, "chrY": 57227415,
}
CHROMS = list(CHROM_LENGTHS)


# ─────────────────────────────────────────────────────────────────
#  2. The planted events
# ─────────────────────────────────────────────────────────────────
#
#   Each fusion: two breakpoint WINDOWS, each inside one INTRON of the
#   gene's Ensembl canonical transcript (GRCh38, one-based; checked
#   against the GENCODE gene files), so the joined exons are the
#   classic ones: BCR exons 1-14 + ABL1 from exon 2, TMPRSS2 exon 1 +
#   ERG from exon 4, EML4 exons 1-13 + ALK from exon 20. how the pieces join, which subtype carries it
#   most, and how often.
#
#     kind   "BND" → two records (translocation)
#            "DEL" / "INV" → one record, A and B on the same chromosome
#     join   the BND ALT shape on side A (see bnd_alts())
#     rate   chance per sample in the favoured subtype; others get rate/8
# ─────────────────────────────────────────────────────────────────
PLANTED = [
    {"name": "BCR-ABL1", "kind": "BND", "join": "3to5",
     "a": ("chr22", 23_290_450, 23_292_500),           # BCR intron 14 (the M-bcr region)
     "b": ("chr9", 130_836_000, 130_853_500),          # ABL1 intron 1 (after exon 1a)
     "subtype": "Subtype A", "rate": 0.28, "records": 3},
    {"name": "TMPRSS2-ERG", "kind": "DEL",
     "a": ("chr21", 38_425_000, 38_444_000),           # ERG intron 3
     "b": ("chr21", 41_499_000, 41_507_500),           # TMPRSS2 intron 1
     "subtype": "Subtype B", "rate": 0.30, "records": 3},
    {"name": "MYC-IGH", "kind": "BND", "join": "5to3",
     "a": ("chr8", 127_600_000, 127_730_000),          # just upstream of MYC
     "b": ("chr14", 105_600_000, 105_860_000),         # IGH switch regions
     "subtype": "Subtype C", "rate": 0.18, "records": 2},
    {"name": "EML4-ALK", "kind": "INV",
     "a": ("chr2", 29_224_000, 29_225_300),            # ALK intron 19
     "b": ("chr2", 42_296_000, 42_300_800),            # EML4 intron 13 (EML4-ALK "variant 1")
     "subtype": None, "rate": 0.04, "records": 2},
]

# CDKN2A (chr9:21,967,752-21,995,301): each carrier gets its OWN deletion,
# so the recurrence is in the place, not in one shared record.
CDKN2A_RATE = 0.10
CDKN2A_LEFT = (21_400_000, 21_960_000)
CDKN2A_RIGHT = (22_000_000, 22_700_000)

# One sample, many events in one region of one chromosome
CHROMOTHRIPSIS = {"chrom": "chr3", "start": 60_000_000, "end": 110_000_000, "n": 30}

# Background: random private events per sample
BACKGROUND_MEAN = 3.5
BACKGROUND_TYPES = [("DEL", 0.40), ("DUP", 0.22), ("INV", 0.13), ("BND", 0.20), ("INS", 0.05)]


# ─────────────────────────────────────────────────────────────────
#  3. Reading the cohort
# ─────────────────────────────────────────────────────────────────
def read_cohort():
    """The demo sample sheet as a list of dicts (skipping # comments)."""
    with open(COHORT_CSV) as handle:
        lines = [line for line in handle if not line.startswith("#")]
    return list(csv.DictReader(lines))


# ─────────────────────────────────────────────────────────────────
#  4. Small helpers
# ─────────────────────────────────────────────────────────────────
def poisson(rng, mean):
    """A Poisson draw (Knuth's method): like rpois(1, mean) in R."""
    limit, k, p = 2.718281828 ** -mean, 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def pick_weighted(rng, choices):
    """One value from [(value, weight), …]: like sample(x, 1, prob = w)."""
    roll, total = rng.random() * sum(w for _, w in choices), 0.0
    for value, weight in choices:
        total += weight
        if roll <= total:
            return value
    return choices[-1][0]


def random_position(rng, chrom, margin=1_000_000):
    """Somewhere on the chromosome, away from its very ends."""
    return rng.randint(margin, CHROM_LENGTHS[chrom] - margin)


def support(rng, carrier, imprecise=False):
    """
    The FORMAT fields for one sample: GT, PR, SR.

    A carrier has reads for both alleles (ref,alt); a non-carrier only
    reference reads. An IMPRECISE call has no split reads at all, so
    its SR is "." (missing), as Manta writes it.
    """
    pr_ref = rng.randint(12, 40)
    sr_ref = rng.randint(10, 38)
    if not carrier:
        pr_alt = 0 if rng.random() < 0.95 else 1         # a stray read now and then
        sr = "." if imprecise else f"{sr_ref},0"
        return f"0/0:{pr_ref},{pr_alt}:{sr}"
    pr_alt = rng.randint(3, 30)
    sr = "." if imprecise else f"{sr_ref},{rng.randint(2, 26)}"
    return f"0/1:{pr_ref},{pr_alt}:{sr}"


# ─────────────────────────────────────────────────────────────────
#  5. BND ALT strings: the four ways two pieces can be joined
# ─────────────────────────────────────────────────────────────────
#
#   From the VCF spec (§5.4). t is the base at this breakend, p the
#   mate's position. Manta's INFO/CT names the same four shapes:
#
#     join   ALT on side A     ALT on side B (the mate)
#     3to5   t[p[              ]p]t       A's left piece → B's right piece
#     5to3   ]p]t              t[p[       B's left piece → A's right piece
#     3to3   t]p]              t]p]       both left pieces (one reversed)
#     5to5   [p[t              [p[t       both right pieces (one reversed)
# ─────────────────────────────────────────────────────────────────
def bnd_alts(join, chrom_a, pos_a, chrom_b, pos_b):
    """The ALT strings for side A and side B of one translocation."""
    pa, pb = f"{chrom_a}:{pos_a}", f"{chrom_b}:{pos_b}"
    return {
        "3to5": (f"N[{pb}[", f"]{pa}]N"),
        "5to3": (f"]{pb}]N", f"N[{pa}["),
        "3to3": (f"N]{pb}]", f"N]{pa}]"),
        "5to5": (f"[{pb}[N", f"[{pa}[N"),
    }[join]


# ─────────────────────────────────────────────────────────────────
#  6. The events → VCF records
# ─────────────────────────────────────────────────────────────────
#
#   An event is a dict:
#     kind      DEL / DUP / INV / INS / BND
#     a, b      (chrom, pos) of each breakpoint (b = a for INS)
#     join      BND only: one of the four shapes above
#     carriers  the sample ids that have it
#     imprecise True → CIPOS given, no split reads
#     filter    "PASS" or a reason
# ─────────────────────────────────────────────────────────────────
class Writer:
    """Turns events into VCF lines, numbering the IDs the way Manta does."""

    def __init__(self, samples, rng):
        self.samples = samples
        self.rng = rng
        self.counter = 0
        self.lines = []

    def genotypes(self, event):
        carriers = set(event["carriers"])
        return [support(self.rng, s in carriers, event["imprecise"]) for s in self.samples]

    def add(self, event):
        self.counter += 1
        n = self.counter
        rng = self.rng
        qual = rng.randint(40, 999)
        info_extra = ""
        if event["imprecise"]:
            ci = rng.randint(50, 400)
            info_extra = f";IMPRECISE;CIPOS=-{ci},{ci}"

        chrom_a, pos_a = event["a"]
        chrom_b, pos_b = event["b"]
        kind = event["kind"]

        # ── a. one record: DEL, DUP, INV, INS ───────────────────────
        if kind in ("DEL", "DUP", "INV", "INS"):
            alt = {"DEL": "<DEL>", "DUP": "<DUP:TANDEM>", "INV": "<INV>", "INS": "<INS>"}[kind]
            length = pos_b - pos_a
            svlen = {"DEL": -length, "DUP": length, "INV": length, "INS": rng.randint(60, 400)}[kind]
            end = pos_a if kind == "INS" else pos_b
            info = f"END={end};SVTYPE={kind};SVLEN={svlen}{info_extra}"
            self.row(chrom_a, pos_a, f"Manta{kind}:{n}:0:0:0:0:0", alt, qual, event, info)
            return

        # ── b. two records: one translocation, one per side ──────────
        alt_a, alt_b = bnd_alts(event["join"], chrom_a, pos_a, chrom_b, pos_b)
        id_a, id_b = f"MantaBND:{n}:0:1:0:0:0:0", f"MantaBND:{n}:0:1:0:0:0:1"
        genotypes = self.genotypes(event)                 # the same reads seen from both sides
        self.row(chrom_a, pos_a, id_a, alt_a, qual, event,
                 f"SVTYPE=BND;MATEID={id_b}{info_extra}", genotypes)
        self.row(chrom_b, pos_b, id_b, alt_b, qual, event,
                 f"SVTYPE=BND;MATEID={id_a}{info_extra}", genotypes)

    def row(self, chrom, pos, vid, alt, qual, event, info, genotypes=None):
        genotypes = genotypes or self.genotypes(event)
        self.lines.append((CHROMS.index(chrom), pos, "\t".join(
            [chrom, str(pos), vid, "N", alt, str(qual), event["filter"], info, "GT:PR:SR", *genotypes])))


# ─────────────────────────────────────────────────────────────────
#  7. Main
# ─────────────────────────────────────────────────────────────────
def main():
    rng = random.Random(SEED)
    # The planted breakpoints get their OWN random stream. randint()
    # uses a varying number of draws, so moving a window would otherwise
    # reshuffle every event after it (who carries what, the background).
    place_rng = random.Random(SEED + 3)
    sheet = read_cohort()

    # ── a. the sequenced samples: a fixed random subset, in sheet order ─
    ids = [row["sample_id"] for row in sheet]
    chosen = set(rng.sample(ids, N_SAMPLES))
    samples = [s for s in ids if s in chosen]
    subtype = {row["sample_id"]: row["classification"] for row in sheet}

    events = []

    def event(kind, a, b, carriers, join=None, imprecise=False, filt="PASS"):
        events.append({"kind": kind, "a": a, "b": b, "carriers": carriers,
                       "join": join, "imprecise": imprecise, "filter": filt})

    # ── b. the planted fusions ──────────────────────────────────────
    #    Carriers first, then split them over a few records, each with
    #    its own breakpoints inside the two windows.
    for plant in PLANTED:
        carriers = [s for s in samples
                    if rng.random() < (plant["rate"] if plant["subtype"] in (None, subtype[s])
                                       else plant["rate"] / 8)]
        rng.shuffle(carriers)
        groups = [carriers[i::plant["records"]] for i in range(plant["records"])]
        for group in groups:
            if not group:
                continue
            (ca, sa, ea), (cb, sb, eb) = plant["a"], plant["b"]
            event(plant["kind"], (ca, place_rng.randint(sa, ea)), (cb, place_rng.randint(sb, eb)),
                  sorted(group, key=samples.index), join=plant.get("join"))

    # ── c. CDKN2A: a different deletion in every carrier ───────────
    for s in samples:
        if rng.random() < CDKN2A_RATE:
            event("DEL", ("chr9", rng.randint(*CDKN2A_LEFT)), ("chr9", rng.randint(*CDKN2A_RIGHT)), [s])

    # ── d. one chromothripsis sample: a burst of events on chr3 ─────
    shattered = rng.choice([s for s in samples if subtype[s] == "Subtype C"] or samples)
    ct = CHROMOTHRIPSIS
    for _ in range(ct["n"]):
        x, y = sorted(rng.sample(range(ct["start"], ct["end"], 1000), 2))
        event(rng.choice(["DEL", "DUP", "INV", "INV"]), (ct["chrom"], x), (ct["chrom"], y), [shattered])
    for _ in range(3):                                   # …and a few pieces sent elsewhere
        other = rng.choice([c for c in CHROMS if c not in (ct["chrom"], "chrY")])
        event("BND", (ct["chrom"], rng.randint(ct["start"], ct["end"])),
              (other, random_position(rng, other)), [shattered], join=rng.choice(["3to5", "5to3", "3to3", "5to5"]))

    # ── e. the background: a few random private events per sample ───
    autosomes_x = [c for c in CHROMS if c != "chrY"]
    for s in samples:
        for _ in range(poisson(rng, BACKGROUND_MEAN)):
            kind = pick_weighted(rng, BACKGROUND_TYPES)
            chrom = rng.choice(autosomes_x)
            start = random_position(rng, chrom)
            imprecise = rng.random() < 0.15
            filt = "PASS" if rng.random() > 0.07 else rng.choice(["MinQUAL", "MaxDepth"])
            if kind == "BND":
                other = rng.choice([c for c in autosomes_x if c != chrom])
                event("BND", (chrom, start), (other, random_position(rng, other)), [s],
                      join=rng.choice(["3to5", "5to3", "3to3", "5to5"]), imprecise=imprecise, filt=filt)
            elif kind == "INS":
                event("INS", (chrom, start), (chrom, start), [s], filt=filt)
            else:
                size = int(10 ** rng.uniform(3.5, 6.5))         # ~3 kb to ~3 Mb, log-uniform
                end = min(start + size, CHROM_LENGTHS[chrom] - 1)
                event(kind, (chrom, start), (chrom, end), [s], imprecise=imprecise, filt=filt)

    # ── f. write ───────────────────────────────────────────────────
    writer = Writer(samples, random.Random(SEED + 1))
    for e in events:
        writer.add(e)
    write_vcf(writer.lines, samples)

    others = [s for s in ids if s not in chosen]
    failed = sorted(random.Random(SEED + 2).sample(others, N_FAILED), key=ids.index)
    write_manifest(samples, failed)

    n_pass = sum(e["filter"] == "PASS" for e in events)
    print(f"Wrote {OUT_VCF.relative_to(ROOT.parent)}: {len(events)} events "
          f"({n_pass} PASS) in {len(samples)} samples; chromothripsis in {shattered}")
    print(f"Wrote {OUT_MANIFEST.relative_to(ROOT.parent)}: {len(samples)} profiled, {len(failed)} failed")


# ─────────────────────────────────────────────────────────────────
#  8. Writing the files
# ─────────────────────────────────────────────────────────────────
HEADER = """##fileformat=VCFv4.1
##source=GenerateSVCandidates 1.6.0 (SYNTHETIC DEMO: web/sv/demo/make_demo.py; no patient data)
##reference=GRCh38
{contigs}
##INFO=<ID=IMPRECISE,Number=0,Type=Flag,Description="Imprecise structural variation">
##INFO=<ID=SVTYPE,Number=1,Type=String,Description="Type of structural variant">
##INFO=<ID=SVLEN,Number=.,Type=Integer,Description="Difference in length between REF and ALT alleles">
##INFO=<ID=END,Number=1,Type=Integer,Description="End position of the variant described in this record">
##INFO=<ID=CIPOS,Number=2,Type=Integer,Description="Confidence interval around POS">
##INFO=<ID=MATEID,Number=.,Type=String,Description="ID of mate breakend">
##ALT=<ID=DEL,Description="Deletion">
##ALT=<ID=INS,Description="Insertion">
##ALT=<ID=INV,Description="Inversion">
##ALT=<ID=DUP:TANDEM,Description="Tandem Duplication">
##FILTER=<ID=MinQUAL,Description="QUAL score is less than 20">
##FILTER=<ID=MaxDepth,Description="Depth is greater than 3x the median chromosome depth near one or both variant breakends">
##FORMAT=<ID=GT,Number=1,Type=String,Description="Genotype">
##FORMAT=<ID=PR,Number=.,Type=Integer,Description="Spanning paired-read support for the ref and alt alleles in the order listed">
##FORMAT=<ID=SR,Number=.,Type=Integer,Description="Split reads for the ref and alt alleles in the order listed, for reads where P(allele|read)>0.999">"""


def write_vcf(lines, samples):
    contigs = "\n".join(f"##contig=<ID={c},length={n}>" for c, n in CHROM_LENGTHS.items())
    OUT_VCF.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_VCF, "w") as out:
        out.write(HEADER.format(contigs=contigs) + "\n")
        out.write("\t".join(["#CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT", *samples]) + "\n")
        for _, _, line in sorted(lines, key=lambda x: (x[0], x[1])):    # sorted by position, like a real VCF
            out.write(line + "\n")


def write_manifest(profiled, failed):
    with open(OUT_MANIFEST, "w") as out:
        out.write("# Synthetic SV manifest, made by web/sv/demo/make_demo.py. No patient data.\n")
        out.write("sample_id\tcaller\tstatus\n")
        for s in profiled:
            out.write(f"{s}\t{CALLER}\tprofiled\n")
        for s in failed:
            out.write(f"{s}\t{CALLER}\tfailed\n")


if __name__ == "__main__":
    main()

"""
═══════════════════════════════════════════════════════════════════
 make_cohort.py · The demo: a made-up cohort of three common cancers
═══════════════════════════════════════════════════════════════════

 WHAT IT IS
   48 invented subjects: 16 colorectal (CRC), 16 non-small cell lung
   (NSCLC) and 16 melanoma. 6 of them were "sampled" three times, so
   there are 60 samples. Nobody in it is real, and nothing in it was
   taken from, fitted to, or checked against a private study.

 WHAT IS REAL
   The genome, the genes (GENCODE), and the coding changes: BRAF V600E is
   at BRAF V600E (variants.tsv; fetch_variants.py says how). How OFTEN
   each gene is hit is written out in §1: round numbers, roughly those of
   the published TCGA studies of these cancers.

 ONLY SEVEN CHROMOSOMES:  2  5  7  9  12  17  18
   Enough for the best-known genes of all three cancers, and about a third
   of the gene files. So NRAS (chr1), PIK3CA (chr3), STK11 (chr19) and
   others are missing, and the pages draw just these seven.

 RUN IT (from engine/)

   uv run python ../demo/make_cohort.py

 WHAT IT DOES: the same steps you'd take with your own data

   this file ──► data/demo/      the INPUTS, as callers write them: a sample
                    │            sheet, manifests, VCFs, call.cns files,
                    │            PhyClone folders (git ignores these)
                    ▼
   genvisnx-*  ──► web/data/demo/   what the pages read (committed)

 The same seed gives the same cohort, so engine/tests/test_demo.py can
 remake it and check that the committed files are up to date.

 R ANALOGY
   random.Random(SEED) is set.seed(), but for this one generator only.
═══════════════════════════════════════════════════════════════════
"""

import csv
import io
import json
import math
import random
import shutil
from bisect import bisect_right
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from genvisnx import clonal_bundle, cn_bundle, cohort, mut_bundle, sv_bundle
from genvisnx.genome import CHROM_LENGTHS

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
INPUTS = REPO / "data" / "demo"
BUILT = REPO / "web" / "data" / "demo"
ANNOTATION = BUILT / "annotation" / "GRCh38"

SEED = 20
NAME = "Demo cohort: CRC, NSCLC and melanoma"
CHROMS = ["chr2", "chr5", "chr7", "chr9", "chr12", "chr17", "chr18"]
LENGTH = CHROM_LENGTHS["GRCh38"]


# ═════════════════════════════════════════════════════════════════
#  1. The three cancers: how often each thing happens
# ═════════════════════════════════════════════════════════════════
#
#  Rates are per subject, turned into exact counts (0.5 of 16 = 8), so
#  a small cohort still shows what it should.
#
#  drivers   a list of GROUPS. Within a group a subject gets at most ONE
#            (a tumour with a KRAS mutation rarely needs a BRAF one too)
#              (gene, rate, what)
#              what = hotspots to choose from, with weights,
#                     or "broken": a random truncating change,
#                     or the name of a fusion (§5)
#  arms      copy number, whole arms:  (arm, rate, kind)
#  focal     copy number, one gene:    (gene, rate, kind)
#            kinds: gain, loss, loh (copy-neutral), amp, homdel
#  changes   which base changes this cancer collects: UV makes C>T,
#            tobacco makes C>A
#  coding, elsewhere   passengers per sample, roughly
# ─────────────────────────────────────────────────────────────────
TP53_HOTSPOTS = {"Arg175His": 4, "Arg248Gln": 3, "Arg248Trp": 3, "Arg273His": 4, "Arg273Cys": 2,
                 "Gly245Ser": 2, "Arg282Trp": 2, "Arg213Ter": 2, "Tyr220Cys": 1}

CANCERS = {
    "CRC": {
        "drivers": [
            [("KRAS", 0.45, {"Gly12Asp": 4, "Gly12Val": 3, "Gly13Asp": 3, "Gly12Ala": 1})],
            [("APC", 0.70, {"Arg1450Ter": 2, "Arg876Ter": 1, "Arg1114Ter": 1, "broken": 8})],
            [("TP53", 0.60, TP53_HOTSPOTS)],
            [("SMAD4", 0.15, {"Arg361His": 2, "Arg361Cys": 1})],
        ],
        "arms": [("18q", 0.60, "loss"), ("17p", 0.50, "loss"), ("17p", 0.12, "loh"), ("7p", 0.50, "gain"),
                 ("7q", 0.45, "gain"), ("5q", 0.15, "loss"), ("5q", 0.20, "loh"), ("12p", 0.12, "gain")],
        "focal": [("ERBB2", 0.06, "amp")],
        "changes": {"C>T": 6, "C>A": 2, "other": 2},
        "coding": 2, "elsewhere": 45,
    },
    "NSCLC": {
        "drivers": [
            [("KRAS", 0.30, {"Gly12Cys": 5, "Gly12Val": 2, "Gly12Asp": 2}),
             ("EGFR", 0.25, {"Leu858Arg": 1, "Glu746_Ala750del": 1}),
             ("ALK", 0.06, "EML4-ALK"), ("ALK", 0.06, "HIP1-ALK"),
             ("MET", 0.06, {"splice": 1}), ("ERBB2", 0.06, {"Ser310Phe": 1})],
            [("TP53", 0.55, {"Arg158Leu": 3, "Val157Phe": 3, "Arg273His": 2, "Arg248Trp": 1, "Gly245Ser": 1,
                             "Arg175His": 1, "broken": 3})],
            [("CDKN2A", 0.12, {"Arg80Ter": 1, "Arg58Ter": 1})],
            [("NF1", 0.12, {"broken": 1})],
        ],
        "arms": [("5p", 0.50, "gain"), ("7p", 0.40, "gain"), ("9p", 0.45, "loss"), ("17p", 0.40, "loss"),
                 ("17p", 0.12, "loh"), ("17q", 0.25, "gain"), ("18q", 0.25, "loss"), ("5q", 0.25, "loss"),
                 ("2p", 0.15, "gain")],
        "focal": [("CDKN2A", 0.20, "homdel"), ("TERT", 0.12, "amp"), ("EGFR", 0.12, "amp"), ("MDM2", 0.06, "amp")],
        "changes": {"C>T": 3, "C>A": 6, "other": 2},
        "coding": 4, "elsewhere": 85,
    },
    "Melanoma": {
        "drivers": [
            [("BRAF", 0.50, {"Val600Glu": 7, "Val600Lys": 2, "Lys601Glu": 1}),
             ("NF1", 0.18, {"broken": 1}), ("BRAF", 0.06, "AGK-BRAF")],
            [("TERT", 0.70, {"-124": 3, "-146": 2})],
            [("CDKN2A", 0.18, {"Arg80Ter": 1, "Arg58Ter": 1})],
            [("TP53", 0.15, {"Arg213Ter": 1, "Arg248Trp": 1, "Arg282Trp": 1})],
            [("RAC1", 0.06, {"Pro29Ser": 1}), ("CDK4", 0.06, {"Arg24Cys": 1})],
        ],
        "arms": [("9p", 0.55, "loss"), ("9p", 0.06, "loh"), ("9q", 0.30, "loss"), ("7p", 0.40, "gain"),
                 ("7q", 0.45, "gain"), ("17q", 0.20, "gain"), ("5q", 0.15, "loss"), ("2q", 0.12, "gain")],
        "focal": [("CDKN2A", 0.30, "homdel"), ("CDK4", 0.06, "amp")],
        "changes": {"C>T": 12, "C>A": 1, "other": 1},
        "coding": 5, "elsewhere": 110,
    },
}
PER_CANCER = 16

# ── Microsatellite-unstable CRC: 2 subjects, with their own pattern:
#    many mutations, a near-normal karyotype, BRAF V600E, no KRAS/APC/TP53
N_MSI = 2
MSI_DRIVERS = [("BRAF", "Val600Glu"), ("RNF43", "broken"), ("ACVR2A", "broken"), ("MSH6", "broken")]
MSI_CODING, MSI_ELSEWHERE = 16, 260

# ── Sampled three times: 2 subjects per cancer
SERIAL_PER_CANCER = 2
TIMEPOINTS = ["baseline", "on treatment", "progression"]

# ── A resistance mutation that shows up at progression, where the
#    subject has the right driver
RESISTANCE = {"EGFR": ("EGFR", "Thr790Met"), "APC": ("KRAS", "Gln61His")}


# ═════════════════════════════════════════════════════════════════
#  2. The reference: variants, genes, arms
# ═════════════════════════════════════════════════════════════════
class Reference:
    """The public facts the cohort is built on, read once."""

    def __init__(self) -> None:
        # ── variants.tsv: hotspots by (gene, change), the rest in pools ─
        self.hotspot, self.broken, self.passengers = {}, {}, []
        drivers = {gene for rules in CANCERS.values() for group in rules["drivers"] for gene, _, _ in group}
        with open(HERE / "variants.tsv") as f:
            for row in csv.DictReader(f, delimiter="\t"):
                row["pos"] = int(row["pos"])
                change = row["hgvsp"].split("p.")[-1]
                if row["kind"] == "hotspot":
                    if row["gene"] == "TERT":                 # known by distance to the start codon
                        change = {1295113: "-124", 1295135: "-146"}[row["pos"]]
                    self.hotspot[(row["gene"], change or "splice")] = row
                elif row["impact"] == "HIGH":
                    self.broken.setdefault(row["gene"], []).append(row)
                elif row["gene"] not in drivers:               # a driver gene only gets its own changes
                    self.passengers.append(row)

        # ── genes, sorted by start: for "what's at this position?" ───
        self.genes, self.by_chrom = {}, {}
        for chrom in CHROMS:
            table = json.loads((ANNOTATION / "genes" / f"{chrom}.json").read_text())
            rows = [dict(zip(table, values)) | {"chrom": chrom} for values in zip(*table.values())]
            self.by_chrom[chrom] = sorted(rows, key=lambda g: g["start"])
            self.genes |= {g["name"]: g for g in rows}

        # ── centromeres, from the cytobands ("acen" bands) ───────────
        bands = json.loads((ANNOTATION / "cytobands.json").read_text())
        self.centromere = {}
        for chrom in CHROMS:
            b = bands[chrom]
            acen = [(s, e) for s, e, stain in zip(b["start"], b["end"], b["stain"]) if stain == "acen"]
            self.centromere[chrom] = (min(s for s, _ in acen), max(e for _, e in acen))

    def arm(self, name: str) -> tuple[str, int, int]:
        """ "17p" → ("chr17", 0, start of the centromere)."""
        chrom = f"chr{name[:-1]}"
        left, right = self.centromere[chrom]
        return (chrom, 0, left) if name[-1] == "p" else (chrom, right, LENGTH[chrom])

    def intron(self, gene: str, after_exon: int) -> tuple[str, int, int]:
        """The intron after exon n, counted along the gene: where fusions break."""
        g = self.genes[gene]
        exons = list(zip(g["exons"][::2], g["exons"][1::2]))
        introns = [(a[1], b[0]) for a, b in zip(exons, exons[1:])]
        if g["strand"] == "-":
            introns.reverse()
        return g["chrom"], *introns[after_exon - 1]

    def coding_length(self, gene: str) -> int:
        """Bases that code for protein."""
        g = self.genes[gene]
        return sum(max(0, min(b, g["cds"][1]) - max(a, g["cds"][0]))
                   for a, b in zip(g["exons"][::2], g["exons"][1::2]))

    def describe(self, chrom: str, pos: int) -> tuple[str, dict] | None:
        """What a change here would be called, and in which gene. None in a coding exon
        (there we'd need the protein change, so those only come from variants.tsv)."""
        near = None
        starts = [g["start"] for g in self.by_chrom[chrom]]
        for g in reversed(self.by_chrom[chrom][:bisect_right(starts, pos + 5000)]):
            if g["start"] < pos <= g["end"]:
                for a, b in zip(g["exons"][::2], g["exons"][1::2]):
                    if a < pos <= b:
                        if g["cds"] and g["cds"][0] < pos <= g["cds"][1]:
                            return None
                        first = not g["cds"] or (pos <= g["cds"][0]) == (g["strand"] == "+")
                        return ("5_prime_UTR_variant" if first else "3_prime_UTR_variant"), g
                return "intron_variant", g
            if near is None and g["start"] - 5000 < pos <= g["end"] + 5000:
                before = (pos <= g["start"]) == (g["strand"] == "+")
                near = ("upstream_gene_variant" if before else "downstream_gene_variant"), g
        return near or ("intergenic_variant", {})


# ═════════════════════════════════════════════════════════════════
#  3. Who: subjects and samples
# ═════════════════════════════════════════════════════════════════
def make_subjects(rng: random.Random) -> list[dict]:
    """48 subjects in a mixed order, so an ID says nothing about the cancer."""
    kinds = [(cancer, i) for cancer in CANCERS for i in range(PER_CANCER)]
    rng.shuffle(kinds)
    subjects, n_samples = [], 0
    for number, (cancer, i) in enumerate(kinds, start=1):
        msi = cancer == "CRC" and i < N_MSI
        serial = PER_CANCER - SERIAL_PER_CANCER <= i                # never the MSI ones
        days = [0, rng.randrange(60, 120, 5), rng.randrange(240, 420, 10)] if serial else [0]
        site = "primary" if rng.random() < (0.35 if cancer == "Melanoma" else 0.75) else "metastasis"
        samples = []
        for day, timepoint in zip(days, TIMEPOINTS):
            n_samples += 1
            samples.append({
                "id": f"SAMP-{n_samples:04d}", "day": day, "timepoint": timepoint, "site": site,
                "purity": round(rng.uniform(0.35, 0.9), 2),
            })
        subjects.append({
            "id": f"SUBJ-{number:04d}", "cancer": cancer, "msi": msi, "serial": serial,
            "sex": rng.choice(["XX", "XY"]), "samples": samples,
            "mutations": [], "cn": [], "svs": [],
        })
    return subjects


def pick_subjects(rng: random.Random, pool: list[dict], rate: float, already: set[str]) -> list[dict]:
    """Exactly rate × 16 subjects, none of them in `already`."""
    free = [s for s in pool if s["id"] not in already]
    return rng.sample(free, min(round(rate * PER_CANCER), len(free)))


# ═════════════════════════════════════════════════════════════════
#  4. Clones: a small tree per subject
# ═════════════════════════════════════════════════════════════════
#
#  Clone 0 is the founder, in (nearly) every cancer cell. 1 and 2 come
#  later, side by side or one inside the other:
#
#      root ─ 0 ─┬─ 1          or     root ─ 0 ─ 1 ─ 2
#                └─ 2
#
#  ccf[clone][sample] = the share of cancer cells that have it. A
#  clone's children can never add up to more than the clone itself.
#  In serial subjects clone 1 shrinks on treatment and clone 2 takes over.
# ─────────────────────────────────────────────────────────────────
def make_clones(rng: random.Random, subject: dict) -> None:
    n = len(subject["samples"])
    founder = [round(rng.uniform(0.96, 1.0), 3) for _ in range(n)]
    nested = not subject["serial"] and rng.random() < 0.5
    if subject["serial"]:
        one = [rng.uniform(0.60, 0.75), rng.uniform(0.25, 0.40), rng.uniform(0.02, 0.08)]
        two = [0.0, rng.uniform(0.10, 0.25), rng.uniform(0.70, 0.85)]
    else:
        one = [rng.uniform(0.40, 0.70)]
        two = [one[0] * rng.uniform(0.3, 0.6) if nested else rng.uniform(0.10, 0.25)]
    subject["parent"] = {"0": "root", "1": "0", "2": "1" if nested else "0"}
    subject["ccf"] = {"0": founder, "1": [round(x, 3) for x in one], "2": [round(x, 3) for x in two]}


# ═════════════════════════════════════════════════════════════════
#  5. What happened to each subject
# ═════════════════════════════════════════════════════════════════
def weighted(rng: random.Random, weights: dict):
    return rng.choices(list(weights), list(weights.values()))[0]


class Maker:
    """Adds drivers, copy number, fusions and passengers to the subjects."""

    def __init__(self, rng: random.Random, ref: Reference):
        self.rng, self.ref = rng, ref
        self.used = set()                          # random changes are used once each

    # ── one mutation, in one clone ───────────────────────────────
    def mutate(self, subject: dict, variant: dict, clone: str) -> None:
        site = (variant["chrom"], variant["pos"])
        if site not in {(m["chrom"], m["pos"]) for m in subject["mutations"]}:
            subject["mutations"].append(variant | {"clone": clone})

    def driver(self, subject: dict, gene: str, change: str, clone: str = "0") -> None:
        if change == "broken":
            pool = [v for v in self.ref.broken[gene] if (v["chrom"], v["pos"]) not in self.used]
            variant = self.rng.choice(pool or self.ref.broken[gene])
            self.used.add((variant["chrom"], variant["pos"]))
        else:
            variant = self.ref.hotspot[(gene, change)]
        self.mutate(subject, variant, clone)

    # ── fusions: a break in each gene's usual intron ─────────────
    def fusion(self, subject: dict, name: str) -> None:
        kind, *ends = {
            "EML4-ALK": ("INV", ("ALK", 19), ("EML4", 13)),        # both on 2p, facing each other
            "HIP1-ALK": ("BND", ("ALK", 19), ("HIP1", 28)),        # t(2;7)
            "AGK-BRAF": ("INV", ("BRAF", 7), ("AGK", 2)),          # both on 7q
        }[name]
        a, b = [(chrom, self.rng.randint(lo + 50, hi - 50))
                for chrom, lo, hi in (self.ref.intron(*end) for end in ends)]
        subject["svs"].append({"type": kind, "a": a, "b": b, "clone": "0"})

    # ── copy number: whole arms (some only in part), then one gene ─
    def arm_event(self, subject: dict, arm: str, kind: str) -> None:
        chrom, start, end = self.ref.arm(arm)
        if self.rng.random() < 0.3:                        # a break inside the arm: the outer part
            cut = self.rng.randint(start + (end - start) // 4, end - (end - start) // 4)
            start, end = (start, cut) if arm.endswith("p") else (cut, end)
        subject["cn"].append((chrom, start, end, kind))

    def focal_event(self, subject: dict, gene: str, kind: str) -> None:
        g = self.ref.genes[gene]
        left, right = self.rng.randint(50_000, 900_000), self.rng.randint(50_000, 900_000)
        start, end = max(10_000, g["start"] - left), g["end"] + right
        subject["cn"].append((g["chrom"], start, end, kind))
        subject["svs"].append({"type": "DEL" if kind == "homdel" else "DUP",
                               "a": (g["chrom"], start), "b": (g["chrom"], end), "clone": "0"})

    # ── the cancer's own events, group by group ──────────────────
    def add_cancer_events(self, subjects: list[dict], cancer: str) -> None:
        rules = CANCERS[cancer]
        pool = [s for s in subjects if s["cancer"] == cancer and not s["msi"]]
        for group in rules["drivers"]:
            taken: set[str] = set()                        # one per subject within a group
            for gene, rate, what in group:
                for s in pick_subjects(self.rng, pool, rate, taken):
                    taken.add(s["id"])
                    if isinstance(what, str):
                        self.fusion(s, what)
                        continue
                    late = gene in ("SMAD4", "NF1", "TP53") and self.rng.random() < 0.3
                    self.driver(s, gene, weighted(self.rng, what), "1" if late else "0")
                    if gene == "APC" and self.rng.random() < 0.5:     # often both copies
                        self.driver(s, gene, "broken")

        touched: dict[str, set[str]] = {}                  # an arm changes once per subject
        for arm, rate, kind in rules["arms"]:
            for s in pick_subjects(self.rng, pool, rate, touched.setdefault(arm, set())):
                touched[arm].add(s["id"])
                self.arm_event(s, arm, kind)
        for gene, rate, kind in rules["focal"]:
            for s in pick_subjects(self.rng, pool, rate, set()):
                self.focal_event(s, gene, kind)

    # ── passengers: coding ones from the table, the rest anywhere ─
    def kind_of_change(self, ref: str, alt: str) -> str:
        """ "C>T", "C>A" or "other". G>A is C>T seen from the other strand, so it counts as C>T."""
        if f"{ref}>{alt}" in ("C>T", "G>A"):
            return "C>T"
        return "C>A" if f"{ref}>{alt}" in ("C>A", "G>T") else "other"

    def add_passengers(self, subject: dict) -> None:
        rng, rules = self.rng, CANCERS[subject["cancer"]]
        n_coding, n_elsewhere = (MSI_CODING, MSI_ELSEWHERE) if subject["msi"] else (
            rules["coding"], rules["elsewhere"])
        n_coding = max(1, round(n_coding * rng.uniform(0.6, 1.4)))
        n_elsewhere = round(n_elsewhere * rng.uniform(0.6, 1.4))
        clones = {"0": 6, "1": 3, "2": 2}

        # ── coding: weighted by the changes this cancer makes, and by
        #    the gene's length (long genes are hit more, by chance alone) ─
        free = [v for v in self.ref.passengers if (v["chrom"], v["pos"]) not in self.used]
        for _ in range(min(n_coding, len(free))):
            weights = [rules["changes"][self.kind_of_change(v["ref"], v["alt"])] * self.ref.coding_length(v["gene"])
                       for v in free]
            variant = free.pop(rng.choices(range(len(free)), weights)[0])
            self.used.add((variant["chrom"], variant["pos"]))
            self.mutate(subject, variant, weighted(rng, clones))

        # ── elsewhere: an invented position. We don't look up the base
        #    there, so REF is "N", which VCF allows ────────────────
        while n_elsewhere:
            chrom = rng.choices(CHROMS, [LENGTH[c] for c in CHROMS])[0]
            pos = rng.randint(100_000, LENGTH[chrom] - 100_000)
            left, right = self.ref.centromere[chrom]
            found = None if left < pos < right else self.ref.describe(chrom, pos)
            if found is None:
                continue
            consequence, gene = found
            self.mutate(subject, {
                "gene": gene.get("name", ""), "chrom": chrom, "pos": pos, "ref": "N", "alt": rng.choice("ACGT"),
                "consequence": consequence, "impact": "MODIFIER",
                "gene_id": gene.get("id", "").split(".")[0], "transcript": gene.get("transcript", "").split(".")[0],
                "hgvsp": "", "protein_position": "",
            }, weighted(rng, clones))
            n_elsewhere -= 1

        # ── small copy-number events and rearrangements, anywhere ──
        for _ in range(rng.randint(0, 1) if subject["msi"] else rng.randint(1, 5)):
            chrom = rng.choice(CHROMS)
            size = int(10 ** rng.uniform(4.8, 7))
            start = rng.randint(100_000, LENGTH[chrom] - size - 100_000)
            kind = rng.choice(["gain", "loss"])
            subject["cn"].append((chrom, start, start + size, kind))
            subject["svs"].append({"type": "DUP" if kind == "gain" else "DEL", "a": (chrom, start),
                                   "b": (chrom, start + size), "clone": "0"})
        for _ in range(rng.randint(0, 2) if subject["msi"] else rng.randint(1, 6)):
            chrom = rng.choice(CHROMS)
            a = (chrom, rng.randint(100_000, LENGTH[chrom] - 100_000))
            if rng.random() < 0.35:
                other = rng.choice([c for c in CHROMS if c != chrom])
                b, kind = (other, rng.randint(100_000, LENGTH[other] - 100_000)), "BND"
            else:
                size = int(10 ** rng.uniform(3.5, 7.5))
                b, kind = (chrom, min(a[1] + size, LENGTH[chrom] - 50_000)), rng.choice(["INV", "DEL", "DUP"])
            subject["svs"].append({"type": kind, "a": a, "b": b, "clone": weighted(rng, clones)})


# ═════════════════════════════════════════════════════════════════
#  6. Copy number: a list of events → segments
# ═════════════════════════════════════════════════════════════════
#
#  Each piece of a chromosome has two numbers: copies of the MAJOR
#  allele and of the MINOR one. Normal is 1 + 1.
#
#      gain    major + 1             loss     minor = 0
#      amp     major + 6             homdel   both 0
#      loh     2 + 0: two copies, both from the same parent
# ─────────────────────────────────────────────────────────────────
def change_copies(major: int, minor: int, kind: str) -> tuple[int, int]:
    if major == 0:                                   # nothing left to change
        return 0, 0
    return {"gain": (major + 1, minor), "amp": (major + 6, minor), "loss": (major, 0),
            "loh": (2, 0), "homdel": (0, 0)}[kind]


def segments(subject: dict, chrom: str) -> list[tuple[int, int, int, int]]:
    """[(start, end, major, minor)] along one chromosome, neighbours merged."""
    events = [e for e in subject["cn"] if e[0] == chrom]
    cuts = sorted({10_000, LENGTH[chrom] - 10_000,
                   *[min(max(x, 10_000), LENGTH[chrom] - 10_000) for _, s, e, _ in events for x in (s, e)]})
    out = []
    for start, end in zip(cuts, cuts[1:]):
        copies = (1, 1)
        for _, s, e, kind in events:
            if s <= start and end <= e or (s < end and e > start):
                copies = change_copies(*copies, kind)
        if out and out[-1][2:] == copies:
            out[-1] = (out[-1][0], end, *copies)
        else:
            out.append((start, end, *copies))
    return out


def copies_at(subject: dict, chrom: str, pos: int) -> tuple[int, int]:
    for start, end, major, minor in subject["segments"][chrom]:
        if start < pos <= end:
            return major, minor
    return 1, 1


# ═════════════════════════════════════════════════════════════════
#  7. Reads: what a sequencer would count for one mutation
# ═════════════════════════════════════════════════════════════════
def count_reads(rng: random.Random, subject: dict, mutation: dict, i: int) -> tuple[int, int]:
    """(reference reads, mutant reads) in sample i."""
    purity = subject["samples"][i]["purity"]
    ccf = subject["ccf"][mutation["clone"]][i]
    major, minor = copies_at(subject, mutation["chrom"], mutation["pos"])
    total = major + minor
    # an early mutation is on every copy of a duplicated allele
    copies = major if mutation["clone"] == "0" and mutation["early"] else min(1, major)
    vaf = purity * ccf * copies / (purity * total + (1 - purity) * 2)
    depth = max(30, round(rng.gauss(110, 18)))
    alt = sum(rng.random() < vaf for _ in range(depth))
    return depth - alt, alt


# ═════════════════════════════════════════════════════════════════
#  8. Writing the inputs, as the callers would
# ═════════════════════════════════════════════════════════════════
def write(path: Path, lines: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n")


CONTIGS = [f"##contig=<ID={c},length={LENGTH[c]}>" for c in CHROMS]
CSQ = ["Allele", "Consequence", "IMPACT", "SYMBOL", "Gene", "Feature", "BIOTYPE", "CANONICAL", "HGVSp",
       "Protein_position"]


def in_order(chrom: str, pos: int) -> tuple[int, int]:
    return CHROMS.index(chrom), pos


# ── Mutations: a VEP-annotated VCF ───────────────────────────────
def write_mutations(path: Path, sample: str, subject: dict, i: int) -> None:
    lines = ["##fileformat=VCFv4.2", "##source=GenVisNX_demo (made up)", *CONTIGS,
             '##INFO=<ID=CSQ,Number=.,Type=String,Description="Consequence annotations from Ensembl VEP. '
             f'Format: {"|".join(CSQ)}">',
             '##FORMAT=<ID=GT,Number=1,Type=String,Description="Genotype">',
             '##FORMAT=<ID=AD,Number=R,Type=Integer,Description="Reads with the ref and alt alleles">',
             "\t".join(["#CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT", sample])]
    for m in sorted(subject["mutations"], key=lambda m: in_order(m["chrom"], m["pos"])):
        ref_reads, alt_reads = m["reads"][i]
        if alt_reads < 3:                                  # too few reads: a caller wouldn't report it
            continue
        ref, alt = m["ref"], m["alt"]
        allele = (alt[1:] or "-") if ref[0] == alt[0] else alt       # VEP drops a shared first base
        csq = "|".join([allele, m["consequence"], m["impact"], m["gene"], m["gene_id"], m["transcript"],
                        "protein_coding" if m["gene"] else "", "YES" if m["gene"] else "", m["hgvsp"],
                        m["protein_position"]])
        lines.append("\t".join([m["chrom"], str(m["pos"]), ".", ref, alt, ".", "PASS", f"CSQ={csq}", "GT:AD",
                                f"0/1:{ref_reads},{alt_reads}"]))
    write(path, lines)


# ── Copy number: DRAGEN's cnv.vcf, and CNVkit's call.cns ─────────
def level(major: int, minor: int, purity: float, rng: random.Random) -> float:
    """Depth over normal depth: 1 = two copies. Normal cells pull it towards 1."""
    return max(0.02, (purity * (major + minor) + (1 - purity) * 2) / 2 * rng.gauss(1, 0.01))


def write_dragen_cn(path: Path, sample: dict, subject: dict, rng: random.Random) -> None:
    lines = ["##fileformat=VCFv4.2", f"##EstimatedTumorPurity={sample['purity']:.6f}", "##source=DRAGEN_CNV",
             *CONTIGS, "\t".join(["#CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT", "TUMOUR"])]
    for chrom in CHROMS:
        for start, end, major, minor in subject["segments"][chrom]:
            total = major + minor
            name, alt = (("REF", ".") if (major, minor) == (1, 1) else ("CNLOH", "<CNV>") if total == 2
                         else ("GAIN", "<DUP>") if total > 2 else ("LOSS", "<DEL>"))
            pos = start if alt != "." else start + 1       # a symbolic allele has one base before it
            lines.append("\t".join([
                chrom, str(pos), f"DRAGEN:{name}:{chrom}:{start + 1}-{end}", "N", alt, "100", "PASS",
                f"END={end};REFLEN={end - start}", "GT:CN:MCN:SM:BC",
                f"./.:{total}:{minor}:{level(major, minor, sample['purity'], rng):.6f}:{(end - start) // 1000}"]))
    write(path, lines)


def write_cnvkit_cn(path: Path, sample: dict, subject: dict, rng: random.Random) -> None:
    lines = ["\t".join(["chromosome", "start", "end", "gene", "log2", "cn", "depth", "probes", "weight"])]
    for chrom in CHROMS:
        rows = subject["segments"][chrom]
        # another caller never puts a break at quite the same base
        cuts = [rows[0][0], *[b[0] + rng.randint(-5, 5) * 1000 for b in rows[1:]], rows[-1][1]]
        for (start, end), (_, _, major, minor) in zip(zip(cuts, cuts[1:]), rows):
            if end <= start:
                continue
            log2 = math.log2(level(major, minor, sample["purity"], rng))
            lines.append("\t".join([chrom, str(start), str(end), "-", f"{log2:.4f}", str(major + minor),
                                    "100", str(max(1, (end - start) // 5000)), "50"]))
    write(path, lines)


# ── Structural variants: a DRAGEN / Manta tumour-normal VCF ──────
def write_svs(path: Path, sample: str, subject: dict, i: int) -> None:
    rows = []
    for n, sv in enumerate(subject["svs"]):
        pairs, splits = sv["reads"][i]
        if pairs + splits < 4:
            continue
        (chrom_a, a), (chrom_b, b) = sv["a"], sv["b"]
        reads = ["PR:SR", "40,0:35,0", f"40,{pairs}:35,{splits}"]
        if sv["type"] == "BND":                            # one record per side, each naming the other
            ids = [f"MantaBND:{n}:0", f"MantaBND:{n}:1"]
            rows.append([chrom_a, a, ids[0], f"N[{chrom_b}:{b}[", f"SVTYPE=BND;MATEID={ids[1]}", *reads])
            rows.append([chrom_b, b, ids[1], f"]{chrom_a}:{a}]N", f"SVTYPE=BND;MATEID={ids[0]}", *reads])
        else:
            length = (a - b) if sv["type"] == "DEL" else (b - a)
            rows.append([chrom_a, a, f"Manta{sv['type']}:{n}", f"<{sv['type']}>",
                         f"END={b};SVTYPE={sv['type']};SVLEN={length}", *reads])
    lines = ["##fileformat=VCFv4.2", "##source=GenVisNX_demo (made up)", *CONTIGS,
             '##INFO=<ID=SVTYPE,Number=1,Type=String,Description="Type of structural variant">',
             '##INFO=<ID=END,Number=1,Type=Integer,Description="End position">',
             '##INFO=<ID=MATEID,Number=.,Type=String,Description="ID of mate breakend">',
             "\t".join(["#CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT",
                        f"{sample}_normal", sample])]
    for chrom, pos, name, alt, info, *reads in sorted(rows, key=lambda r: in_order(r[0], r[1])):
        lines.append("\t".join([chrom, str(pos), name, "N", alt, ".", "PASS", info, *reads]))
    write(path, lines)


# ── Clones: PyClone-VI's input and PhyClone's folder ─────────────
def newick(parent: dict[str, str], node: str = "root") -> str:
    """{"0": "root", "1": "0"} → "((1)0)root" """
    children = [newick(parent, child) for child, up in parent.items() if up == node]
    return f"({','.join(children)}){node}" if children else node


def write_clones(folder: Path, reads_path: Path, subject: dict) -> None:
    samples, ccf, parent = subject["samples"], subject["ccf"], subject["parent"]

    def own_share(clone: str, i: int) -> float:
        """A clone's cells that are in none of its children."""
        whole = 1.0 if clone == "root" else ccf[clone][i]
        return round(whole - sum(ccf[c][i] for c, up in parent.items() if up == clone), 4)

    rows = {"mutations": [], "clusters": [], "reads": []}
    for m in sorted(subject["mutations"], key=lambda m: in_order(m["chrom"], m["pos"])):
        major, minor = copies_at(subject, m["chrom"], m["pos"])
        name = f"{m['chrom']}:{m['pos']}:{m['ref']}:{m['alt']}"
        for i, s in enumerate(samples):
            f = ccf[m["clone"]][i]
            rows["mutations"].append([name, m["clone"], m["clone"], s["id"], f, own_share(m["clone"], i)])
            rows["clusters"].append([name, s["id"], m["clone"], f, 0.02, 0.97])
            rows["reads"].append([name, s["id"], *m["reads"][i], major, minor, 2, s["purity"]])

    def table(path: Path, header: str, body: list[list]) -> None:
        write(path, ["\t".join(header.split()), *["\t".join(map(str, row)) for row in body]])

    table(folder / "mutations.tsv", "mutation_id clone_id cluster_id sample_id ccf clonal_prev", rows["mutations"])
    table(folder / "pyclone.clusters.tsv", "mutation_id sample_id cluster_id cellular_prevalence "
          "cellular_prevalence_std cluster_assignment_prob", rows["clusters"])
    table(folder / "prevalence.tsv", "sample_id clone_id ccf clonal_prev",
          [[s["id"], c, 1.0 if c == "root" else ccf[c][i], own_share(c, i)]
           for i, s in enumerate(samples) for c in ["root", *ccf]])
    table(reads_path, "mutation_id sample_id ref_counts alt_counts major_cn minor_cn normal_cn tumour_content",
          rows["reads"])
    write(folder / "tree.nwk", [newick(parent) + ";"])
    (folder / ".complete").touch()


# ═════════════════════════════════════════════════════════════════
#  9. Putting it together
# ═════════════════════════════════════════════════════════════════
def make_inputs(out: Path) -> None:
    """Invent the cohort and write every input file into `out`."""
    rng = random.Random(SEED)
    ref = Reference()
    subjects = make_subjects(rng)
    maker = Maker(rng, ref)

    # ── a. What happened ─────────────────────────────────────────
    for s in subjects:
        make_clones(rng, s)
    for cancer in CANCERS:
        maker.add_cancer_events(subjects, cancer)
    for s in subjects:
        if s["msi"]:
            for gene, change in MSI_DRIVERS:
                maker.driver(s, gene, change)
        drivers = {m["gene"] for m in s["mutations"]}
        if s["serial"]:
            for had, (gene, change) in RESISTANCE.items():
                if had in drivers and (gene == had or gene not in drivers):
                    maker.driver(s, gene, change, "2")
        maker.add_passengers(s)

    # ── b. What a sequencer sees of it ───────────────────────────
    for s in subjects:
        s["segments"] = {chrom: segments(s, chrom) for chrom in CHROMS}
        #   a mutation can't sit where both copies are gone
        s["mutations"] = [m for m in s["mutations"] if sum(copies_at(s, m["chrom"], m["pos"])) > 0]
        for m in s["mutations"]:
            m["early"] = rng.random() < 0.7
            m["reads"] = [count_reads(rng, s, m, i) for i in range(len(s["samples"]))]
        for sv in s["svs"]:
            share = [sample["purity"] * s["ccf"][sv["clone"]][i] / 2 for i, sample in enumerate(s["samples"])]
            sv["reads"] = [(round(40 * x * rng.uniform(0.7, 1.3)), round(35 * x * rng.uniform(0.7, 1.3)))
                           for x in share]

    # ── c. One file per sample and tool. Not everyone has everything
    #       (as in a real study): CNVkit ran on half the subjects, and a
    #       few have no SV calls or no clones ─────────────────────
    if out.exists():
        shutil.rmtree(out)
    sheet = ["subject_id,sample_id,cancer_type,msi_status,tissue,timepoint,day,sex,purity"]
    header = "sample_id,caller,file"
    mut, cn, sv_rows, clonal = [header], [header], [header], ["subject_id,dir,input"]
    for number, s in enumerate(subjects):
        msi_status = "" if s["cancer"] != "CRC" else "MSI-H" if s["msi"] else "MSS"
        for i, sample in enumerate(s["samples"]):
            name = sample["id"]
            sheet.append(",".join(map(str, [s["id"], name, s["cancer"], msi_status, sample["site"],
                                            sample["timepoint"], sample["day"], s["sex"], sample["purity"]])))
            write_mutations(out / "mut" / f"{name}.vep.vcf", name, s, i)
            mut.append(f"{name},vep,mut/{name}.vep.vcf")
            write_dragen_cn(out / "cn" / f"{name}.cnv.vcf", sample, s, rng)
            cn.append(f"{name},dragen,cn/{name}.cnv.vcf")
            if number % 2 == 0:
                write_cnvkit_cn(out / "cn" / f"{name}.call.cns", sample, s, rng)
                cn.append(f"{name},cnvkit,cn/{name}.call.cns")
            if number % 12 != 5:
                write_svs(out / "sv" / f"{name}.sv.vcf", name, s, i)
                sv_rows.append(f"{name},manta,sv/{name}.sv.vcf")
        if s["serial"] or number % 8 != 3:
            write_clones(out / "clonal" / s["id"], out / "clonal" / "inputs" / f"{s['id']}.tsv", s)
            clonal.append(f"{s['id']},clonal/{s['id']},clonal/inputs/{s['id']}.tsv")
    write(out / "cohort.csv", sheet)
    for name, rows in [("mut", mut), ("cn", cn), ("sv", sv_rows), ("clonal", clonal)]:
        write(out / f"{name}-manifest.csv", rows)


def build(inputs: Path, built: Path) -> None:
    """Run the genvisnx-* tools on the inputs, as you would on your own."""
    def at(name: str) -> str:
        return str(inputs / name)

    chroms = ["--chroms", ",".join(CHROMS)]
    for old in ("cn", "mut", "clonal"):                    # nothing left over from last time
        shutil.rmtree(built / old, ignore_errors=True)
    mut_bundle.main([at("mut-manifest.csv"), "-o", str(built / "mut"), *chroms, "--tile-mb", "250"])
    cn_bundle.main([at("cohort.csv"), at("cn-manifest.csv"), "--name", NAME, "--synthetic",
                    "-o", str(built / "cn"), *chroms])
    sv_bundle.main([at("sv-manifest.csv"), "-o", str(built / "sv.json"), *chroms])
    clonal_bundle.main([at("cohort.csv"), at("clonal-manifest.csv"), "--mut", str(built / "mut"),
                        "--synthetic", "-o", str(built / "clonal")])
    cohort.main([at("cohort.csv"), "--module", f"cn={at('cn-manifest.csv')}",
                 "--module", f"mut={at('mut-manifest.csv')}", "--module", f"sv={at('sv-manifest.csv')}",
                 "--module", f"clonal={built / 'clonal' / 'samples.csv'}",
                 "--name", NAME, "--synthetic", "-o", str(built / "cohort.json")])


def build_quietly(inputs: Path, built: Path) -> None:
    """build(), without the tools' messages (for the test)."""
    with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
        build(inputs, built)


if __name__ == "__main__":
    make_inputs(INPUTS)
    build(INPUTS, BUILT)

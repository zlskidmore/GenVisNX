"""
═══════════════════════════════════════════════════════════════════
 make_demo.py · A synthetic cohort for the copy-number portal
═══════════════════════════════════════════════════════════════════

 WHAT IT MAKES
   Fake copy-number calls for a 500-sample cohort, from two fake
   "callers", then the cohort recurrence the page draws:

     web/cn-portal/data/demo/manifest.json            who, which callers, N
     web/cn-portal/data/demo/recurrence/cnvkit.json   gain/loss counts
     web/cn-portal/data/demo/recurrence/dragen.json
     web/cn-portal/data/demo/calls/<caller>/<chrom>.json
                                                      every original call, for the
                                                      "which samples?" panel
     web/cn-portal/data/demo/samples/<caller>/<chrom>/<sample>.json
                                                      ONE sample's log2 bins + segments,
                                                      for the evidence panel. Big, so
                                                      NOT committed (see BINS below)

   …and the inputs for the app's home page (who the samples are):

     web/data/demo/cohort.csv        the sample sheet: subject, class,
                                     tissue, timepoint, sex
     web/data/demo/cn-manifest.tsv   which samples each caller profiled

   The engine joins those two into web/data/demo/cohort.json (see
   web/data/demo/README.md for the command).

   NOTHING here is real data. The events are planted so the plot
   has a story to find (see PLANTED below).

 WHY IT'S PLAIN PYTHON (no Polars)
   It runs with the python3 already on your Mac, so you can view the
   page before `uv` is set up:

       python3 web/cn-portal/demo/make_demo.py                  (bins for chr7)
       python3 web/cn-portal/demo/make_demo.py --bins chr7,chr9  (more chromosomes)
       python3 web/cn-portal/demo/make_demo.py --bins all        (~750 MB, ~1 min)

   The real, tested version of the counting lives in the engine
   (branch cn/exact-recurrence). This file does the same steps in the
   simplest possible way, and checks itself by brute force at the end.

 THE COUNTING, IN FOUR STEPS (same as the plan, §2)
   1. keep calls that count (passed filter, gain or loss)
   2. per sample + chromosome + direction: merge overlapping calls
   3. +1 at each start, −1 at each end
   4. sort positions, running total → count over [pos, next_pos)
      Every position where something starts or ends is kept, even if
      the count doesn't change there (so the samples inside any
      interval never change).

 COORDINATES: zero-based, half-open [start, end), like the engine.
═══════════════════════════════════════════════════════════════════
"""

import argparse
import json
import math
import random
import statistics
from collections import defaultdict
from pathlib import Path

# ─────────────────────────────────────────────────────────────────
#  Settings
# ─────────────────────────────────────────────────────────────────
SEED = 42                 # same seed → same "random" cohort every time
N_SAMPLES = 500
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "demo"
# the home page's inputs live one level up, beside every module
COHORT_DIR = Path(__file__).resolve().parents[2] / "data" / "demo"

MB = 1_000_000

# ── BINS: the per-sample log2 evidence ───────────────────────────
#   One file per caller × chromosome × sample is a lot of files, so by
#   default only chr7 (the 7q example) gets them. They go in a folder
#   that is gitignored: regenerate them, don't commit them.
BIN_SIZE = 100_000          # 100 kb bins, roughly CNVkit's resolution
DEFAULT_BIN_CHROMS = ["chr7"]

# GRCh38 chromosome lengths (bp), in plotting order
CHROM_LENGTHS = {
    "chr1": 248956422, "chr2": 242193529, "chr3": 198295559, "chr4": 190214555,
    "chr5": 181538259, "chr6": 170805979, "chr7": 159345973, "chr8": 145138636,
    "chr9": 138394717, "chr10": 133797422, "chr11": 135086622, "chr12": 133275309,
    "chr13": 114364328, "chr14": 107043718, "chr15": 101991189, "chr16": 90338345,
    "chr17": 83257441, "chr18": 80373285, "chr19": 58617616, "chr20": 64444167,
    "chr21": 46709983, "chr22": 50818468, "chrX": 156040895, "chrY": 57227415,
}

# Rough centromere positions (Mb), so "arm-level" events look plausible
CENTROMERE_MB = {
    "chr1": 123.4, "chr7": 60.1, "chr8": 45.2, "chr9": 43.0,
    "chr10": 39.8, "chr13": 17.7, "chr17": 24.7,
}

# ─────────────────────────────────────────────────────────────────
#  PLANTED: the recurrent events the plot should reveal
#
#   (direction, chrom, start_mb, end_mb, fraction of samples, jitter_mb)
#   jitter_mb lets each sample's breakpoints wander, so a peak is made
#   of many slightly different calls, as it would be in real data.
#
#   FRACTION can be one number (the same in every class) or a dict
#   {class: fraction}. Different classes carry different events, so
#   filtering the cohort on the home page visibly changes the CN plot:
#
#        Subtype A   8q gain + 17p loss
#        Subtype B   chr7 gain + chr10 loss
#        Subtype C   quieter, but more 9p21 loss
# ─────────────────────────────────────────────────────────────────
CLASSES = ["Subtype A", "Subtype B", "Subtype C"]
CLASS_WEIGHTS = [0.40, 0.30, 0.30]          # share of subjects in each class

A, B, C = CLASSES
PLANTED = [
    ("gain", "chr8",  45.2, 145.1, {A: 0.70, B: 0.20, C: 0.15},  4.0),   # 8q gain
    ("loss", "chr17",  0.0,  24.7, {A: 0.55, B: 0.20, C: 0.15},  2.0),   # 17p loss
    ("gain", "chr7",   0.0, 159.3, {A: 0.10, B: 0.50, C: 0.10},  0.0),   # whole chr7 gain
    ("gain", "chr1", 123.4, 248.9, 0.24,                         3.0),   # 1q gain
    ("loss", "chr13", 17.7,  90.0, 0.18,                        10.0),   # 13q loss, varied ends
    ("loss", "chr10",  0.0, 133.7, {A: 0.05, B: 0.35, C: 0.05},  0.0),   # whole chr10 loss
]

# Focal events: a short shared core, each sample's call extends a
# random amount past it (some broad, some tight).
#   (direction, chrom, core_start_mb, core_end_mb, fraction)
FOCAL = [
    ("loss", "chr9",  21.90, 22.00, {A: 0.10, B: 0.25, C: 0.30}),  # 9p21 (CDKN2A region)
    ("loss", "chr7", 140.20, 140.60, 0.18),       # 7q focal loss (the brief's example)
    ("gain", "chr12", 68.80, 69.40, 0.08),        # 12q15 amplification
]


def fraction_for(frac, classification):
    """A planted event's fraction for one class (a number means every class)."""
    return frac[classification] if isinstance(frac, dict) else frac


# ═════════════════════════════════════════════════════════════════
#  0. Who the samples are: subjects, classes, tissue, timepoint, sex
# ═════════════════════════════════════════════════════════════════
#
#   Most subjects give one sample at diagnosis. About 1 in 5 samples
#   is a RELAPSE sample from the subject just before it, so some
#   subjects have two samples. Both samples share the subject's class
#   and sex. (Their events are drawn independently, which real paired
#   samples wouldn't be. Good enough for a demo.)
#
#   It has its OWN random generator, so adding columns here never
#   changes the copy-number calls drawn later.
# ─────────────────────────────────────────────────────────────────
RELAPSE_RATE = 0.20


def make_cohort(samples):
    """sample_id → {subject_id, classification, tissue, timepoint, sex}"""
    rng = random.Random(f"{SEED}/cohort")
    cohort = {}
    subject = None                     # the current subject's details
    n_subjects = 0

    for sample in samples:
        is_relapse = subject is not None and subject["n"] == 1 and rng.random() < RELAPSE_RATE
        if is_relapse:
            # ── second sample from the previous subject ──────────
            subject["n"] += 1
            tissue = "metastasis" if rng.random() < 0.4 else "primary"
            timepoint = "relapse"
        else:
            # ── a new subject ────────────────────────────────────
            n_subjects += 1
            subject = {
                "id": f"P{n_subjects:03d}",
                "class": rng.choices(CLASSES, weights=CLASS_WEIGHTS)[0],
                "sex": rng.choice(["XX", "XY"]),
                "n": 1,
            }
            tissue = "metastasis" if rng.random() < 0.1 else "primary"
            timepoint = "diagnosis"

        cohort[sample] = {
            "subject_id": subject["id"],
            "classification": subject["class"],
            "tissue": tissue,
            "timepoint": timepoint,
            "sex": subject["sex"],
        }
    return cohort


# ═════════════════════════════════════════════════════════════════
#  1. Make one caller's calls
# ═════════════════════════════════════════════════════════════════
def clamp(chrom, pos):
    return max(0, min(CHROM_LENGTHS[chrom], int(pos)))


def make_truth(rng, samples, cohort):
    """The 'true' events in each sample, before any caller sees them.

    Every sample draws the same random numbers in the same order,
    whatever its class; only the fraction compared against changes.
    """
    truth = defaultdict(list)              # sample_id → [(dir, chrom, start, end)]

    for sample in samples:
        classification = cohort[sample]["classification"]

        # ── a. ~3% of samples are completely quiet (no events) ──
        if rng.random() < 0.03:
            continue

        # ── b. planted arm / chromosome events ─────────────────
        for direction, chrom, s_mb, e_mb, frac, jitter in PLANTED:
            if rng.random() < fraction_for(frac, classification):
                start = clamp(chrom, (s_mb + rng.uniform(-jitter, jitter)) * MB) if s_mb > 0 else 0
                end = clamp(chrom, (e_mb + rng.uniform(-jitter, jitter)) * MB)
                truth[sample].append((direction, chrom, start, end))

        # ── c. focal events with varied extent ─────────────────
        for direction, chrom, core_s, core_e, frac in FOCAL:
            if rng.random() < fraction_for(frac, classification):
                # most calls are tight; some are broad (log-uniform spread)
                left = 10 ** rng.uniform(-1.3, 1.3) * MB
                right = 10 ** rng.uniform(-1.3, 1.3) * MB
                truth[sample].append((direction, chrom,
                                      clamp(chrom, core_s * MB - left),
                                      clamp(chrom, core_e * MB + right)))

        # ── d. random "passenger" events anywhere ──────────────
        for _ in range(rng.randint(2, 12)):
            chrom = rng.choice(list(CHROM_LENGTHS)[:23])          # skip chrY
            length = 10 ** rng.uniform(5, 7.7)                    # 100 kb – 50 Mb
            start = rng.uniform(0, CHROM_LENGTHS[chrom] - length)
            truth[sample].append((rng.choice(["gain", "loss"]), chrom,
                                  clamp(chrom, start), clamp(chrom, start + length)))
    return samples, truth


def caller_view(rng, samples, truth, n_failed, miss_rate, jitter_kb, filtered_rate):
    """What one caller reports: some samples fail, some events are missed,
    breakpoints move a little, and some calls are filtered."""
    failed = set(rng.sample(samples, n_failed))
    calls = []
    for sample in samples:
        if sample in failed:
            continue
        for direction, chrom, start, end in truth.get(sample, []):
            if rng.random() < miss_rate:
                continue
            j = jitter_kb * 1000
            s = clamp(chrom, start + rng.uniform(-j, j))
            e = clamp(chrom, end + rng.uniform(-j, j))
            if e <= s:
                continue
            flt = "lowQual" if rng.random() < filtered_rate else "PASS"
            calls.append({"sample_id": sample, "chrom": chrom, "start": s, "end": e,
                          "direction": direction, "filter": flt})
    profiled = [s for s in samples if s not in failed]
    return profiled, sorted(failed), calls


# ═════════════════════════════════════════════════════════════════
#  2. Count: union per sample, then sweep
# ═════════════════════════════════════════════════════════════════
def union_intervals(intervals):
    """[(10,40), (29,35), (60,70)] → [(10,40), (60,70)]   (overlaps merged)"""
    merged = []
    for start, end in sorted(intervals):
        if merged and start <= merged[-1][1]:          # overlaps (or touches) the last one
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return [tuple(m) for m in merged]


def recurrence(calls):
    """chrom → {start:[], end:[], gain:[], loss:[]} with every boundary kept."""
    # ── 1. only calls that count ────────────────────────────────
    counted = [c for c in calls if c["filter"] == "PASS" and c["direction"] in ("gain", "loss")]

    # ── 2. union per (sample, chrom, direction) ─────────────────
    groups = defaultdict(list)
    for c in counted:
        groups[(c["sample_id"], c["chrom"], c["direction"])].append((c["start"], c["end"]))

    # ── 3. +1 / −1 events, per chromosome ───────────────────────
    deltas = defaultdict(lambda: defaultdict(lambda: [0, 0]))   # chrom → pos → [Δgain, Δloss]
    for (sample, chrom, direction), intervals in groups.items():
        k = 0 if direction == "gain" else 1
        for start, end in union_intervals(intervals):
            deltas[chrom][start][k] += 1
            deltas[chrom][end][k] -= 1        # a net 0 still creates the boundary

    # ── 4. sorted running totals ────────────────────────────────
    out = {}
    for chrom in CHROM_LENGTHS:
        if chrom not in deltas:
            continue
        positions = sorted(deltas[chrom])
        cols = {"start": [], "end": [], "gain": [], "loss": []}
        gain = loss = 0
        for pos, next_pos in zip(positions, positions[1:]):
            gain += deltas[chrom][pos][0]
            loss += deltas[chrom][pos][1]
            if gain == 0 and loss == 0:
                continue                       # nothing here; the page treats gaps as 0
            cols["start"].append(pos)
            cols["end"].append(next_pos)
            cols["gain"].append(gain)
            cols["loss"].append(loss)
        out[chrom] = cols
    return out, groups


# ═════════════════════════════════════════════════════════════════
#  3. Self-check: sweep vs brute force at random positions
# ═════════════════════════════════════════════════════════════════
def brute_force(groups, chrom, pos, direction):
    """Distinct samples with a counted call covering pos. Slow but obviously right."""
    return {sample for (sample, c, d), ivs in groups.items()
            if c == chrom and d == direction and any(s <= pos < e for s, e in ivs)}


def lookup(cols, pos, key):
    for s, e, n in zip(cols["start"], cols["end"], cols[key]):
        if s <= pos < e:
            return n
    return 0


def self_check(rng, rec, groups, n_checks=300):
    chroms = list(rec)
    for _ in range(n_checks):
        chrom = rng.choice(chroms)
        cols = rec[chrom]
        # half the time test exactly at a boundary (where off-by-one bugs live)
        pos = rng.choice(cols["start"]) if rng.random() < 0.5 else rng.randrange(CHROM_LENGTHS[chrom])
        for direction in ("gain", "loss"):
            expected = len(brute_force(groups, chrom, pos, direction))
            got = lookup(cols, pos, direction)
            assert got == expected, f"{chrom}:{pos} {direction}: sweep={got} brute={expected}"


# ═════════════════════════════════════════════════════════════════
#  3b. One sample's log2 evidence: bins and segments
# ═════════════════════════════════════════════════════════════════
#
#   A real caller measures read depth in small bins along the genome,
#   divides by a reference, and takes log2:
#
#       log2 ratio = log2( observed depth / expected depth )
#                    0 → normal,  > 0 → more copies,  < 0 → fewer
#
#   It then SEGMENTS: finds stretches where the bins share one level,
#   and reports each stretch's mean. Gains and losses are segments far
#   enough from 0.
#
#   Here we go backwards: start from the caller's calls, build the copy
#   number they imply, and add noise.
#
#      calls ──► copy number per stretch ──► true log2 ──► + noise = bins
#                                                     └──► mean of bins = segments
#
#   Tumour purity matters: a sample that's 40% tumour shows only 40% of
#   the change, so the same loss looks shallower than in a pure sample.
# ─────────────────────────────────────────────────────────────────
def purity_of(sample):
    """Each sample's tumour fraction, the same for every caller."""
    return random.Random(f"{SEED}/purity/{sample}").uniform(0.35, 0.9)


def log2_ratio(copies, purity):
    """Expected log2 ratio for `copies` in a tumour of this purity (normal = 2)."""
    mixed = purity * copies + (1 - purity) * 2          # tumour + normal cells
    return math.log2(max(mixed, 0.01) / 2)              # 0 copies at 100% → avoid log2(0)


def sample_profile(sample_calls):
    """Copy number in stretches, from this sample's calls on ONE chromosome.

    Each call moves the copy number by one (gain +1, loss −1). A FILTERED
    call is drawn as a weak, subclonal change (±0.3), which is often why
    a caller filters it: the signal is there but faint.

    OVERLAPPING CALLS IN OPPOSITE DIRECTIONS
      The demo's random events can overlap, e.g. a whole-chr7 gain with a
      focal 7q loss inside it. Simply adding them (+1 −1 = 2 copies) would
      make the focal loss invisible, under a call that says "loss". So in
      each stretch the SHORTEST covering call sets the direction (a focal
      event shows against its broad background), and only calls in that
      direction move the copy number.

    Returns [(start, end, copies), ...] covering only the called stretches;
    anything else is 2.
    """
    edges = sorted({p for c in sample_calls for p in (c["start"], c["end"])})
    pieces = []
    for start, end in zip(edges, edges[1:]):
        covering = [c for c in sample_calls if c["start"] <= start and end <= c["end"]]
        copies = 2.0
        if covering:
            shortest = min(covering, key=lambda c: c["end"] - c["start"])
            sign = 1 if shortest["direction"] == "gain" else -1
            for c in covering:
                if c["direction"] == shortest["direction"]:
                    copies += sign * (1.0 if c["filter"] == "PASS" else 0.3)
        pieces.append((start, end, max(0.0, copies)))
    return pieces


def write_sample_evidence(caller_id, chrom, sample, sample_calls, purity, noise):
    """Bins + segments for one sample on one chromosome, as columnar JSON:

        { sample_id, chrom, purity,
          bins:     { start: [...], end: [...], log2: [...] },
          segments: { start: [...], end: [...], log2: [...] } }
    """
    rng = random.Random(f"{SEED}/bins/{caller_id}/{sample}/{chrom}")
    length = CHROM_LENGTHS[chrom]

    # ── 1. Segments: the called stretches, plus normal (2 copies) in between
    pieces = sample_profile(sample_calls)
    segments = []
    cursor = 0
    for start, end, copies in pieces:
        if start > cursor:
            segments.append([cursor, start, 2.0])
        segments.append([start, end, copies])
        cursor = end
    if cursor < length:
        segments.append([cursor, length, 2.0])

    # merge neighbours with the same copy number (they're one segment)
    merged = []
    for seg in segments:
        if merged and merged[-1][2] == seg[2]:
            merged[-1][1] = seg[1]
        else:
            merged.append(seg)

    # ── 2. Bins: the true level at the bin's middle, plus noise
    bins = {"start": [], "end": [], "log2": []}
    for start in range(0, length, BIN_SIZE):
        end = min(start + BIN_SIZE, length)
        mid = (start + end) // 2
        copies = next(c for s, e, c in merged if s <= mid < e)
        value = log2_ratio(copies, purity) + rng.gauss(0, noise)
        if rng.random() < 0.003:                       # the odd outlier bin
            value += rng.choice([-1, 1]) * rng.uniform(1, 3)
        bins["start"].append(start)
        bins["end"].append(end)
        bins["log2"].append(round(value, 3))

    # ── 3. Segment level = MEDIAN of its bins
    #   Real callers aren't thrown off by one wild bin. A plain mean is:
    #   in a short 7-bin focal loss, one outlier bin of +2.3 can drag the
    #   mean to 0 and hide the loss. The median ignores it.
    seg_cols = {"start": [], "end": [], "log2": []}
    for start, end, copies in merged:
        inside = [v for s, e, v in zip(bins["start"], bins["end"], bins["log2"])
                  if start <= (s + e) // 2 < end]
        level = statistics.median(inside) if inside else log2_ratio(copies, purity)
        seg_cols["start"].append(start)
        seg_cols["end"].append(end)
        seg_cols["log2"].append(round(level, 3))

    folder = OUT_DIR / "samples" / caller_id / chrom
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{sample}.json").write_text(json.dumps(
        {"sample_id": sample, "chrom": chrom, "purity": round(purity, 2),
         "bins": bins, "segments": seg_cols},
        separators=(",", ":")))


def write_all_evidence(caller_id, profiled, calls, chroms):
    """Evidence for EVERY profiled sample on the chosen chromosomes,
    including samples with no calls there (they show a flat profile,
    which is the point when another caller did call something)."""
    by_key = defaultdict(list)
    for c in calls:
        by_key[(c["sample_id"], c["chrom"])].append(c)
    for chrom in chroms:
        for sample in profiled:
            # noise differs per sample (DNA quality) and per caller
            noise = random.Random(f"{SEED}/noise/{caller_id}/{sample}").uniform(0.12, 0.3)
            write_sample_evidence(caller_id, chrom, sample, by_key[(sample, chrom)],
                                  purity_of(sample), noise)


# ═════════════════════════════════════════════════════════════════
#  4. Write the files the page reads
# ═════════════════════════════════════════════════════════════════
def write_calls(caller_id, calls):
    """One file per chromosome with EVERY call (filtered ones too), columnar:
        { sample_id: [...], start: [...], end: [...], direction: [...], filter: [...] }
    The page decides what counts, using the same rule as the counting above."""
    folder = OUT_DIR / "calls" / caller_id
    folder.mkdir(parents=True, exist_ok=True)
    by_chrom = defaultdict(list)
    for c in calls:
        by_chrom[c["chrom"]].append(c)
    for chrom in CHROM_LENGTHS:
        rows = sorted(by_chrom.get(chrom, []), key=lambda c: (c["start"], c["sample_id"]))
        cols = {key: [c[key] for c in rows] for key in ["sample_id", "start", "end", "direction", "filter"]}
        (folder / f"{chrom}.json").write_text(json.dumps(cols, separators=(",", ":")))


# ─────────────────────────────────────────────────────────────────
#  Two extra sheet columns, to exercise the engine's type detection:
#
#    purity   a NUMBER (the sample's tumour fraction, as the CN data
#             was simulated with), blank for a few samples, as real
#             sheets have gaps
#    site     a CATEGORY with many values (the collecting hospital)
#
#  Each uses its own seeded RNG, so adding them leaves every other
#  "random" choice, and so all the CN data, exactly as it was.
# ─────────────────────────────────────────────────────────────────
SITES = [f"Site {n:02d}" for n in range(1, 13)]     # 12 hospitals
PURITY_MISSING_RATE = 0.04


def purity_cell(sample):
    """purity_of(sample) rounded to 2 decimals, or "" (missing) now and then."""
    if random.Random(f"{SEED}/purity-missing/{sample}").random() < PURITY_MISSING_RATE:
        return ""
    return f"{purity_of(sample):.2f}"


def site_of(subject_id):
    """One site per subject: both of a subject's samples come from one hospital."""
    return random.Random(f"{SEED}/site/{subject_id}").choice(SITES)


def write_cohort_inputs(samples, cohort, statuses):
    """The sample sheet (CSV) and CN manifest (TSV) the engine joins
    into web/data/demo/cohort.json.

    statuses = [(caller_id, sample_id, "profiled" | "failed"), ...]
    """
    COHORT_DIR.mkdir(parents=True, exist_ok=True)

    # ── the sample sheet: one row per sample, comma-separated ───
    #   (no value contains a comma, so no quoting is needed)
    columns = ["subject_id", "sample_id", "classification", "tissue", "timepoint", "sex",
               "purity", "site"]
    lines = ["# Synthetic demo cohort, made by web/cn-portal/demo/make_demo.py. No patient data.",
             ",".join(columns)]
    for sample in samples:
        row = {
            **cohort[sample],
            "sample_id": sample,
            "purity": purity_cell(sample),
            "site": site_of(cohort[sample]["subject_id"]),
        }
        lines.append(",".join(row[col] for col in columns))
    (COHORT_DIR / "cohort.csv").write_text("\n".join(lines) + "\n")

    # ── the CN manifest: one row per caller × sample ────────────
    lines = ["# Synthetic demo CN manifest, made by web/cn-portal/demo/make_demo.py.",
             "sample_id\tcaller\tstatus\tsex"]
    for caller_id, sample, status in statuses:
        lines.append(f"{sample}\t{caller_id}\t{status}\t{cohort[sample]['sex']}")
    (COHORT_DIR / "cn-manifest.tsv").write_text("\n".join(lines) + "\n")


# ═════════════════════════════════════════════════════════════════
#  5. Main
# ═════════════════════════════════════════════════════════════════
def main():
    parser = argparse.ArgumentParser(description="Make the synthetic copy-number demo.")
    parser.add_argument("--bins", default=",".join(DEFAULT_BIN_CHROMS),
                        help="chromosomes to write per-sample log2 bins for: "
                             "'chr7,chr9', 'all' or 'none' (default: chr7)")
    args = parser.parse_args()
    if args.bins == "all":
        bin_chroms = list(CHROM_LENGTHS)
    elif args.bins == "none":
        bin_chroms = []
    else:
        bin_chroms = [c.strip() for c in args.bins.split(",")]
        unknown = [c for c in bin_chroms if c not in CHROM_LENGTHS]
        if unknown:
            parser.error(f"unknown chromosome(s): {', '.join(unknown)}")

    rng = random.Random(SEED)
    samples = [f"S{i:03d}" for i in range(1, N_SAMPLES + 1)]
    cohort = make_cohort(samples)
    samples, truth = make_truth(rng, samples, cohort)
    statuses = []                     # (caller, sample, status) for the CN manifest

    callers = [
        # id,      label,     failed, miss, jitter_kb, filtered
        ("cnvkit", "CNVkit",       6, 0.05,  50, 0.04),
        ("dragen", "DRAGEN",      21, 0.10, 150, 0.08),
    ]

    offset = 0
    chromosomes = []
    for chrom, length in CHROM_LENGTHS.items():
        chromosomes.append({"chrom": chrom, "length": length, "offset": offset})
        offset += length

    manifest = {
        "cohort": "Synthetic demo cohort",
        "synthetic": True,
        "assembly": "GRCh38",
        "coordinates": "zero-based, half-open [start, end)",
        "chromosomes": chromosomes,
        # genes + cytobands for the chromosome track (made by tools/make_annotation.py)
        "annotation": "../annotation/GRCh38/",
        "callers": [],
    }

    (OUT_DIR / "recurrence").mkdir(parents=True, exist_ok=True)
    for caller_id, label, n_failed, miss, jitter_kb, filtered in callers:
        profiled, failed, calls = caller_view(rng, samples, truth, n_failed, miss, jitter_kb, filtered)
        rec, groups = recurrence(calls)
        statuses += [(caller_id, s, "failed" if s in failed else "profiled") for s in samples]
        self_check(rng, rec, groups)

        path = OUT_DIR / "recurrence" / f"{caller_id}.json"
        path.write_text(json.dumps({"caller": caller_id, "n_profiled": len(profiled),
                                    "chromosomes": rec}, separators=(",", ":")))
        write_calls(caller_id, calls)
        write_all_evidence(caller_id, profiled, calls, bin_chroms)
        manifest["callers"].append({
            "id": caller_id, "label": label,
            "n_profiled": len(profiled), "n_failed": len(failed),
            "n_calls": len(calls),
            "recurrence": f"recurrence/{caller_id}.json",
            "calls": f"calls/{caller_id}/{{chrom}}.json",     # {chrom} is filled in by the page
            # one sample's log2 bins + segments; may be missing (not generated)
            "samples": f"samples/{caller_id}/{{chrom}}/{{sample}}.json",
        })
        n_intervals = sum(len(c["start"]) for c in rec.values())
        print(f"{label:7s} {len(profiled)} profiled, {len(calls)} calls, "
              f"{n_intervals} intervals → {path.name} ({path.stat().st_size // 1024} KB)  ✓ self-check")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=1))
    write_cohort_inputs(samples, cohort, statuses)
    n_subjects = len({info["subject_id"] for info in cohort.values()})
    print(f"cohort: {len(samples)} samples from {n_subjects} subjects → {COHORT_DIR}/cohort.csv, cn-manifest.tsv")
    if bin_chroms:
        print(f"per-sample log2 bins for: {', '.join(bin_chroms)}  (gitignored)")
    print(f"wrote {OUT_DIR}")


if __name__ == "__main__":
    main()

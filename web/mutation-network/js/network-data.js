// ═════════════════════════════════════════════════════════════════
//  network-data.js · Mutations → bubbles (genes) and lines (pairs)
// ═════════════════════════════════════════════════════════════════
//
//  IN    samples     the cohort's sequenced samples
//        mutations   the protein-changing calls (mutation/js/vcf.js)
//
//  OUT   nodes   one per gene:  { gene, nSamples, degree }
//        links   the pairs that get a line:  { key, a, b, shared, expected, weight, … }
//
//        S001   TP53  KRAS              TP53 ●────● KRAS     shared: 2
//        S002   TP53  KRAS  APC              │  ╲             (S001, S002)
//        S003   TP53                         ● APC           shared: 1 each
//
//  In R, the shared counts are one matrix product:
//      M <- table(sample, gene) > 0       # TRUE / FALSE
//      crossprod(M)                       # gene × gene: samples in common
//                                         # (the diagonal: samples per gene)
//
//  "EXPECTED", the number to compare `shared` with
//    Two common genes share samples by luck alone. If TP53 is mutated
//    in 40% of samples and KRAS in 30%, and neither cares about the
//    other, about 12% have both. That's `expected`:
//
//        expected = samples with A × samples with B ÷ all samples
//
//    shared well above it: the genes tend to be mutated together.
//    Well below it: they tend to avoid each other. Whether the gap is
//    more than luck is a question for a test (§3).
//
//  PURE (no page, no D3). Tested by  node --test web/mutation-network/test/
// ═════════════════════════════════════════════════════════════════

import { rankGenes } from "../../mutation/js/oncoprint-data.js";
import { adjustBH, fisherExact } from "./fisher.js";
import { quantile } from "../../shared/stats.js";


// ─────────────────────────────────────────────────────────────────
//  1. Every pair of genes, shared sample or not
// ─────────────────────────────────────────────────────────────────
//
//  genes       ["TP53", "KRAS", …], most recurrent first
//  bySample    Map gene → Set of mutated samples
//  nSamples    all sequenced samples (the denominator)
//
//  Pairs sharing NO sample are kept: "never together" can be the most
//  interesting answer of all (KRAS and BRAF).
// ─────────────────────────────────────────────────────────────────
export function allPairs(genes, bySample, nSamples) {
  const pairs = [];
  for (let i = 0; i < genes.length; i++) {
    for (let j = i + 1; j < genes.length; j++) {
      const [a, b] = [genes[i], genes[j]];
      const samplesA = bySample.get(a);
      const samplesB = bySample.get(b);
      pairs.push({
        // A→Z in the key, so a pair keeps its line when the ranking changes
        key: [a, b].sort().join("|"),
        a, b,
        nA: samplesA.size,
        nB: samplesB.size,
        shared: [...samplesA].filter((s) => samplesB.has(s)).length,
        expected: (samplesA.size * samplesB.size) / nSamples,
      });
    }
  }
  return pairs.sort((p, q) => q.shared - p.shared || p.key.localeCompare(q.key));
}


// ─────────────────────────────────────────────────────────────────
//  2. How many shared samples should earn a line?
// ─────────────────────────────────────────────────────────────────
//
//  With "at least 1", almost every pair is joined and the picture is a
//  hairball. So the page starts at the SMALLEST number that leaves
//  at most two lines per gene. The slider changes it.
// ─────────────────────────────────────────────────────────────────
const LINES_PER_GENE = 2;

export function suggestMinShared(pairs, nGenes) {
  const limit = LINES_PER_GENE * nGenes;
  const most = pairs[0]?.shared ?? 1;                 // pairs are sorted, most shared first
  for (let min = 1; min < most; min++) {
    if (pairs.filter((p) => p.shared >= min).length <= limit) return min;
  }
  return most;
}


// ─────────────────────────────────────────────────────────────────
//  3. Testing the pairs (fisher.js)
// ─────────────────────────────────────────────────────────────────
//
//  Adds to each pair it tests:  p, fdr, odds, and
//      direction   "more" or "less" overlap than chance
//
//  WHICH PAIRS: both genes mutated in at least 5% of samples. A rarer
//  gene could hardly ever pass, and every test we run makes the FDR
//  correction harsher on the rest.
// ─────────────────────────────────────────────────────────────────
const MIN_FRACTION = 0.05;

export function testPairs(pairs, nSamples) {
  const enough = MIN_FRACTION * nSamples;
  const tested = pairs.filter((p) => p.nA >= enough && p.nB >= enough);

  for (const pair of tested) {
    Object.assign(pair, fisherExact(pair.nA, pair.nB, pair.shared, nSamples));
    pair.direction = pair.shared > pair.expected ? "more" : "less";
  }
  const fdr = adjustBH(tested.map((pair) => pair.p));
  tested.forEach((pair, i) => { pair.fdr = fdr[i]; });

  return tested.sort((a, b) => a.p - b.p || a.key.localeCompare(b.key));   // strongest first
}

//  How strict to be. The last one skips the correction: for exploring,
//  knowing that some of what it shows WILL be luck.
export const CUTOFFS = [
  { id: "fdr05", label: "FDR < 5%", passes: (pair) => pair.fdr < 0.05 },
  { id: "fdr10", label: "FDR < 10%", passes: (pair) => pair.fdr < 0.10 },
  { id: "fdr25", label: "FDR < 25%", passes: (pair) => pair.fdr < 0.25 },
  { id: "p05", label: "p < 0.05, uncorrected", passes: (pair) => pair.p < 0.05 },
];
export const DEFAULT_CUTOFF = "fdr10";


// ─────────────────────────────────────────────────────────────────
//  4. Hypermutated samples
// ─────────────────────────────────────────────────────────────────
//
//  A sample with ten times the usual mutations has some in unrelated
//  genes, so it makes every pair of them look linked. "Hypermutated"
//  is the boxplot rule for a far outlier:
//
//      mutations > Q3 + 3 × IQR         (R: boxplot(x, range = 3))
//
//  Worked out from the WHOLE VCF, so a sample doesn't become
//  hypermutated because you filtered the cohort.
// ─────────────────────────────────────────────────────────────────
export function hypermutated(samples, mutations) {
  const burden = new Map(samples.map((s) => [s, 0]));
  for (const m of mutations) {
    if (burden.has(m.sample)) burden.set(m.sample, burden.get(m.sample) + 1);
  }
  return farOutliers(burden);
}

// Map sample → mutations   →   Set of the samples far above the rest
export function farOutliers(burden) {
  const sorted = [...burden.values()].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);                   // R's quantile(), type 7
  const q3 = quantile(sorted, 0.75);
  const limit = q3 + 3 * Math.max(1, q3 - q1);         // IQR at least 1, or "all the same" flags everyone else
  return new Set([...burden.keys()].filter((s) => burden.get(s) > limit));
}


// ─────────────────────────────────────────────────────────────────
//  5. Everything, in one call
// ─────────────────────────────────────────────────────────────────
//
//  mode        "shared"   lines: pairs that share at least minShared samples
//              "chance"   lines: pairs whose overlap passes the cutoff
//  minShared   from the slider; null = let suggestMinShared choose
//
//  Each link also gets a weight, 0 to 1: how thick to draw it.
export function buildNetwork(samples, mutations, {
  nGenes = 30, mode = "shared", minShared = null, cutoff = DEFAULT_CUTOFF,
} = {}) {
  // ── a. only this cohort's mutations ──────────────────────────
  const keep = new Set(samples);
  const inCohort = mutations.filter((m) => keep.has(m.sample));

  // ── b. the genes: the same ranking as the oncoprint ──────────
  const ranked = rankGenes(inCohort).slice(0, nGenes);
  const bySample = new Map(ranked.map((g) => [g.gene, new Set()]));
  for (const m of inCohort) bySample.get(m.gene)?.add(m.sample);

  // ── c. the pairs, then the ones that earn a line ─────────────
  const everyPair = allPairs(ranked.map((g) => g.gene), bySample, samples.length);
  const tests = testPairs(everyPair, samples.length); // strongest first
  const pairs = everyPair.filter((p) => p.shared > 0);
  const maxShared = pairs[0]?.shared ?? 1;
  const suggested = suggestMinShared(pairs, ranked.length);
  const min = Math.min(minShared ?? suggested, maxShared);
  const links = mode === "chance"
    ? tests.filter(CUTOFFS.find((c) => c.id === cutoff).passes)
      //  thickness = strength of evidence; p = 0.00001 or less is the thickest
      .map((p) => ({ ...p, weight: Math.min(1, -Math.log10(p.p) / 5) }))
    : pairs.filter((p) => p.shared >= min)
      .map((p) => ({ ...p, weight: p.shared / maxShared }));

  // ── d. how many lines each gene has ──────────────────────────
  const degree = new Map(ranked.map((g) => [g.gene, 0]));
  for (const link of links) {
    degree.set(link.a, degree.get(link.a) + 1);
    degree.set(link.b, degree.get(link.b) + 1);
  }

  return {
    nodes: ranked.map((g) => ({ gene: g.gene, nSamples: g.nSamples, degree: degree.get(g.gene) })),
    links,
    pairs,                                             // pairs with a shared sample
    tests,                                             // pairs tested against chance, strongest first
    nSamples: samples.length,
    minShared: min,
    suggested,
    maxShared,
  };
}

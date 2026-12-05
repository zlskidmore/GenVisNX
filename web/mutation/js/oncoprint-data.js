// ═════════════════════════════════════════════════════════════════
//  oncoprint-data.js · Mutations → everything the oncoprint draws
// ═════════════════════════════════════════════════════════════════
//
//  IN    samples     every sample that was sequenced (the x-axis, even
//                    samples with no mutations: they're part of N)
//        mutations   the long table from vcf.js
//        nGenes      how many genes to show
//
//  OUT   {
//          samples:  [ids, sorted]                       x-axis order
//          genes:    [{ gene, nSamples, nMutations,       y-axis order
//                       byClass: { missense: 4, … } }]
//          cells:    Map "sample|gene" → { classId, mutations: [...] }
//          perSample: Map sample → { total, byClass }    the top bar chart
//        }
//
//  Think of it in data.table terms:
//      genes      = muts[, .(nSamples = uniqueN(sample), nMutations = .N), by = gene]
//      perSample  = muts[, .N, by = .(sample, classId)]
//      cells      = muts[, .(classId = most_severe(classId)), by = .(sample, gene)]
//
//  PURE (no page, no D3). Tested by  node --test web/mutation/test/
// ═════════════════════════════════════════════════════════════════

import { CLASSES, mostSevere } from "./consequence.js";


// ─────────────────────────────────────────────────────────────────
//  1. Small helpers
// ─────────────────────────────────────────────────────────────────

// { missense: 0, frameshift: 0, … }: one counter per class
function emptyByClass() {
  return Object.fromEntries(CLASSES.map((c) => [c.id, 0]));
}

// The key of one cell. "|" can't appear in a sample ID from a VCF
// header (columns are split on tabs) or in a gene symbol.
export const cellKey = (sample, gene) => `${sample}|${gene}`;


// ─────────────────────────────────────────────────────────────────
//  2. Rank the genes: most recurrent first
// ─────────────────────────────────────────────────────────────────
//
//  "Recurrent" = mutated in the most SAMPLES (not the most mutations:
//  one hypermutated sample with 10 hits in TTN shouldn't make TTN
//  look common). Ties: more mutations first, then A→Z, so the order
//  is the same every time.
// ─────────────────────────────────────────────────────────────────
export function rankGenes(mutations) {
  const byGene = new Map();
  for (const m of mutations) {
    if (!byGene.has(m.gene)) {
      byGene.set(m.gene, { gene: m.gene, samples: new Set(), nMutations: 0, byClass: emptyByClass() });
    }
    const g = byGene.get(m.gene);
    g.samples.add(m.sample);
    g.nMutations += 1;
    g.byClass[m.classId] += 1;
  }

  return [...byGene.values()]
    .map(({ samples, ...rest }) => ({ ...rest, nSamples: samples.size }))
    .sort((a, b) =>
      b.nSamples - a.nSamples
      || b.nMutations - a.nMutations
      || a.gene.localeCompare(b.gene));
}


// ─────────────────────────────────────────────────────────────────
//  3. The cells: one per sample × gene that has a mutation
// ─────────────────────────────────────────────────────────────────
//
//  A sample can have 2+ mutations in one gene. The cell's colour is the
//  most severe class (consequence.js §3); all of them stay in the list
//  for the tooltip, and the plot marks the cell as a "multi-hit".
// ─────────────────────────────────────────────────────────────────
export function buildCells(mutations, geneSet) {
  const cells = new Map();
  for (const m of mutations) {
    if (!geneSet.has(m.gene)) continue;
    const key = cellKey(m.sample, m.gene);
    if (!cells.has(key)) cells.set(key, { sample: m.sample, gene: m.gene, classId: null, mutations: [] });
    cells.get(key).mutations.push(m);
  }
  for (const cell of cells.values()) {
    cell.classId = mostSevere(cell.mutations.map((m) => m.classId));
  }
  return cells;
}


// ─────────────────────────────────────────────────────────────────
//  4. Per sample: how many mutations, of which classes (top bars)
// ─────────────────────────────────────────────────────────────────
//
//  Counts EVERY plotted mutation in the sample, not only those in the
//  genes on screen: the top bar is the sample's coding burden.
// ─────────────────────────────────────────────────────────────────
export function countPerSample(samples, mutations) {
  const perSample = new Map(samples.map((s) => [s, { total: 0, byClass: emptyByClass() }]));
  for (const m of mutations) {
    const counts = perSample.get(m.sample);
    if (!counts) continue;                             // not one of our samples
    counts.total += 1;
    counts.byClass[m.classId] += 1;
  }
  return perSample;
}


// ─────────────────────────────────────────────────────────────────
//  5. The hierarchical sort of the samples (the "waterfall")
// ─────────────────────────────────────────────────────────────────
//
//  Give each sample a row of 0/1s, one per gene in y-axis order:
//
//              TP53  KRAS  PIK3CA  APC      sorts as
//      S010     1     1     0       0       ← first: has gene 1 AND gene 2
//      S004     1     0     1       1
//      S021     1     0     1       0
//      S002     1     0     0       0
//      S017     0     1     0       1       ← no TP53: after every TP53 sample
//      S030     0     0     0       0       ← nothing on screen: last
//
//  Sort those rows like words in a dictionary, 1 before 0: compare
//  gene 1; if equal, gene 2; and so on. R would say
//      setorderv(dt, genes, order = -1L)
//
//  The result: each gene's mutated samples form a solid block, and
//  inside it the next gene's block, which makes co-occurrence and
//  mutual exclusivity easy to see.
//
//  Ties (identical rows): more mutations in the sample first (the top
//  bar falls left to right), then sample ID, so the order is stable.
// ─────────────────────────────────────────────────────────────────
export function sortSamples(samples, genes, cells, perSample) {
  // ── a. each sample's 0/1 row ──────────────────────────────────
  const pattern = new Map(samples.map((s) =>
    [s, genes.map((g) => (cells.has(cellKey(s, g.gene)) ? 1 : 0))]));

  // ── b. dictionary order, 1 before 0 ───────────────────────────
  const compare = (a, b) => {
    const pa = pattern.get(a);
    const pb = pattern.get(b);
    for (let i = 0; i < pa.length; i++) {
      if (pa[i] !== pb[i]) return pb[i] - pa[i];       // the sample with the 1 goes first
    }
    return (perSample.get(b)?.total ?? 0) - (perSample.get(a)?.total ?? 0)
      || a.localeCompare(b);
  };

  return samples.slice().sort(compare);                // slice(): don't reorder the caller's list
}


// ─────────────────────────────────────────────────────────────────
//  6. Everything, in one call
// ─────────────────────────────────────────────────────────────────
export function buildOncoprint(samples, mutations, nGenes = 20) {
  // only mutations in the samples we were given (the cohort may be smaller)
  const keep = new Set(samples);
  const inCohort = mutations.filter((m) => keep.has(m.sample));

  const genes = rankGenes(inCohort).slice(0, nGenes);
  const cells = buildCells(inCohort, new Set(genes.map((g) => g.gene)));
  const perSample = countPerSample(samples, inCohort);

  return {
    samples: sortSamples(samples, genes, cells, perSample),
    genes,
    cells,
    perSample,
    nMutations: inCohort.length,
    nMutated: new Set(inCohort.map((m) => m.sample)).size,
  };
}

// ═════════════════════════════════════════════════════════════════
//  clonal-data.js · Mutations → one count per gene and status
// ═════════════════════════════════════════════════════════════════
//
//  genvisnx-clonal (engine/genvisnx/clonal_bundle.py) has already put
//  every mutation in its place in its subject's tree:
//
//      { subject: "P005", gene: "TET2", status: "clonal", clone: "0", ccf: {…}, … }
//
//  This file only COUNTS, for the subjects in the current cohort:
//
//      TET2    clonal 30 · co-founder 2 · subclonal 12 · outlier 1    = 45 subjects
//
//  THE TWO RULES (decided 2026-12-10, docs/plans/clonal.md §8)
//    1. A subject is in if ANY of its samples is in the cohort.
//       Its tree was built from all its samples together.
//    2. A subject counts ONCE per gene, by its EARLIEST mutation in
//       that gene: clonal > co-founder > subclonal > outlier
//       (the manifest's `statuses`, earliest first).
//
//  PURE: no page, no D3. Tested by  node --test web/clonal/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. The statuses, earliest first
// ─────────────────────────────────────────────────────────────────
//  The same list as the engine's STATUSES (clonal_records.py). The
//  manifest carries it too; we use ours and check they agree.
export const STATUSES = ["clonal", "co-founder", "subclonal", "outlier"];

// What the page calls each one
export const STATUS_LABELS = {
  clonal: "Clonal",
  "co-founder": "One of several founders",
  subclonal: "Subclonal",
  outlier: "Outlier / lost",
};

// The earliest of several statuses:  ["subclonal", "clonal"] → "clonal"
export function earliestStatus(statuses) {
  return statuses.reduce((best, s) => (STATUSES.indexOf(s) < STATUSES.indexOf(best) ? s : best));
}


// ─────────────────────────────────────────────────────────────────
//  2. Which subjects are in the cohort  (rule 1)
// ─────────────────────────────────────────────────────────────────
//
//  subjects   the manifest's { subject: [its samples] }
//  keep       a Set of the cohort's sample IDs, or null for "everyone"
//
//  Returns the subjects in, in the manifest's order.
// ─────────────────────────────────────────────────────────────────
export function subjectsInCohort(subjects, keep) {
  return Object.entries(subjects)
    .filter(([, samples]) => keep === null || samples.some((s) => keep.has(s)))
    .map(([subject]) => subject);
}


// ─────────────────────────────────────────────────────────────────
//  3. One row per gene  (rule 2)
// ─────────────────────────────────────────────────────────────────
//
//  Returns, for every gene with a mutation in these subjects:
//
//    { gene: "TET2",
//      n: 45,                                     subjects with a mutation in it
//      counts: { clonal: 30, "co-founder": 2, subclonal: 12, outlier: 1 },
//      subjects: Map { "P005" → { status: "clonal", rows: [the mutations] } } }
//
//  Like, in data.table:
//    m[subject %in% subjects,
//      .(status = earliest(status)), by = .(gene, subject)][, .N, by = .(gene, status)]
// ─────────────────────────────────────────────────────────────────
export function countGenes(mutations, subjects) {
  const inCohort = new Set(subjects);
  const genes = new Map();                            // gene → Map(subject → its mutations)

  // ── a. gather each subject's mutations in each gene ─────────────
  for (const row of mutations) {
    if (!inCohort.has(row.subject)) continue;
    if (!genes.has(row.gene)) genes.set(row.gene, new Map());
    const bySubject = genes.get(row.gene);
    if (!bySubject.has(row.subject)) bySubject.set(row.subject, []);
    bySubject.get(row.subject).push(row);
  }

  // ── b. one status per subject, then count ───────────────────────
  return [...genes].map(([gene, bySubject]) => {
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    const subjectsOut = new Map();
    for (const [subject, rows] of bySubject) {
      const status = earliestStatus(rows.map((r) => r.status));
      counts[status] += 1;
      subjectsOut.set(subject, { status, rows });
    }
    return { gene, n: bySubject.size, counts, subjects: subjectsOut };
  });
}


// ─────────────────────────────────────────────────────────────────
//  4. Order and trim the rows
// ─────────────────────────────────────────────────────────────────
//
//  sort        "subjects": most subjects first
//              "clonal":   the largest share clonal first
//  minSubjects leave out genes in fewer subjects
//  limit       at most this many rows (null = all)
//
//  Ties go to the commoner gene, then the alphabet, so the order never
//  depends on the file's order.
// ─────────────────────────────────────────────────────────────────
export const SORTS = {
  subjects: "Most subjects",
  clonal: "Most often clonal",
};

// Clonal share: clonal ones out of all of a gene's subjects
export const clonalShare = (row) => (row.n ? row.counts.clonal / row.n : 0);

export function chooseRows(rows, { sort = "subjects", minSubjects = 1, limit = null } = {}) {
  const byName = (a, b) => (a.gene < b.gene ? -1 : a.gene > b.gene ? 1 : 0);
  const order = sort === "clonal"
    ? (a, b) => clonalShare(b) - clonalShare(a) || b.n - a.n || byName(a, b)
    : (a, b) => b.n - a.n || byName(a, b);

  const kept = rows.filter((r) => r.n >= minSubjects).sort(order);
  return limit === null ? kept : kept.slice(0, limit);
}


// ─────────────────────────────────────────────────────────────────
//  5. The bars: where each piece starts and ends
// ─────────────────────────────────────────────────────────────────
//
//  The two answers point away from one line in the middle:
//
//      outlier  subclonal  │  clonal  co-founder
//      ◄─────────────────  0  ─────────────────►
//
//  Each piece is { status, from, to } in subjects: negative to the
//  left. The page only has to scale them.
// ─────────────────────────────────────────────────────────────────
export const LEFT = ["subclonal", "outlier"];          // from the middle outward
export const RIGHT = ["clonal", "co-founder"];

export function barPieces(counts) {
  const pieces = [];
  let at = 0;
  for (const status of RIGHT) {
    pieces.push({ status, from: at, to: at + counts[status] });
    at += counts[status];
  }
  at = 0;
  for (const status of LEFT) {
    pieces.push({ status, from: at - counts[status], to: at });
    at -= counts[status];
  }
  return pieces.filter((p) => p.to > p.from);
}

// How far each side reaches, over all rows: [most to the left, most to the right]
export function extent(rows) {
  const side = (row, statuses) => statuses.reduce((sum, s) => sum + row.counts[s], 0);
  return [
    Math.max(0, ...rows.map((r) => side(r, LEFT))),
    Math.max(0, ...rows.map((r) => side(r, RIGHT))),
  ];
}


// ─────────────────────────────────────────────────────────────────
//  6. The gene panel: one gene's subjects, earliest first
// ─────────────────────────────────────────────────────────────────
//
//  From one row of countGenes():
//
//    [ { subject: "P005", status: "clonal",
//        rows: [its mutations in the gene, earliest first] }, … ]
//
//  Subjects are ordered by status (clonal first), then by name, so
//  the panel reads in the same order as the bar, left of the line last.
// ─────────────────────────────────────────────────────────────────
const rank = (status) => STATUSES.indexOf(status);

export function subjectsOfGene(geneRow) {
  return [...geneRow.subjects]
    .map(([subject, { status, rows }]) => ({
      subject,
      status,
      rows: [...rows].sort((a, b) => rank(a.status) - rank(b.status)),
    }))
    .sort((a, b) => rank(a.status) - rank(b.status) || (a.subject < b.subject ? -1 : 1));
}


// ─────────────────────────────────────────────────────────────────
//  7. Where a clone sits: its path down from the root
// ─────────────────────────────────────────────────────────────────
//
//  parent  the tree, { clone: its parent }   (trees.json)
//
//    clonePath({ "0": "root", "1": "0", "2": "1" }, "2")  →  ["0", "1", "2"]
//    clonePath(…, "-1")                                    →  []   (an outlier isn't in the tree)
//
//  Like walking up a family tree to the oldest ancestor, then reading
//  the names back down.
// ─────────────────────────────────────────────────────────────────
export function clonePath(parent, clone) {
  const path = [];
  let at = clone;
  while (at in parent) {
    path.unshift(at);
    at = parent[at];
    if (path.length > Object.keys(parent).length) throw new Error("The tree has a loop");
  }
  return path;
}


// ─────────────────────────────────────────────────────────────────
//  One subject: its samples in time, its clones' genes, its biggest change
//  (for subject-section.js; here, not there, so Node can test them)
// ─────────────────────────────────────────────────────────────────

// A subject's samples with their day, in the cohort sheet's order.
//   cohort: cohort.json (or null); its `day` column is optional.
export function samplesWithDays(sampleIds, cohort) {
  const ids = cohort?.samples.sample_id ?? [];
  const row = new Map(ids.map((id, i) => [id, i]));
  const days = cohort?.samples.day;
  return [...sampleIds]
    .sort((a, b) => (row.get(a) ?? Infinity) - (row.get(b) ?? Infinity))
    .map((sample) => ({ sample, day: days?.[row.get(sample)] ?? null }));
}

const MAX_GENES_ON_A_NODE = 3;

// { clone: "TET2, SF3B1" }: each clone's genes, for the tree's labels
export function cloneLabels(rows) {
  const genes = {};
  for (const r of rows) {
    if (r.clone === "-1") continue;
    (genes[r.clone] ??= new Set()).add(r.gene);
  }
  return Object.fromEntries(Object.entries(genes).map(([clone, set]) => {
    const list = [...set].sort();
    const shown = list.slice(0, MAX_GENES_ON_A_NODE).join(", ");
    return [clone, list.length > MAX_GENES_ON_A_NODE ? `${shown} +${list.length - MAX_GENES_ON_A_NODE}` : shown];
  }));
}

// The subclones (not founders) that grew most and shrank most, from the
// first sample to the last. A change under `least` (5 points) is noise,
// so it isn't reported:
//   { rise: { clone, from, to } | null, fall: { clone, from, to } | null }
// null with fewer than two placed samples (nothing to compare).
export function biggestChanges(fish, least = 0.05) {
  if (fish.columns.length < 3) return null;                  // the nose + one sample: no change
  const last = fish.columns.length - 1;
  const changes = fish.clones
    .filter((c) => c.parent !== "root")
    .map((c) => ({ clone: c.clone, from: c.ccf[1], to: c.ccf[last], by: c.ccf[last] - c.ccf[1] }));
  const most = (sign) => changes
    .filter((c) => sign * c.by >= least)
    .sort((a, b) => sign * (b.by - a.by))[0];
  const tidy = (c) => (c ? { clone: c.clone, from: c.from, to: c.to } : null);
  return { rise: tidy(most(+1)), fall: tidy(most(-1)) };
}

// ─────────────────────────────────────────────────────────────────
//  What is a CCF a share OF?   (pure; tested)
// ─────────────────────────────────────────────────────────────────
//
//  PyClone-VI and PhyClone report a clone's share of CANCER cells, using
//  the purity in their input (tumour_content). Without that column they
//  take purity as 1: every cell counts as cancer, so the CCF is really
//  a share of ALL cells in the sample, normal ones included. Then the
//  founder doesn't fill the fish: its height follows how much of each
//  sample is tumour (it drops in remission, say).
//
//  purity   the manifest's ccf.purity[subject] (clonal_bundle.py):
//           "input" | "assumed 1" | undefined (no input file: can't tell)
//  Returns
//    of     the words after a percentage: "2% of cancer cells"
//    note   the sentence under the fish plot
// ─────────────────────────────────────────────────────────────────
export function ccfBasis(purity) {
  if (purity === "input") {
    return {
      of: "of cancer cells",
      note: "Heights are PhyClone's CCF: the share of cancer cells, using the purity (tumour_content) in PyClone-VI's input.",
    };
  }
  if (purity === "assumed 1") {
    return {
      of: "of all cells sampled",
      note: "Heights are PhyClone's CCF with purity taken as 1 (PyClone-VI's input had no tumour_content): "
        + "the share of all cells in the sample, normal cells included. So the founder's height roughly "
        + "follows how much of each sample is tumour.",
    };
  }
  return {
    of: "of cells",
    note: "Heights are PhyClone's CCF: the share of cancer cells if PyClone-VI was given purity (tumour_content), "
      + "or of all cells sampled if not. genvisnx-clonal had no input file for this subject, so it can't tell which.",
  };
}

// The samples in the order the fish draws them, for the readout table:
//   [{ sample, column, day, placed }]
//   column   1, 2, 3… the fish's column, left to right (same-day samples
//            share one); null for a sample with no day
//   placed   false for those, which come last, as the fish can't place them
export function fishOrder(fish) {
  const rows = fish.columns.slice(1).flatMap((col, i) => col.samples.map((sample) => ({
    sample,
    column: i + 1,
    day: fish.evenlySpaced ? null : col.day,
    placed: true,
  })));
  return rows.concat(fish.notPlaced.map((sample) => ({ sample, column: null, day: null, placed: false })));
}

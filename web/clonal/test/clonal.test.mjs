// ═════════════════════════════════════════════════════════════════
//  Tests for clonal-data.js · run from the repository root:
//      node --test web/clonal/test/
// ═════════════════════════════════════════════════════════════════
//
//  A made-up cohort of three subjects:
//
//    A  samples A1, A2    TET2 clonal + TET2 subclonal (two hits) · NRAS subclonal
//    B  sample  B1        TET2 co-founder · NRAS outlier
//    C  sample  C1        NRAS subclonal
// ═════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import {
  STATUSES, barPieces, chooseRows, clonalShare, clonePath, countGenes, earliestStatus, extent,
  subjectsInCohort, subjectsOfGene,
} from "../js/clonal-data.js";

const SUBJECTS = { A: ["A1", "A2"], B: ["B1"], C: ["C1"] };
const MUTATIONS = [
  { subject: "A", gene: "TET2", status: "subclonal" },
  { subject: "A", gene: "TET2", status: "clonal" },
  { subject: "A", gene: "NRAS", status: "subclonal" },
  { subject: "B", gene: "TET2", status: "co-founder" },
  { subject: "B", gene: "NRAS", status: "outlier" },
  { subject: "C", gene: "NRAS", status: "subclonal" },
];
const byGene = (rows) => Object.fromEntries(rows.map((r) => [r.gene, r]));


// ─────────────────────────────────────────────────────────────────
//  1. Earliest first
// ─────────────────────────────────────────────────────────────────
test("earliestStatus follows the engine's order", () => {
  assert.deepEqual(STATUSES, ["clonal", "co-founder", "subclonal", "outlier"]);
  assert.equal(earliestStatus(["subclonal", "clonal"]), "clonal");
  assert.equal(earliestStatus(["outlier", "co-founder"]), "co-founder");
  assert.equal(earliestStatus(["outlier"]), "outlier");
});


// ─────────────────────────────────────────────────────────────────
//  2. Rule 1: a subject is in if ANY of its samples is
// ─────────────────────────────────────────────────────────────────
test("subjectsInCohort: everyone, or those with a sample in", () => {
  assert.deepEqual(subjectsInCohort(SUBJECTS, null), ["A", "B", "C"]);
  assert.deepEqual(subjectsInCohort(SUBJECTS, new Set(["A2", "C1"])), ["A", "C"]);   // A2 alone is enough
  assert.deepEqual(subjectsInCohort(SUBJECTS, new Set(["Z9"])), []);
});


// ─────────────────────────────────────────────────────────────────
//  3. Rule 2: once per subject, by the earliest hit
// ─────────────────────────────────────────────────────────────────
test("countGenes: A's two TET2 hits count once, as clonal", () => {
  const { TET2 } = byGene(countGenes(MUTATIONS, ["A", "B", "C"]));
  assert.equal(TET2.n, 2);
  assert.deepEqual(TET2.counts, { clonal: 1, "co-founder": 1, subclonal: 0, outlier: 0 });
  assert.equal(TET2.subjects.get("A").status, "clonal");
  assert.equal(TET2.subjects.get("A").rows.length, 2);              // both hits kept for the panel
});

test("countGenes: only the cohort's subjects", () => {
  const rows = byGene(countGenes(MUTATIONS, ["C"]));
  assert.deepEqual(Object.keys(rows), ["NRAS"]);
  assert.equal(rows.NRAS.n, 1);
});


// ─────────────────────────────────────────────────────────────────
//  4. Sorting and trimming
// ─────────────────────────────────────────────────────────────────
test("chooseRows: by subjects, by clonal share, minimum and limit", () => {
  const rows = countGenes(MUTATIONS, ["A", "B", "C"]);
  assert.deepEqual(chooseRows(rows).map((r) => r.gene), ["NRAS", "TET2"]);           // 3 subjects, then 2
  assert.deepEqual(chooseRows(rows, { sort: "clonal" }).map((r) => r.gene), ["TET2", "NRAS"]);
  assert.deepEqual(chooseRows(rows, { minSubjects: 3 }).map((r) => r.gene), ["NRAS"]);
  assert.deepEqual(chooseRows(rows, { limit: 1 }).map((r) => r.gene), ["NRAS"]);
  assert.equal(clonalShare(byGene(rows).TET2), 0.5);
});


// ─────────────────────────────────────────────────────────────────
//  5. The bars
// ─────────────────────────────────────────────────────────────────
test("barPieces: clonal then co-founder to the right; subclonal then outlier to the left", () => {
  assert.deepEqual(barPieces({ clonal: 3, "co-founder": 1, subclonal: 2, outlier: 1 }), [
    { status: "clonal", from: 0, to: 3 },
    { status: "co-founder", from: 3, to: 4 },
    { status: "subclonal", from: -2, to: 0 },
    { status: "outlier", from: -3, to: -2 },
  ]);
  // an empty piece isn't drawn
  assert.deepEqual(barPieces({ clonal: 2, "co-founder": 0, subclonal: 0, outlier: 0 }),
    [{ status: "clonal", from: 0, to: 2 }]);
});

test("extent: the longest reach on each side", () => {
  const rows = countGenes(MUTATIONS, ["A", "B", "C"]);
  assert.deepEqual(extent(rows), [3, 2]);            // NRAS: 2 subclonal + 1 outlier; TET2: 1 + 1
  assert.deepEqual(extent([]), [0, 0]);
});


// ─────────────────────────────────────────────────────────────────
//  6. The gene panel
// ─────────────────────────────────────────────────────────────────
test("subjectsOfGene: earliest status first, and each subject's hits earliest first", () => {
  const { TET2, NRAS } = byGene(countGenes(MUTATIONS, ["A", "B", "C"]));
  const tet2 = subjectsOfGene(TET2);
  assert.deepEqual(tet2.map((s) => [s.subject, s.status]), [["A", "clonal"], ["B", "co-founder"]]);
  assert.deepEqual(tet2[0].rows.map((r) => r.status), ["clonal", "subclonal"]);   // A's two hits
  assert.deepEqual(subjectsOfGene(NRAS).map((s) => s.subject), ["A", "C", "B"]);   // subclonal A, C; then outlier B
});

test("clonePath: from the founder down to the clone", () => {
  const parent = { 0: "root", 1: "0", 2: "1", 3: "root" };
  assert.deepEqual(clonePath(parent, "2"), ["0", "1", "2"]);
  assert.deepEqual(clonePath(parent, "3"), ["3"]);
  assert.deepEqual(clonePath(parent, "-1"), []);
  assert.throws(() => clonePath({ 1: "2", 2: "1" }, "1"), /loop/);
});


// ─────────────────────────────────────────────────────────────────
//  One subject (for the fish plot section)
// ─────────────────────────────────────────────────────────────────
test("samplesWithDays: sheet order, day from cohort.json, null when missing", async () => {
  const { samplesWithDays } = await import("../js/clonal-data.js");
  const cohort = { samples: { sample_id: ["A", "B", "C"], day: [0, null, 90] } };
  assert.deepEqual(samplesWithDays(["C", "B", "A"], cohort), [
    { sample: "A", day: 0 }, { sample: "B", day: null }, { sample: "C", day: 90 },
  ]);
  // no day column, or no cohort.json at all
  assert.deepEqual(samplesWithDays(["B", "A"], { samples: { sample_id: ["A", "B"] } }),
    [{ sample: "A", day: null }, { sample: "B", day: null }]);
  assert.deepEqual(samplesWithDays(["A"], null), [{ sample: "A", day: null }]);
});

test("cloneLabels: genes per clone, sorted, at most 3, outliers left out", async () => {
  const { cloneLabels } = await import("../js/clonal-data.js");
  const rows = [
    { clone: "0", gene: "TET2" }, { clone: "0", gene: "DNMT3A" }, { clone: "0", gene: "TET2" },
    { clone: "1", gene: "A" }, { clone: "1", gene: "B" }, { clone: "1", gene: "C" }, { clone: "1", gene: "D" },
    { clone: "-1", gene: "NRAS" },
  ];
  assert.deepEqual(cloneLabels(rows), { 0: "DNMT3A, TET2", 1: "A, B, C +1" });
});

test("biggestChanges: the subclones that grew and shrank most; small moves and one sample aren't reported", async () => {
  const { biggestChanges } = await import("../js/clonal-data.js");
  const fish = {
    columns: [{ lead: true }, { day: 0 }, { day: 90 }],
    clones: [
      { clone: "0", parent: "root", ccf: [null, 1, 0.2] },        // a founder: not counted
      { clone: "1", parent: "0", ccf: [null, 0.3, 0.5] },
      { clone: "2", parent: "0", ccf: [null, 0.6, 0.1] },
      { clone: "3", parent: "1", ccf: [null, 0.1, 0.12] },      // +2 points: noise
    ],
  };
  assert.deepEqual(biggestChanges(fish), {
    rise: { clone: "1", from: 0.3, to: 0.5 },
    fall: { clone: "2", from: 0.6, to: 0.1 },
  });
  assert.deepEqual(biggestChanges({ ...fish, clones: fish.clones.slice(3) }), { rise: null, fall: null });
  assert.equal(biggestChanges({ ...fish, columns: fish.columns.slice(0, 2) }), null);
});


test("fishOrder: the fish's left-to-right order; same-day samples share a column; undated last", async () => {
  const { fishOrder } = await import("../js/clonal-data.js");
  const { fishLayout } = await import("../js/fish-layout.js");
  const tree = { parent: { 0: "root" }, ccf: { A: { 0: 1 }, B: { 0: 1 }, C: { 0: 1 }, D: { 0: 1 } } };
  // sheet order: the baseline is LAST, as it can be in a real sheet
  const fish = fishLayout(tree, [
    { sample: "C", day: 400 }, { sample: "D", day: null }, { sample: "B", day: 90 }, { sample: "A", day: 0 },
  ]);
  assert.deepEqual(fishOrder(fish), [
    { sample: "A", column: 1, day: 0, placed: true },
    { sample: "B", column: 2, day: 90, placed: true },
    { sample: "C", column: 3, day: 400, placed: true },
    { sample: "D", column: null, day: null, placed: false },
  ]);
  // no days at all: the fish's (sheet) order, and no day shown
  const plain = fishLayout(tree, [{ sample: "B" }, { sample: "A" }]);
  assert.deepEqual(fishOrder(plain).map((r) => [r.sample, r.column, r.day]), [["B", 1, null], ["A", 2, null]]);
});


// ─────────────────────────────────────────────────────────────────
//  What a CCF is a share of: cancer cells, or all cells (ccfBasis)
// ─────────────────────────────────────────────────────────────────
import { ccfBasis } from "../js/clonal-data.js";

test("ccfBasis: purity given → cancer cells; taken as 1 → all cells; unknown → says so", () => {
  assert.equal(ccfBasis("input").of, "of cancer cells");
  assert.equal(ccfBasis("assumed 1").of, "of all cells sampled");
  assert.match(ccfBasis("assumed 1").note, /normal cells included/);
  assert.equal(ccfBasis(undefined).of, "of cells");
  assert.match(ccfBasis(undefined).note, /can't tell which/);
});

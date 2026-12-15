// ═════════════════════════════════════════════════════════════════
//  network.test.mjs · The mutation network's pure parts
//
//  Run:   node --test web/mutation-network/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { adjustBH, fisherExact } from "../js/fisher.js";
import { buildNetwork, hypermutated, suggestMinShared } from "../js/network-data.js";
import { oddsText, pText } from "../js/words.js";

const m = (sample, gene) => ({ sample, gene, classId: "missense" });

// ─────────────────────────────────────────────────────────────────
//          TP53  KRAS  APC  IDH1
//   S1      ×2    ×
//   S2      ×     ×     ×
//   S3      ×
//   S4                        ×       (S5: sequenced, nothing found)
// ─────────────────────────────────────────────────────────────────
const samples = ["S1", "S2", "S3", "S4", "S5"];
const mutations = [
  m("S1", "TP53"), m("S1", "TP53"), m("S1", "KRAS"),
  m("S2", "TP53"), m("S2", "KRAS"), m("S2", "APC"),
  m("S3", "TP53"), m("S4", "IDH1"),
  m("OUT", "TP53"), m("OUT", "IDH1"),                 // not in the cohort
];
const build = (options) => buildNetwork(samples, mutations, options);
const lines = (net) => Object.fromEntries(net.links.map((l) => [l.key, l.shared]));

test("a bubble counts distinct samples in the cohort", () => {
  const n = Object.fromEntries(build().nodes.map((d) => [d.gene, d.nSamples]));
  assert.deepEqual(n, { TP53: 3, KRAS: 2, APC: 1, IDH1: 1 });   // S1's two TP53 hits are one sample
});

test("a line counts the samples two genes share; no shared sample, no line", () => {
  assert.deepEqual(lines(build({ minShared: 1 })), { "KRAS|TP53": 2, "APC|KRAS": 1, "APC|TP53": 1 });
  assert.deepEqual(lines(build({ minShared: 2 })), { "KRAS|TP53": 2 });
});

test("degree counts the lines drawn, and a gene can have none", () => {
  const degree = Object.fromEntries(build({ minShared: 2 }).nodes.map((d) => [d.gene, d.degree]));
  assert.deepEqual(degree, { TP53: 1, KRAS: 1, APC: 0, IDH1: 0 });
});

test("expected by chance = samples with A × samples with B ÷ all samples", () => {
  const pair = build().pairs.find((p) => p.key === "KRAS|TP53");
  assert.equal(pair.expected, (3 * 2) / 5);           // S5 counts: it was sequenced
});

test("a threshold above every pair is brought down to the largest", () => {
  assert.equal(build({ minShared: 99 }).minShared, 2);
});

test("suggestMinShared: the smallest threshold with at most 2 lines per gene", () => {
  const pairs = [5, 4, 3, 3, 2, 1, 1].map((shared) => ({ shared }));
  assert.equal(suggestMinShared(pairs, 10), 1);       // 7 lines ≤ 20: keep them all
  assert.equal(suggestMinShared(pairs, 2), 3);        // ≥3 leaves 4 lines
  assert.equal(suggestMinShared([], 5), 1);
});

test("an empty cohort is an empty network", () => {
  const net = buildNetwork([], mutations);
  assert.deepEqual([net.nodes, net.links, net.maxShared], [[], [], 1]);
});


// ─────────────────────────────────────────────────────────────────
//  Compared with chance. Every expected number here came from R.
// ─────────────────────────────────────────────────────────────────
const near = (got, want) => assert.ok(Math.abs(got - want) < 1e-9, `${got} is not ${want}`);

test("fisherExact matches R's fisher.test", () => {
  near(fisherExact(58, 18, 0, 160).p, 0.000343891414);     // fisher.test(matrix(c(0, 58, 18, 84), 2))
  near(fisherExact(63, 58, 24, 160).p, 0.737963140085);
  near(fisherExact(3, 4, 3, 7).p, 0.142857142857);         // the tiny-numbers case
  assert.equal(fisherExact(58, 18, 0, 160).odds, 0);
  assert.equal(fisherExact(3, 5, 3, 10).odds, Infinity);
});

test("adjustBH matches R's p.adjust, in the order given", () => {
  adjustBH([0.04, 0.001, 0.03, 0.5]).forEach((q, i) => near(q, [0.053333333333, 0.004000000000, 0.053333333333, 0.500000000000][i]));
  assert.deepEqual(adjustBH([]), []);
});

// ── 100 samples: A and B always together, C never with either,
//    and R in 2 samples: too rare (under 5%) to test ─────────────
const hundred = Array.from({ length: 100 }, (_, i) => `S${i}`);
const planted = [
  ...hundred.slice(0, 30).flatMap((s) => [m(s, "A"), m(s, "B")]),
  ...hundred.slice(30, 70).map((s) => m(s, "C")),
  ...hundred.slice(0, 2).map((s) => m(s, "R")),
];

test("the chance mode finds both directions, and pairs that share no sample", () => {
  const net = buildNetwork(hundred, planted, { mode: "chance" });
  const found = Object.fromEntries(net.links.map((l) => [l.key, l.direction]));
  assert.deepEqual(found, { "A|B": "more", "A|C": "less", "B|C": "less" });
});

test("a gene in under 5% of samples isn't tested, but keeps its bubble", () => {
  const net = buildNetwork(hundred, planted, { mode: "chance", cutoff: "p05" });
  assert.equal(net.tests.length, 3);
  assert.ok(net.tests.every((t) => t.a !== "R" && t.b !== "R"));
  assert.ok(net.nodes.some((d) => d.gene === "R"));
});

test("hypermutated: far outliers only, and samples with no mutations count", () => {
  const usual = hundred.slice(0, 98).flatMap((s, i) => Array.from({ length: i % 4 }, () => m(s, "X")));
  const wild = Array.from({ length: 40 }, () => m("S99", "X"));
  assert.deepEqual([...hypermutated(hundred, [...usual, ...wild])], ["S99"]);
  assert.equal(hypermutated(hundred, usual).size, 0);
  assert.equal(hypermutated([], []).size, 0);
});

test("statistics as text", () => {
  assert.deepEqual([0.00034389, 0.0346, 0.738, 1e-9].map(pText), ["0.0003", "0.035", "0.74", "1e-9"]);
  assert.deepEqual([0, Infinity, 1.6789, NaN].map(oddsText), ["0", "∞", "1.7", "–"]);
});

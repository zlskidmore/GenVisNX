// ═════════════════════════════════════════════════════════════════
//  Tests for ccf-data.js · run from the repository root:
//      node --test web/clonal/test/
// ═════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import { choosePair, dotsToDraw, hasCcf, jitter, parseCcf } from "../js/ccf-data.js";

// Three mutations × two samples, as genvisnx-clonal writes them (format 2:
// CCF × 10,000 in 2 little-endian bytes; 65,535 = no CCF)
const INDEX = {
  format: 2,
  samples: ["A", "B"],
  mutation_id: ["m1", "m2", "m3"],
  clone: ["0", "1", "-1"],
  gene: ["TET2", null, null],
};
function twoByteFile(values) {
  const view = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((v, i) => view.setUint16(i * 2, v, true));          // true = little-endian
  return view.buffer;
}
const NUMBERS = twoByteFile([9912, 4037, 1000, /* B: */ 9800, 512, 65_535]);

// The same, as an older format-1 file: one byte, whole percents; 255 = none
const OLD_INDEX = { ...INDEX, format: 1 };
const OLD_BYTES = new Uint8Array([99, 40, 10, /* B: */ 98, 5, 255]).buffer;

// Float32 keeps about 7 digits: compare to 6 decimals
const near = (actual, expected) => actual.forEach((v, i) =>
  (Number.isNaN(expected[i]) ? assert.ok(Number.isNaN(v)) : assert.ok(Math.abs(v - expected[i]) < 1e-6, `${v} vs ${expected[i]}`)));


// ─────────────────────────────────────────────────────────────────
//  1. Reading the files
// ─────────────────────────────────────────────────────────────────
test("parseCcf (format 2): CCFs as fractions, to 0.01%; none → NaN", () => {
  const data = parseCcf(INDEX, NUMBERS);
  assert.equal(data.n, 3);
  assert.equal(data.precise, true);
  near([...data.ccf("A")], [0.9912, 0.4037, 0.1]);
  near([...data.ccf("B")], [0.98, 0.0512, NaN]);
  assert.equal(data.ccf("nope"), null);
  assert.equal(data.purity, "assumed 1");
  assert.equal(data.ccf("A"), data.ccf("A"));                        // decoded once, then kept
});

test("parseCcf (format 1): older files still read, in whole percents", () => {
  const data = parseCcf(OLD_INDEX, OLD_BYTES);
  assert.equal(data.precise, false);
  near([...data.ccf("A")], [0.99, 0.4, 0.1]);
  near([...data.ccf("B")], [0.98, 0.05, NaN]);
});

test("hasCcf: is.na, the other way round", () => {
  assert.equal(hasCcf(0), true);
  assert.equal(hasCcf(NaN), false);
});

test("parseCcf: a file of the wrong size, or format, is an error, not a silent mix-up", () => {
  assert.throws(() => parseCcf(INDEX, new Uint8Array(6).buffer), /needs 12/);
  assert.throws(() => parseCcf(OLD_INDEX, new Uint8Array(5).buffer), /needs 6/);
  assert.throws(() => parseCcf({ ...INDEX, format: 9 }, NUMBERS), /format 9/);
});


// ─────────────────────────────────────────────────────────────────
//  2. Which two samples
// ─────────────────────────────────────────────────────────────────
const ORDER = [
  { sample: "base", placed: true }, { sample: "mid", placed: true },
  { sample: "last", placed: true }, { sample: "undated", placed: false },
];

test("choosePair: first and last placed, by default", () => {
  assert.deepEqual(choosePair(ORDER), { x: "base", y: "last" });
});

test("choosePair: the address wins if it names real samples", () => {
  assert.deepEqual(choosePair(ORDER, { x: "mid", y: "undated" }), { x: "mid", y: "undated" });
  assert.deepEqual(choosePair(ORDER, { x: "gone", y: "mid" }), { x: "base", y: "mid" });
});

test("choosePair: never the same sample on both axes; one sample → a strip", () => {
  assert.deepEqual(choosePair(ORDER, { x: "last", y: "last" }), { x: "last", y: "base" });
  assert.deepEqual(choosePair([{ sample: "only", placed: true }]), { x: "only", y: null });
});


// ─────────────────────────────────────────────────────────────────
//  3. Which dots
// ─────────────────────────────────────────────────────────────────
test("dotsToDraw: everything under the limit", () => {
  assert.deepEqual([...dotsToDraw(parseCcf(INDEX, NUMBERS))], [0, 1, 2]);
});

test("dotsToDraw: over the limit, an even share of EACH clone, and every gene mutation", () => {
  // 1,000 mutations: 900 in clone 0, 100 in clone 1; one gene mutation at 899
  const clone = Array.from({ length: 1000 }, (_, i) => (i < 900 ? "0" : "1"));
  const gene = clone.map((_, i) => (i === 899 ? "NRAS" : null));
  const kept = dotsToDraw({ n: 1000, clone, gene }, 100);
  const inClone = (c) => [...kept].filter((k) => clone[k] === c).length;
  assert.equal(inClone("1"), 10);                       // 10% of 100
  assert.equal(inClone("0"), 91);                       // 10% of 900, plus the gene mutation
  assert.ok(kept.includes(899));
  assert.deepEqual([...kept], [...kept].sort((a, b) => a - b));
  assert.deepEqual([...dotsToDraw({ n: 1000, clone, gene }, 100)], [...kept]);   // the same every time
});

test("jitter: between −0.5 and 0.5, and steady for the same mutation", () => {
  for (let k = 0; k < 500; k++) {
    assert.ok(jitter(k) >= -0.5 && jitter(k) < 0.5);
    assert.equal(jitter(k), jitter(k));
  }
});


// ─────────────────────────────────────────────────────────────────
//  cloneSummary and quantile: the numbers in the clone panel
// ─────────────────────────────────────────────────────────────────
import { cloneSummary, quantile } from "../js/ccf-data.js";

test("quantile matches R's quantile() (type 7)", () => {
  // R: quantile(c(1, 2, 3, 4), c(.25, .5, .75)) → 1.75 2.50 3.25
  assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([1, 2, 3, 4], 0.75), 3.25);
  assert.equal(quantile([7], 0.5), 7);
  assert.ok(Number.isNaN(quantile([], 0.5)));
});

test("cloneSummary: per clone, in the tree's order, outliers last; only mutations in both samples", () => {
  // m1 clone 0 (A 99%, B 98%), m2 clone 1 (40%, 5%), m3 outlier (10%, none in B)
  const data = parseCcf(INDEX, NUMBERS);
  const all = [0, 1, 2];
  const both = cloneSummary(data, all, "A", "B", ["1", "0"]);
  assert.deepEqual(both.map((r) => r.clone), ["1", "0"]);      // m3 has no CCF in B: no outlier row
  assert.equal(both[0].n, 1);
  assert.ok(Math.abs(both[0].x.mid - 0.4037) < 1e-6);
  assert.ok(Math.abs(both[0].y.mid - 0.0512) < 1e-6);

  const one = cloneSummary(data, all, "A", null, ["0", "1"]);  // one sample: the outlier counts
  assert.deepEqual(one.map((r) => r.clone), ["0", "1", "-1"]);
  assert.equal(one[2].y, null);
});

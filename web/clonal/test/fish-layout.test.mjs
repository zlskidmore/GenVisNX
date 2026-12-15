// ═════════════════════════════════════════════════════════════════
//  Tests for fish-layout.js · run from the repository root:
//      node --test web/clonal/test/
// ═════════════════════════════════════════════════════════════════
//
//  Each test's numbers can be checked by hand: a band's height is its
//  CCF, and children sit in the middle of their parent.
// ═════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import {
  childrenOf, cloneOrder, fishLayout, fishPaths, monotoneSlopes, nestColumn, timeColumns,
} from "../js/fish-layout.js";

// Compare decimals to 6 places (0.1 + 0.2 isn't exactly 0.3 in any language)
const near = (actual, expected, what = "") => {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what} ${actual} ≠ ${expected}`);
};
const nearBand = (band, [lo, hi], what) => {
  near(band[0], lo, `${what} bottom`);
  near(band[1], hi, `${what} top`);
};

const CHAIN = { 0: "root", 1: "0", 2: "1" };                 // (((2)1)0)root;


// ─────────────────────────────────────────────────────────────────
//  1. The tree
// ─────────────────────────────────────────────────────────────────
test("childrenOf: children in number order, not text order", () => {
  const children = childrenOf({ 0: "root", 10: "0", 2: "0" });
  assert.deepEqual(children["0"], ["2", "10"]);
  assert.deepEqual(children.root, ["0"]);
});

test("childrenOf: a parent missing from the tree is an error", () => {
  assert.throws(() => childrenOf({ 1: "7" }), /isn't in the tree/);
});

test("cloneOrder: depth first, founder first", () => {
  assert.deepEqual(cloneOrder({ 0: "root", 1: "0", 2: "0", 3: "1" }), ["0", "1", "3", "2"]);
  assert.deepEqual(cloneOrder({ 0: "root", 1: "0", 2: "root" }), ["0", "1", "2"]);
});


// ─────────────────────────────────────────────────────────────────
//  2. Time
// ─────────────────────────────────────────────────────────────────
test("timeColumns: sorted by day; the same day is one column", () => {
  const { columns, notPlaced, evenlySpaced } = timeColumns([
    { sample: "C", day: 420 }, { sample: "A", day: 0 }, { sample: "B1", day: 180 }, { sample: "B2", day: 180 },
  ]);
  assert.deepEqual(columns, [
    { day: 0, samples: ["A"] }, { day: 180, samples: ["B1", "B2"] }, { day: 420, samples: ["C"] },
  ]);
  assert.deepEqual(notPlaced, []);
  assert.equal(evenlySpaced, false);
});

test("timeColumns: a sample with no day is listed, not guessed", () => {
  const { columns, notPlaced } = timeColumns([{ sample: "A", day: 0 }, { sample: "B", day: null }]);
  assert.deepEqual(columns, [{ day: 0, samples: ["A"] }]);
  assert.deepEqual(notPlaced, ["B"]);
});

test("timeColumns: no days at all → evenly spaced, in the given order", () => {
  const { columns, evenlySpaced } = timeColumns([{ sample: "B" }, { sample: "A" }]);
  assert.deepEqual(columns, [{ day: 0, samples: ["B"] }, { day: 1, samples: ["A"] }]);
  assert.equal(evenlySpaced, true);
});


// ─────────────────────────────────────────────────────────────────
//  3. One column: centred nesting
// ─────────────────────────────────────────────────────────────────
test("nestColumn: a chain is bands inside bands, all centred", () => {
  const { bands, fitted } = nestColumn(childrenOf(CHAIN), { 0: 0.95, 1: 0.7, 2: 0.4 });
  nearBand(bands["0"], [0.025, 0.975], "clone 0");
  nearBand(bands["1"], [0.15, 0.85], "clone 1");
  nearBand(bands["2"], [0.3, 0.7], "clone 2");
  assert.deepEqual(fitted, []);
});

test("nestColumn: siblings are stacked from the centre", () => {
  //  clone 0 fills [0, 1]; its children 1 (0.4) and 2 (0.2) take 0.6, centred: 0.2 … 0.8
  const { bands } = nestColumn(childrenOf({ 0: "root", 1: "0", 2: "0" }), { 0: 1, 1: 0.4, 2: 0.2 });
  nearBand(bands["1"], [0.2, 0.6], "clone 1");
  nearBand(bands["2"], [0.6, 0.8], "clone 2");
});

test("nestColumn: children too big for their parent are shrunk, and noted", () => {
  //  clone 0 is 0.5 high; its children want 0.6, so each gets 5/6 of its size
  const { bands, fitted } = nestColumn(childrenOf({ 0: "root", 1: "0", 2: "0" }), { 0: 0.5, 1: 0.4, 2: 0.2 });
  nearBand(bands["0"], [0.25, 0.75], "clone 0");
  nearBand(bands["1"], [0.25, 0.25 + 0.4 * 5 / 6], "clone 1");
  nearBand(bands["2"], [0.25 + 0.4 * 5 / 6, 0.75], "clone 2");
  assert.equal(fitted.length, 1);
  assert.equal(fitted[0].parent, "0");
  near(fitted[0].total, 0.6);
  near(fitted[0].room, 0.5);
});

test("nestColumn: several founders share root, centred together", () => {
  const { bands } = nestColumn(childrenOf({ 0: "root", 1: "0", 2: "root" }), { 0: 0.7, 1: 0.3, 2: 0.25 });
  nearBand(bands["0"], [0.025, 0.725], "founder 0");
  nearBand(bands["2"], [0.725, 0.975], "founder 2");
  nearBand(bands["1"], [0.225, 0.525], "clone 1, inside 0");
});

test("nestColumn: a clone at 0 has a band 0 high (no cut-off)", () => {
  const { bands } = nestColumn(childrenOf(CHAIN), { 0: 0.95, 1: 0.7, 2: 0 });
  near(bands["2"][1] - bands["2"][0], 0, "clone 2 height");
});


// ─────────────────────────────────────────────────────────────────
//  4. The whole fish
// ─────────────────────────────────────────────────────────────────
const TREE = {
  parent: CHAIN,
  ccf: {
    S1: { root: 1, 0: 0.95, 1: 0.70, 2: 0.40 },
    S2a: { root: 1, 0: 0.98, 1: 0.60, 2: 0.04 },     // two samples on day 180 …
    S2b: { root: 1, 0: 0.98, 1: 0.70, 2: 0.06 },     // … become one column at their mean
  },
};
const SAMPLES = [{ sample: "S2a", day: 180 }, { sample: "S1", day: 0 }, { sample: "S2b", day: 180 }];

test("fishLayout: a lead column, then one column per day", () => {
  const fish = fishLayout(TREE, SAMPLES);
  assert.deepEqual(fish.columns, [{ lead: true }, { day: 0, samples: ["S1"] }, { day: 180, samples: ["S2a", "S2b"] }]);
  assert.deepEqual(fish.clones.map((c) => c.clone), ["0", "1", "2"]);
  assert.equal(fish.founders, 1);
});

test("fishLayout: the lead column is every band at 0 height, in the middle", () => {
  for (const clone of fishLayout(TREE, SAMPLES).clones) {
    assert.equal(clone.y0[0], 0.5);
    assert.equal(clone.y1[0], 0.5);
    assert.equal(clone.ccf[0], null);
  }
});

test("fishLayout: same-day samples are averaged", () => {
  const clone1 = fishLayout(TREE, SAMPLES).clones[1];
  near(clone1.ccf[2], 0.65, "clone 1's mean CCF on day 180");
  near(clone1.y1[2] - clone1.y0[2], 0.65, "clone 1's height on day 180");
});

test("fishLayout: one sample still makes a fish (lead + one column)", () => {
  const fish = fishLayout(TREE, [{ sample: "S1", day: 0 }]);
  assert.equal(fish.columns.length, 2);
  nearBand([fish.clones[2].y0[1], fish.clones[2].y1[1]], [0.3, 0.7], "clone 2");
});

test("fishLayout: misfits are noted with their day", () => {
  const tree = { parent: { 0: "root", 1: "0" }, ccf: { S1: { 0: 0.5, 1: 0.52 } } };
  const fish = fishLayout(tree, [{ sample: "S1", day: 30 }]);
  assert.equal(fish.fitted.length, 1);
  assert.equal(fish.fitted[0].day, 30);
  assert.equal(fish.fitted[0].parent, "0");
});



// ─────────────────────────────────────────────────────────────────
//  5. Between the columns
// ─────────────────────────────────────────────────────────────────
test("monotoneSlopes: flat at a peak, and never steeper than either side", () => {
  const m = monotoneSlopes([0, 1, 2, 3], [0, 1, 0.5, 0.5]);
  assert.equal(m[1], 0);                              // a peak
  assert.equal(m[2], 0);                              // the slope changes sign around it
  const rising = monotoneSlopes([0, 1, 2], [0, 1, 3]);
  assert.ok(rising[1] > 0 && rising[1] <= 1);         // ≤ the gentler side's slope
});

test("fishPaths: passes through every column exactly", () => {
  const fish = fishLayout(TREE, SAMPLES);
  const xs = [0, 100, 300];
  const paths = fishPaths(fish, xs, 10);
  for (const clone of fish.clones) {
    for (const [col, x] of xs.entries()) {
      const point = paths[clone.clone].find((p) => p.x === x);
      near(point.y0, clone.y0[col], `clone ${clone.clone} at column ${col}`);
      near(point.y1, clone.y1[col], `clone ${clone.clone} at column ${col}`);
    }
  }
});

test("fishPaths: between columns, every child stays inside its parent and siblings never overlap", () => {
  const tree = {
    parent: { 0: "root", 1: "0", 2: "0", 3: "1" },
    ccf: {
      A: { 0: 1.0, 1: 0.10, 2: 0.80, 3: 0.05 },     // clone 2 big, then gone; clone 1 takes over
      B: { 0: 0.95, 1: 0.90, 2: 0.02, 3: 0.85 },
      C: { 0: 0.99, 1: 0.20, 2: 0.70, 3: 0.10 },
    },
  };
  const fish = fishLayout(tree, [{ sample: "A", day: 0 }, { sample: "B", day: 30 }, { sample: "C", day: 400 }]);
  const paths = fishPaths(fish, [0, 40, 80, 600], 30);
  const at = (clone, k) => paths[clone][k];
  for (let k = 0; k < paths["0"].length; k++) {
    for (const clone of fish.clones) {
      const me = at(clone.clone, k);
      assert.ok(me.y1 >= me.y0 - 1e-9, "a band is never upside down");
      if (clone.parent !== "root") {
        const up = at(clone.parent, k);
        assert.ok(me.y0 >= up.y0 - 1e-9 && me.y1 <= up.y1 + 1e-9, `clone ${clone.clone} inside ${clone.parent}`);
      }
    }
    assert.ok(at("1", k).y1 <= at("2", k).y0 + 1e-9, "siblings 1 and 2 never overlap");
  }
});

test("fishPaths: one sample is the nose and one column", () => {
  const fish = fishLayout(TREE, [{ sample: "S1", day: 0 }]);
  const paths = fishPaths(fish, [0, 60], 6);
  assert.equal(paths["0"].length, 7);
  near(paths["0"][0].y1 - paths["0"][0].y0, 0, "the nose");
  near(paths["0"][6].y1 - paths["0"][6].y0, 0.95, "the sample");
});

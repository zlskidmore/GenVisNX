// ═════════════════════════════════════════════════════════════════
//  Tests for the pure parts of the page (no browser needed)
//
//  Run from the repo root:   node --test web/cn-portal/test/
//  (Node's built-in test runner; nothing to install.)
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { findRow, peakInRange, chromAt, niceCeil, cohortMaxFraction, membersAt } from "../js/data.js";
import { reduceToPixels } from "../js/profile.js";
import { stateToHash, hashToState } from "../js/state.js";


// ─────────────────────────────────────────────────────────────────
//  The worked example from the plan:
//    A gain [10,40)  +  B gain [25,50)
//    → [10,25) 1    [25,40) 2    [40,50) 1
// ─────────────────────────────────────────────────────────────────
const EXAMPLE = {
  start: [10, 25, 40],
  end:   [25, 40, 50],
  gain:  [1, 2, 1],
  loss:  [0, 0, 0],
};

test("findRow: half-open edges", () => {
  assert.equal(findRow(EXAMPLE, 9), -1);     // before everything
  assert.equal(findRow(EXAMPLE, 10), 0);     // start is INCLUDED
  assert.equal(findRow(EXAMPLE, 39), 1);
  assert.equal(findRow(EXAMPLE, 40), 2);     // 40 belongs to the next row (only B)
  assert.equal(findRow(EXAMPLE, 50), -1);    // end is EXCLUDED
});

test("peakInRange: highest row overlapping a window", () => {
  assert.deepEqual(peakInRange(EXAMPLE, "gain", 0, 100), { n: 2, start: 25, end: 40 });
  assert.deepEqual(peakInRange(EXAMPLE, "gain", 40, 45), { n: 1, start: 40, end: 50 });
  assert.equal(peakInRange(EXAMPLE, "gain", 50, 60).n, 0);   // touches the end only
  assert.equal(peakInRange(EXAMPLE, "loss", 0, 100).n, 0);
});

test("reduceToPixels: a narrow peak still gets a whole pixel", () => {
  // 1 pixel = 100 bp; a 1 bp interval of 7 samples at position 250
  const cols = { start: [0, 250, 251], end: [250, 251, 1000], gain: [1, 7, 1], loss: [0, 0, 0] };
  const px = reduceToPixels(cols, (pos) => pos / 100, 0, 10);
  assert.equal(px.gain.length, 10);
  assert.equal(px.gain[2], 7);               // pixel 2 covers 200–300 bp
  assert.equal(px.gain[5], 1);
});

test("reduceToPixels: only the visible range is filled", () => {
  const px = reduceToPixels(EXAMPLE, (pos) => pos, 30, 45);
  assert.equal(px.x0, 30);
  assert.deepEqual(Array.from(px.gain), [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1]);
});

test("chromAt: genome position → chromosome", () => {
  const chroms = [
    { chrom: "chr1", length: 100, offset: 0 },
    { chrom: "chr2", length: 50, offset: 100 },
  ];
  assert.equal(chromAt(chroms, 99).chrom, "chr1");
  assert.equal(chromAt(chroms, 100).chrom, "chr2");
  assert.equal(chromAt(chroms, 150), null);
});

test("niceCeil: tidy axis limits", () => {
  assert.equal(niceCeil(0.12), 0.15);
  assert.equal(niceCeil(0.37), 0.4);
  assert.equal(niceCeil(0), 0.05);
});

test("URL hash round trip", () => {
  const manifest = {
    callers: [{ id: "cnvkit" }, { id: "dragen" }],
    chromosomes: [{ chrom: "chr7", length: 159345973, offset: 0 }],
  };
  const state = { caller: "dragen", chrom: "chr7", domain: [138500000, 142300000],
                  selection: { direction: "loss", pos: 140312000 } };
  assert.deepEqual(hashToState(stateToHash(state), manifest), state);

  // Junk falls back to safe defaults
  assert.deepEqual(hashToState("#caller=nope&chr=chr99", manifest),
                   { caller: "cnvkit", chrom: null, domain: null, selection: null });
});


// ─────────────────────────────────────────────────────────────────
//  The demo files: shape checks, so a bad regeneration is caught
// ─────────────────────────────────────────────────────────────────
const DEMO = new URL("../data/demo/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", DEMO)));

for (const caller of manifest.callers) {
  test(`demo ${caller.id}: rows sorted, non-overlapping, counts within N`, () => {
    const rec = JSON.parse(readFileSync(new URL(caller.recurrence, DEMO)));
    assert.equal(rec.n_profiled, caller.n_profiled);

    for (const [chrom, cols] of Object.entries(rec.chromosomes)) {
      const info = manifest.chromosomes.find((c) => c.chrom === chrom);
      for (let i = 0; i < cols.start.length; i++) {
        assert.ok(cols.start[i] < cols.end[i], `${chrom} row ${i}: empty interval`);
        assert.ok(cols.end[i] <= info.length, `${chrom} row ${i}: past the end`);
        if (i > 0) assert.ok(cols.start[i] >= cols.end[i - 1], `${chrom} row ${i}: overlaps`);
        assert.ok(cols.gain[i] <= caller.n_profiled && cols.loss[i] <= caller.n_profiled);
      }
    }
    assert.ok(cohortMaxFraction(rec, caller.n_profiled) <= 1);
  });
}


// ═════════════════════════════════════════════════════════════════
//  The drill-down: membersAt must agree with the recurrence counts
// ═════════════════════════════════════════════════════════════════

// The worked example as calls, plus two traps:
//   A has a second, overlapping gain (still ONE sample)
//   C has a gain that was FILTERED (never counted)
const CALLS = {
  sample_id: ["A", "B", "A", "C"],
  start:     [10, 25, 29, 40],
  end:       [40, 50, 35, 60],
  direction: ["gain", "gain", "gain", "gain"],
  filter:    ["PASS", "PASS", "PASS", "lowQual"],
};

test("membersAt: the worked example", () => {
  const ids = (pos) => membersAt(CALLS, pos, "gain").map((m) => m.sample_id);
  assert.deepEqual(ids(30), ["A", "B"]);     // A once, despite two calls
  assert.deepEqual(ids(40), ["B"]);          // A ends at 40; C is filtered
  assert.deepEqual(ids(50), []);             // B's end is excluded
  assert.deepEqual(membersAt(CALLS, 30, "loss"), []);
});

test("membersAt: keeps every call of a member for drawing", () => {
  const a = membersAt(CALLS, 30, "gain").find((m) => m.sample_id === "A");
  assert.deepEqual(a.covering, [0, 2]);
  assert.deepEqual(a.calls, [0, 2]);
});

// The key guarantee: for EVERY recurrence row in the demo, the number on
// the plot equals the length of the sample list, at both ends of the row.
for (const caller of manifest.callers) {
  test(`demo ${caller.id}: plotted count == sample list length, everywhere`, () => {
    const rec = JSON.parse(readFileSync(new URL(caller.recurrence, DEMO)));
    let checked = 0;
    for (const [chrom, cols] of Object.entries(rec.chromosomes)) {
      const calls = JSON.parse(readFileSync(new URL(caller.calls.replace("{chrom}", chrom), DEMO)));
      for (let i = 0; i < cols.start.length; i++) {
        for (const dir of ["gain", "loss"]) {
          for (const pos of [cols.start[i], cols.end[i] - 1]) {
            assert.equal(membersAt(calls, pos, dir).length, cols[dir][i],
              `${chrom}:${pos} ${dir}`);
            checked++;
          }
        }
      }
    }
    assert.ok(checked > 10000);
  });
}

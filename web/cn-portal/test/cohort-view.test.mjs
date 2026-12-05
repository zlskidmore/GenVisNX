// ═════════════════════════════════════════════════════════════════
//  cohort-view.test.mjs · The CN page restricted to a cohort
//
//  Run:   node --test web/cn-portal/test/
//
//  THE KEY GUARANTEE (§2): over every sample, the browser's sweep gives
//  EXACTLY the recurrence file the Python side wrote, row for row. So
//  when the page recomputes for a cohort, it's counting the same way.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { restrictCalls, unionIntervals, recurrenceFromCalls, cohortCounts } from "../js/cohort-view.js";
import { findRow, membersInWindow } from "../js/data.js";
import { allRows, rowsMatching } from "../../shared/cohort.js";

const DEMO = new URL("../data/demo/", import.meta.url);
const read = (url) => JSON.parse(readFileSync(url));
const manifest = read(new URL("manifest.json", DEMO));
const cohort = read(new URL("../../data/demo/cohort.json", import.meta.url));

// every chromosome's calls for one caller: { chr1: calls, … }
function allCalls(caller) {
  return Object.fromEntries(manifest.chromosomes.map(({ chrom }) =>
    [chrom, read(new URL(caller.calls.replace("{chrom}", chrom), DEMO))]));
}


// ═════════════════════════════════════════════════════════════════
//  1. Small pieces, by hand
// ═════════════════════════════════════════════════════════════════
test("unionIntervals: overlapping and touching calls merge", () => {
  assert.deepEqual(unionIntervals([[29, 35], [10, 40], [60, 70]]), [[10, 40], [60, 70]]);
  assert.deepEqual(unionIntervals([[10, 20], [20, 30]]), [[10, 30]]);      // touching
  assert.deepEqual(unionIntervals([[10, 20], [21, 30]]), [[10, 20], [21, 30]]);
});

test("restrictCalls: every column, only the kept samples' rows", () => {
  const calls = { sample_id: ["A", "B", "A"], start: [1, 2, 3], end: [4, 5, 6], direction: ["gain", "loss", "loss"], filter: ["PASS", null, "x"] };
  assert.deepEqual(restrictCalls(calls, new Set(["A"])),
    { sample_id: ["A", "A"], start: [1, 3], end: [4, 6], direction: ["gain", "loss"], filter: ["PASS", "x"] });
});

test("recurrenceFromCalls: one vote per sample, every boundary kept, filtered calls ignored", () => {
  //  A loss [10,40) + [29,35)  → merged [10,40)
  //  B loss [40,50)            → starts where A ends: the boundary at 40 stays
  //  C loss [0,100) filtered   → not counted
  //  C gain [20,30)
  const calls = {
    sample_id: ["A", "A", "B", "C", "C"],
    start:     [10, 29, 40, 0, 20],
    end:       [40, 35, 50, 100, 30],
    direction: ["loss", "loss", "loss", "loss", "gain"],
    filter:    ["PASS", "PASS", null, "lowQual", "PASS"],
  };
  assert.deepEqual(recurrenceFromCalls({ chr1: calls }).chromosomes.chr1, {
    start: [10, 20, 30, 40],
    end:   [20, 30, 40, 50],
    gain:  [0, 1, 0, 0],
    loss:  [1, 1, 1, 1],
  });
});

test("recurrenceFromCalls: a chromosome with nothing counted is left out", () => {
  const calls = { sample_id: ["A"], start: [1], end: [2], direction: ["neutral"], filter: ["PASS"] };
  assert.deepEqual(recurrenceFromCalls({ chr1: calls }), { chromosomes: {} });
});


// ═════════════════════════════════════════════════════════════════
//  2. THE KEY GUARANTEE: every sample → exactly the Python file
// ═════════════════════════════════════════════════════════════════
for (const caller of manifest.callers) {
  test(`demo ${caller.id}: browser sweep == recurrence file, row for row`, () => {
    const file = read(new URL(caller.recurrence, DEMO));
    const ours = recurrenceFromCalls(allCalls(caller));
    assert.deepEqual(ours.chromosomes, file.chromosomes);
  });
}


// ═════════════════════════════════════════════════════════════════
//  3. A cohort: counts within N, and plot == samples list, everywhere
// ═════════════════════════════════════════════════════════════════
//
//  For a filtered cohort there's no Python file to compare with, so we
//  check the same promise the page makes: at every row's start and
//  last base, the plotted count equals the number of COHORT samples
//  with a counted call there (one-base windows, as in cn-portal.test).
// ─────────────────────────────────────────────────────────────────
const FILTER = { classification: ["Subtype B"], tissue: ["primary"] };

for (const caller of manifest.callers) {
  test(`demo ${caller.id}, Subtype B primary: plot count == listed samples at every boundary`, () => {
    const rows = rowsMatching(cohort, FILTER);
    const keep = new Set(rows.map((i) => cohort.samples.sample_id[i]));
    const restricted = Object.fromEntries(Object.entries(allCalls(caller))
      .map(([chrom, calls]) => [chrom, restrictCalls(calls, keep)]));
    const rec = recurrenceFromCalls(restricted).chromosomes;
    const { profiled } = cohortCounts(cohort, rows, caller.id);

    for (const [chrom, cols] of Object.entries(rec)) {
      for (let i = 0; i < cols.start.length; i++) {
        for (const pos of [cols.start[i], cols.end[i] - 1]) {
          assert.equal(findRow(cols, pos), i);
          for (const dir of ["gain", "loss"]) {
            const listed = membersInWindow(restricted[chrom], pos, pos + 1, [dir]);
            assert.equal(listed.length, cols[dir][i], `${chrom}:${pos} ${dir}`);
            assert.ok(listed.every((m) => keep.has(m.sample_id)));       // only cohort samples
          }
          assert.ok(cols.gain[i] <= profiled && cols.loss[i] <= profiled);
        }
      }
    }
  });
}

test("demo: the cohort changes the story (8q gain is enriched in Subtype A)", () => {
  const caller = manifest.callers.find((c) => c.id === "cnvkit");
  const chr8 = allCalls(caller).chr8;
  const at8q = (filter) => {
    const rows = filter ? rowsMatching(cohort, filter) : allRows(cohort);
    const keep = new Set(rows.map((i) => cohort.samples.sample_id[i]));
    const cols = recurrenceFromCalls({ chr8: restrictCalls(chr8, keep) }).chromosomes.chr8;
    return cols.gain[findRow(cols, 100e6)] / cohortCounts(cohort, rows, "cnvkit").profiled;
  };
  assert.ok(at8q({ classification: ["Subtype A"] }) > 0.5);
  assert.ok(at8q({ classification: ["Subtype B"] }) < 0.25);
});

test("cohortCounts: whole cohort == the CN manifest's numbers", () => {
  for (const caller of manifest.callers) {
    assert.deepEqual(cohortCounts(cohort, allRows(cohort), caller.id),
      { profiled: caller.n_profiled, failed: caller.n_failed });
  }
});

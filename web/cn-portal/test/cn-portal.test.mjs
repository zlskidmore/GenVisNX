// ═════════════════════════════════════════════════════════════════
//  Tests for the pure parts of the page (no browser needed)
//
//  Run from the repo root:   node --test web/cn-portal/test/
//  (Node's built-in test runner; nothing to install.)
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

import {
  findRow, peakInRange, chromAt, niceCeil, cohortMaxFraction, membersAt, membersInWindow,
  levelAt, nearestBin, neighbourSample,
} from "../js/data.js";
import { reduceToPixels } from "../js/profile.js";
import { stateToHash, hashToState } from "../js/state.js";
import { geneness, visibleGenes, packGenes, clampWindow, shiftWindow, MIN_WINDOW_BP } from "../js/track-layout.js";
import { guidePx } from "../js/hover-guide.js";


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
                  show: "loss", sample: null, cohort: "" };
  assert.deepEqual(hashToState(stateToHash(state), manifest), state);

  // Junk falls back to safe defaults
  assert.deepEqual(hashToState("#caller=nope&chr=chr99", manifest),
                   { caller: "cnvkit", chrom: null, domain: null, show: "both", sample: null, cohort: "" });
});

test("URL hash: the home page's cohort= survives every CN state change", () => {
  const manifest = {
    callers: [{ id: "cnvkit" }],
    chromosomes: [{ chrom: "chr7", length: 159345973, offset: 0 }],
  };
  const cohort = "classification:Subtype%20B;tissue:primary";
  const state = { caller: "cnvkit", chrom: "chr7", domain: [0, 159345973], show: "both", sample: null, cohort };
  const hash = stateToHash(state);
  assert.ok(hash.startsWith(`#cohort=${cohort}&caller=cnvkit`));
  assert.deepEqual(hashToState(hash, manifest), state);
  // a link from the home page has ONLY the cohort: the CN defaults fill in
  assert.equal(hashToState(`#cohort=${cohort}`, manifest).cohort, cohort);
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

// ─────────────────────────────────────────────────────────────────
//  membersInWindow: what the samples panel lists (web/cn-portal-window)
// ─────────────────────────────────────────────────────────────────
//  Same calls, plus D with a LOSS at [45, 55)
const WINDOW_CALLS = {
  sample_id: [...CALLS.sample_id, "D"],
  start:     [...CALLS.start, 45],
  end:       [...CALLS.end, 55],
  direction: [...CALLS.direction, "loss"],
  filter:    [...CALLS.filter, "PASS"],
};
const listed = (lo, hi, dirs) => membersInWindow(WINDOW_CALLS, lo, hi, dirs).map((m) => m.sample_id);

test("membersInWindow: half-open overlap with the window", () => {
  assert.deepEqual(listed(0, 10), []);               // A starts AT 10: no overlap with [0,10)
  assert.deepEqual(listed(0, 11), ["A"]);
  assert.deepEqual(listed(50, 60), ["D"]);           // B ends AT 50: out; C filtered: never listed
  assert.deepEqual(listed(30, 31, ["gain"]), membersAt(WINDOW_CALLS, 30, "gain").map((m) => m.sample_id));
});

test("membersInWindow: losses listed above gains; direction filter", () => {
  assert.deepEqual(listed(0, 100), ["D", "A", "B"]); // D's loss first, then gains by start
  assert.deepEqual(listed(0, 100, ["gain"]), ["A", "B"]);
  assert.deepEqual(listed(0, 100, ["loss"]), ["D"]);
  const a = membersInWindow(WINDOW_CALLS, 0, 100).find((m) => m.sample_id === "A");
  assert.deepEqual(a.inWindow, [0, 2]);              // one row, both of A's calls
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
            // a one-base-pair window must list exactly the same samples
            assert.equal(membersInWindow(calls, pos, pos + 1, [dir]).length, cols[dir][i],
              `window ${chrom}:${pos} ${dir}`);
            checked++;
          }
        }
      }
    }
    assert.ok(checked > 10000);
  });
}


// ═════════════════════════════════════════════════════════════════
//  One sample's evidence (web/cn-portal-sample)
// ═════════════════════════════════════════════════════════════════
const SEGMENTS = { start: [0, 100, 300], end: [100, 300, 400], log2: [0.02, -0.8, 0.5] };
const BINS = { start: [0, 10, 20, 40], end: [10, 20, 30, 50], log2: [0, 0, 0, 0] };

test("levelAt: segment level at a position, 0 outside", () => {
  assert.equal(levelAt(SEGMENTS, 0), 0.02);
  assert.equal(levelAt(SEGMENTS, 100), -0.8);       // start INCLUDED
  assert.equal(levelAt(SEGMENTS, 299), -0.8);
  assert.equal(levelAt(SEGMENTS, 400), 0);          // end EXCLUDED → nothing
  assert.equal(levelAt(null, 50), 0);               // no previous sample
});

test("nearestBin: closest bin middle, including gaps between bins", () => {
  assert.equal(nearestBin(BINS, -5), 0);            // before the first bin
  assert.equal(nearestBin(BINS, 14), 1);            // inside bin 1
  assert.equal(nearestBin(BINS, 33), 2);            // gap: middle 25 is closer than 45
  assert.equal(nearestBin(BINS, 37), 3);            // gap: middle 45 is closer than 25
  assert.equal(nearestBin(BINS, 999), 3);           // after the last bin
  assert.equal(nearestBin({ start: [], end: [], log2: [] }, 5), -1);
});

test("neighbourSample: ↑/↓ stop at the ends; unknown starts at an end", () => {
  const members = ["A", "B", "C"].map((sample_id) => ({ sample_id }));
  assert.equal(neighbourSample(members, "B", 1), "C");
  assert.equal(neighbourSample(members, "B", -1), "A");
  assert.equal(neighbourSample(members, "C", 1), "C");     // no wrapping
  assert.equal(neighbourSample(members, "A", -1), "A");
  assert.equal(neighbourSample(members, "Z", 1), "A");     // not in the list: ↓ → top
  assert.equal(neighbourSample(members, "Z", -1), "C");    //                  ↑ → bottom
  assert.equal(neighbourSample([], "A", 1), null);
});

test("URL hash: the sample round-trips, and odd values are ignored", () => {
  const manifest = {
    callers: [{ id: "cnvkit" }],
    chromosomes: [{ chrom: "chr7", length: 159345973, offset: 0 }],
  };
  const state = {
    caller: "cnvkit", chrom: "chr7", domain: [0, 159345973],
    show: "both", sample: "S075", cohort: "",
  };
  const hash = stateToHash(state);
  assert.match(hash, /&s=S075$/);
  assert.deepEqual(hashToState(hash, manifest), state);
  assert.equal(hashToState("#caller=cnvkit&chr=chr7&s=<b>", manifest).sample, null);
  assert.equal(hashToState("#caller=cnvkit&s=S075", manifest).sample, null);   // no chromosome → no sample
});

// ─────────────────────────────────────────────────────────────────
//  The evidence agrees with the calls: every sample in the 7q loss
//  list has a segment BELOW zero at the selected position.
//  (Evidence files are gitignored; skipped until make_demo.py has run.)
// ─────────────────────────────────────────────────────────────────
const DEMO_DIR = new URL("../data/demo/", import.meta.url);
const EVIDENCE = new URL("samples/cnvkit/chr7/", DEMO_DIR);

test("demo evidence: 7q loss samples all have a negative segment there",
  { skip: !existsSync(EVIDENCE) && "run make_demo.py to create the evidence files" },
  () => {
    const calls = JSON.parse(readFileSync(new URL("calls/cnvkit/chr7.json", DEMO_DIR)));
    const pos = 140240213;
    const members = membersAt(calls, pos, "loss");
    assert.ok(members.length > 50);
    for (const m of members) {
      const evidence = JSON.parse(readFileSync(new URL(`${m.sample_id}.json`, EVIDENCE)));
      const level = levelAt(evidence.segments, pos);
      assert.ok(level < 0, `${m.sample_id}: segment ${level} at ${pos} should be a loss`);
    }
  });


// ═════════════════════════════════════════════════════════════════
//  The chromosome track (web/cn-portal-overview): track-layout.js
// ═════════════════════════════════════════════════════════════════

test("geneness: 0 for wide windows, 1 for narrow, rising in between", () => {
  assert.equal(geneness(159e6), 0);           // a whole chromosome: ideogram
  assert.equal(geneness(30e6), 0);
  assert.equal(geneness(8e6), 1);
  assert.equal(geneness(1e6), 1);             // genes
  const a = geneness(20e6), b = geneness(12e6);
  assert.ok(0 < a && a < b && b < 1);         // rises as the window narrows
  // log scale: halfway in log terms is exactly halfway through the morph
  assert.ok(Math.abs(geneness(Math.sqrt(30e6 * 8e6)) - 0.5) < 1e-9);
});

test("visibleGenes: anything overlapping the window, incl. long genes from the left", () => {
  const genes = { start: [0, 100, 250, 400], end: [1000, 150, 300, 500] };
  assert.deepEqual(visibleGenes(genes, 200, 420), [0, 2, 3]);   // gene 0 spans the whole window
  assert.deepEqual(visibleGenes(genes, 150, 250), [0]);          // half-open: 150 and 250 touch only
  assert.deepEqual(visibleGenes(null, 0, 10), []);
});

test("packGenes: no overlaps in a row; coding genes win when rows run out", () => {
  const items = [
    { key: "A", x0: 0, x1: 50, priority: 1 },
    { key: "B", x0: 20, x1: 80, priority: 2 },     // overlaps A
    { key: "C", x0: 100, x1: 120, priority: 1 },   // fits next to either
  ];
  const two = packGenes(items, 2);
  assert.equal(two.hidden, 0);
  assert.equal(two.rows.get("B"), 0);              // higher priority placed first, top row
  assert.equal(two.rows.get("A"), 1);
  assert.equal(two.rows.get("C"), 0);

  const one = packGenes(items, 1);
  assert.equal(one.hidden, 1);
  assert.ok(!one.rows.has("A"));                   // the lncRNA-like one is left out
  assert.equal(packGenes([{ key: "x", x0: 0, x1: 10, priority: 0 }, { key: "y", x0: 13, x1: 20, priority: 0 }], 1).hidden, 1); // within the gap
});

test("clampWindow: inside the chromosome, never narrower than the minimum", () => {
  assert.deepEqual(clampWindow([500, 100], 1e6), [0, MIN_WINDOW_BP]);           // reversed + too small
  assert.deepEqual(clampWindow([-5e5, 2e6], 1e6), [0, 1e6]);                    // clipped to the ends
  assert.deepEqual(clampWindow([5e5, 5e5 + 10], 1e6), [490005, 510005]);       // widened around the centre
  assert.deepEqual(clampWindow([995000, 999000], 1e6), [980000, 1e6]);          // …but not past the end
});

test("shiftWindow: slides a window, keeps its width, stops at the ends", () => {
  assert.deepEqual(shiftWindow([1000, 2000], 300, 1e6), [1300, 2300]);           // plain slide
  assert.deepEqual(shiftWindow([1000, 2000], -5000, 1e6), [0, 1000]);            // stops at the start
  assert.deepEqual(shiftWindow([998000, 999000], 5000, 1e6), [999000, 1e6]);     // stops at the end
});


// ─────────────────────────────────────────────────────────────────
//  The shared hover line: where (if anywhere) each panel draws it
// ─────────────────────────────────────────────────────────────────
test("guidePx: a position inside the plot → its pixel; outside or nothing → null", () => {
  const x = (bp) => bp / 1000;                     // a stand-in scale: 1 px per kb
  assert.equal(guidePx(x, 250_000, 50, 800), 250);  // inside
  assert.equal(guidePx(x, 10_000, 50, 800), null);  // left of the plot area
  assert.equal(guidePx(x, 900_000, 50, 800), null); // right of it
  assert.equal(guidePx(x, null, 50, 800), null);    // pointer left every panel
  assert.equal(guidePx(null, 250_000, 50, 800), null); // panel not drawn yet
});

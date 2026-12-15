// ═════════════════════════════════════════════════════════════════
//  size-filter.test.mjs · The minimum size for a gain or loss
//
//  Run:   node --test web/cn-portal/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import { labelSmallEvents, sizeFromMb, sizeText } from "../js/size-filter.js";
import { recurrenceFromCalls } from "../js/cohort-view.js";
import { cnRuleArgs, cnRuleLabel, parseCnRule } from "../js/selection.js";
import { hashToState, stateToHash } from "../js/state.js";
import { CALLS } from "./demo-cohort.mjs";

// rows → columns, like the files:  [["S1", 0, 10, "loss", null], …]
const columns = (rows) => ({
  sample_id: rows.map((r) => r[0]),
  start: rows.map((r) => r[1]),
  end: rows.map((r) => r[2]),
  direction: rows.map((r) => r[3]),
  filter: rows.map((r) => r[4] ?? null),
});
const MB = 1e6;
const kept = (calls, min) => labelSmallEvents(calls, min).filter.map((f) => f === null);


// ─────────────────────────────────────────────────────────────────
//  1. Which events are small
// ─────────────────────────────────────────────────────────────────
test("short events are labelled; one exactly at the minimum is kept", () => {
  const calls = columns([
    ["S1", 0, 1 * MB, "loss"],
    ["S1", 10 * MB, 15 * MB, "loss"],
  ]);
  assert.deepEqual(labelSmallEvents(calls, 5 * MB).filter, ["under 5 Mb", null]);
  assert.deepEqual(calls.filter, [null, null]);              // the original is untouched
});

test("0 keeps everything", () => {
  const calls = columns([["S1", 0, 1, "loss"]]);
  assert.equal(labelSmallEvents(calls, 0), calls);
});

test("a short segment inside a big event stays: no hole in the middle", () => {
  //  rows in any order
  const calls = columns([
    ["S1", 8 * MB, 9 * MB, "loss"],
    ["S1", 0, 8 * MB, "loss"],
    ["S1", 9 * MB, 15 * MB, "loss"],
  ]);
  assert.deepEqual(kept(calls, 5 * MB), [true, true, true]);
});

test("segments join only within one sample, one direction, with no gap", () => {
  const start = ["S1", 0, 3 * MB, "loss"];
  const short = [false, false];
  assert.deepEqual(kept(columns([start, ["S2", 3 * MB, 6 * MB, "loss"]]), 5 * MB), short);
  assert.deepEqual(kept(columns([start, ["S1", 3 * MB, 6 * MB, "gain"]]), 5 * MB), short);
  assert.deepEqual(kept(columns([start, ["S1", 3 * MB + 1, 6 * MB, "loss"]]), 5 * MB), short);
});

test("the caller's own filter label stays, and doesn't join events up", () => {
  const calls = columns([
    ["S1", 0, 3 * MB, "loss"],
    ["S1", 3 * MB, 6 * MB, "loss", "lowQual"],
  ]);
  assert.deepEqual(labelSmallEvents(calls, 5 * MB).filter, ["under 5 Mb", "lowQual"]);
});


// ─────────────────────────────────────────────────────────────────
//  2. The counts, against a second way of getting them (the demo's calls)
// ─────────────────────────────────────────────────────────────────
test("at a spot, the count is the samples with a big enough event there", () => {
  const calls = CALLS.chr7;
  const min = 2 * MB;
  const rec = recurrenceFromCalls({ chr7: labelSmallEvents(calls, min) }).chromosomes.chr7;

  for (let pos = MB; pos < 150 * MB; pos += 3.7 * MB) {
    const row = rec.start.findIndex((s, i) => s <= pos && pos < rec.end[i]);
    for (const dir of ["gain", "loss"]) {
      //  slowly: from each call at pos, grow outwards until nothing more touches
      const usable = calls.start.map((_, i) => i).filter((i) =>
        calls.direction[i] === dir && [null, "PASS"].includes(calls.filter[i]));
      const samples = new Set();
      for (const i of usable.filter((k) => calls.start[k] <= pos && pos < calls.end[k])) {
        let [a, b] = [calls.start[i], calls.end[i]];
        for (let grew = true; grew;) {
          grew = false;
          for (const k of usable) {
            if (calls.sample_id[k] !== calls.sample_id[i] || calls.start[k] > b || calls.end[k] < a) continue;
            if (calls.start[k] < a || calls.end[k] > b) grew = true;
            a = Math.min(a, calls.start[k]);
            b = Math.max(b, calls.end[k]);
          }
        }
        if (b - a >= min) samples.add(calls.sample_id[i]);
      }
      assert.equal(row === -1 ? 0 : rec[dir][row], samples.size, `${dir} at ${pos}`);
    }
  }
});


// ─────────────────────────────────────────────────────────────────
//  3. The box, the address, and "Use these samples"
// ─────────────────────────────────────────────────────────────────
test("sizeFromMb / sizeText", () => {
  assert.equal(sizeFromMb("5"), 5 * MB);
  assert.equal(sizeFromMb("0.25"), 250_000);
  for (const off of ["", "0", "-3", "abc", null]) assert.equal(sizeFromMb(off), 0);
  assert.equal(sizeText(250_000), "0.25 Mb");
});

test("the address keeps the size; without one, the remembered size is used", () => {
  const manifest = { callers: [{ id: "cnvkit" }], chromosomes: [] };
  const off = hashToState("", manifest);
  for (const minSize of [0, 250_000, 5 * MB]) {
    const hash = stateToHash({ ...off, minSize });
    assert.equal(hashToState(hash, manifest, 7 * MB).minSize, minSize);
  }
  assert.equal(hashToState("", manifest, 7 * MB).minSize, 7 * MB);
});

test("a selection carries the minimum size it was made with", () => {
  const rule = { caller: "cnvkit", direction: "loss", chrom: "chr5", start: 100 * MB, end: 101 * MB, minSize: 5 * MB };
  assert.deepEqual(parseCnRule(cnRuleArgs(rule)), rule);
  assert.equal(cnRuleLabel(rule, "CNVkit"), "CNVkit loss (at least 5 Mb) in chr5:100.0–101.0 Mb");
  assert.equal(parseCnRule(["cnvkit", "loss", "chr5", "1", "2", "x"]), null);
});

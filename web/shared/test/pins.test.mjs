// ═════════════════════════════════════════════════════════════════
//  pins.test.mjs · Pinned filters and the filter strip's counts
//
//  Run:   node --test web/shared/test/
//
//  Only the PURE parts: the pin list (pins.js §1–2) and the chip
//  counts (filter-strip.js §2). The drawing is checked in the browser.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsePins, togglePinIn, pinnedFields } from "../pins.js";
import { stripCounts } from "../filter-strip.js";
import { facetCounts, filterFields, rowsMatching } from "../cohort.js";

const cohort = JSON.parse(readFileSync(new URL("../../data/demo/cohort.json", import.meta.url)));


// ─────────────────────────────────────────────────────────────────
//  1. The pin list
// ─────────────────────────────────────────────────────────────────
test("parsePins: junk in storage means no pins", () => {
  assert.deepEqual(parsePins(null), []);
  assert.deepEqual(parsePins("not json"), []);
  assert.deepEqual(parsePins('{"a": 1}'), []);
  assert.deepEqual(parsePins('["site", 3, "site", "purity"]'), ["site", "purity"]);
});

test("togglePinIn: pins go on the end; a second click unpins", () => {
  assert.deepEqual(togglePinIn([], "site"), ["site"]);
  assert.deepEqual(togglePinIn(["site"], "purity"), ["site", "purity"]);
  assert.deepEqual(togglePinIn(["site", "purity"], "site"), ["purity"]);
});

test("pinnedFields: pin order, and pins this cohort doesn't have are skipped", () => {
  const fields = pinnedFields(filterFields(cohort), ["purity", "no-such-column", "classification"]);
  assert.deepEqual(fields.map((f) => f.key), ["purity", "classification"]);
  assert.equal(fields[0].type, "numeric");
});


// ─────────────────────────────────────────────────────────────────
//  2. The chip counts
// ─────────────────────────────────────────────────────────────────
test("stripCounts with no `within` is exactly facetCounts", () => {
  const filter = { tissue: ["primary"] };
  assert.deepEqual(stripCounts(cohort, filter, "classification"), facetCounts(cohort, filter, "classification"));
});

test("stripCounts counts only this page's samples (here: the mutation VCF's)", () => {
  const within = rowsMatching(cohort, { "mut:vep": ["profiled"] });
  const counts = stripCounts(cohort, {}, "classification", within);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  assert.equal(total, 160);                         // every sequenced sample has a class
});

test("stripCounts ignores the field's own pick (so the other chips stay useful)", () => {
  const within = rowsMatching(cohort, { "mut:vep": ["profiled"] });
  const none = stripCounts(cohort, {}, "classification", within);
  const pickedA = stripCounts(cohort, { classification: ["Subtype A"] }, "classification", within);
  assert.deepEqual(pickedA, none);
});

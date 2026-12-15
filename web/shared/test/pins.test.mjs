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

import { parsePins, togglePinIn, pinnedFields } from "../pins.js";
import { stripCounts } from "../filter-strip.js";
import { facetCounts, filterFields, rowsMatching } from "../cohort.js";

// ── A tiny made-up cohort: 6 samples, 4 of them sequenced ────────
const cohort = {
  attributes: ["classification", "tissue", "purity"],
  attribute_types: { classification: "category", tissue: "category", purity: "numeric" },
  modules: [{ id: "mut", label: "Mutations", href: "mutation/", callers: [{ id: "vep", label: "VEP VCF" }] }],
  samples: {
    subject_id:     ["P1", "P2", "P3", "P4", "P5", "P6"],
    sample_id:      ["S1", "S2", "S3", "S4", "S5", "S6"],
    classification: ["A", "A", "B", "B", "B", "A"],
    tissue:         ["primary", "metastasis", "primary", "primary", "metastasis", "primary"],
    purity:         [0.5, 0.6, 0.7, null, 0.8, 0.9],
    "mut:vep":      ["profiled", "profiled", "profiled", "profiled", "failed", null],
  },
};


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
  assert.equal(total, 4);                           // every sequenced sample has a class
});

test("stripCounts ignores the field's own pick (so the other chips stay useful)", () => {
  const within = rowsMatching(cohort, { "mut:vep": ["profiled"] });
  const none = stripCounts(cohort, {}, "classification", within);
  const pickedA = stripCounts(cohort, { classification: ["A"] }, "classification", within);
  assert.deepEqual(pickedA, none);
});

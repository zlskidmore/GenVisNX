// ═════════════════════════════════════════════════════════════════
//  filter-bar.test.mjs · What the filter cards SAY (not how they look)
//
//  Run:   node --test web/home/test/
//
//  filter-bar.js draws with the DOM, which Node doesn't have, but its
//  wording and ordering are plain functions: those are tested here.
//  (Its sessionStorage use is wrapped in try/catch, so importing the
//  file in Node is safe.)
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import { cardLines, countMissing, valuesForCard } from "../filter-bar.js";
import { filterFields } from "../../shared/cohort.js";


// ─────────────────────────────────────────────────────────────────
//  A small cohort with one field of each kind
//
//    sample  class  purity  cn:cnvkit
//    S1      B      0.46    profiled
//    S2      A      null    failed
//    S3      B      0.77    profiled
//    S4      C      0.6     null       ← not run
//    S5      B      null    profiled
// ─────────────────────────────────────────────────────────────────
const COHORT = {
  attributes: ["class", "purity"],
  attribute_types: { class: "category", purity: "numeric" },
  modules: [{ id: "cn", label: "Copy number", callers: [{ id: "cnvkit", label: "CNVkit" }] }],
  samples: {
    subject_id: ["P1", "P2", "P3", "P4", "P5"],
    sample_id: ["S1", "S2", "S3", "S4", "S5"],
    class: ["B", "A", "B", "C", "B"],
    purity: [0.46, null, 0.77, 0.6, null],
    "cn:cnvkit": ["profiled", "failed", "profiled", null, "profiled"],
  },
};
const field = (key) => filterFields(COHORT).find((f) => f.key === key);


// ═════════════════════════════════════════════════════════════════
//  1. Collapsed cards
// ═════════════════════════════════════════════════════════════════
test("a category card: how many values, and what's picked", () => {
  assert.deepEqual(cardLines(COHORT, {}, field("class")), {
    summaryLine: "3 values", missingLine: null, pickedLine: null,
  });
  // picked values are listed in the field's own order, not click order
  const picked = cardLines(COHORT, { class: ["C", "A"] }, field("class"));
  assert.equal(picked.pickedLine, "Picked: A, C");
});

test("a numeric card: its range, its missing count, the picked range", () => {
  assert.deepEqual(cardLines(COHORT, {}, field("purity")), {
    summaryLine: "numeric · 0.46–0.77", missingLine: "2 missing", pickedLine: null,
  });
  const picked = cardLines(COHORT, { purity: { min: 0.5, max: 0.77 } }, field("purity"));
  assert.equal(picked.pickedLine, "Range: 0.50–0.77");
});

test("a data-status card never reports 'missing': null there means 'not run'", () => {
  const lines = cardLines(COHORT, {}, field("cn:cnvkit"));
  assert.equal(lines.summaryLine, "3 values");                // profiled, failed, not run
  assert.equal(countMissing(COHORT, "cn:cnvkit"), 1);         // …though the column has a null
});


// ═════════════════════════════════════════════════════════════════
//  2. Open cards: the order of the values
// ═════════════════════════════════════════════════════════════════
test("attribute values: most common first", () => {
  assert.deepEqual(valuesForCard(COHORT, field("class")), ["B", "A", "C"]);   // 3, then 1 and 1 A→Z
});

test("status values keep their fixed order", () => {
  assert.deepEqual(valuesForCard(COHORT, field("cn:cnvkit")), ["profiled", "failed", "not run"]);
});

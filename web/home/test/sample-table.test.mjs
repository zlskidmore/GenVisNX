// ═════════════════════════════════════════════════════════════════
//  sample-table.test.mjs · Sorting the cohort page's table
//
//  Run:   node --test web/home/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import { nextSort, sortRows } from "../sample-table.js";


// ─────────────────────────────────────────────────────────────────
//  Five samples. Row numbers on the left are what sortRows returns.
//
//    row  sample  class  purity  cn:cnvkit
//    0    S10     B      0.5     failed
//    1    S2      null   null    null        ← not run
//    2    S1      A      10      profiled
//    3    S3      B      9       profiled
//    4    S20     A      null    failed
// ─────────────────────────────────────────────────────────────────
const COHORT = {
  attributes: ["class", "purity"],
  attribute_types: { class: "category", purity: "numeric" },
  modules: [{ id: "cn", label: "Copy number", callers: [{ id: "cnvkit", label: "CNVkit" }] }],
  samples: {
    subject_id: ["P1", "P1", "P2", "P2", "P3"],
    sample_id: ["S10", "S2", "S1", "S3", "S20"],
    class: ["B", null, "A", "B", "A"],
    purity: [0.5, null, 10, 9, null],
    "cn:cnvkit": ["failed", null, "profiled", "profiled", "failed"],
  },
};
const ALL = [0, 1, 2, 3, 4];
const up = (key) => sortRows(COHORT, ALL, { key, direction: "ascending" });
const down = (key) => sortRows(COHORT, ALL, { key, direction: "descending" });


test("clicking: ascending, descending, sheet order; a new column starts over", () => {
  const first = nextSort(null, "purity");
  assert.deepEqual(first, { key: "purity", direction: "ascending" });
  const second = nextSort(first, "purity");
  assert.deepEqual(second, { key: "purity", direction: "descending" });
  assert.equal(nextSort(second, "purity"), null);
  assert.deepEqual(nextSort(second, "class"), { key: "class", direction: "ascending" });
});

test("numbers sort as numbers (9 before 10), missing last both ways", () => {
  assert.deepEqual(up("purity"), [0, 3, 2, 1, 4]);
  assert.deepEqual(down("purity"), [2, 3, 0, 1, 4]);
});

test("text sorts naturally: S2 before S10", () => {
  assert.deepEqual(up("sample_id"), [2, 1, 3, 0, 4]);
  assert.deepEqual(down("sample_id"), [4, 0, 3, 1, 2]);
});

test("ties keep sheet order both ways, missing text last", () => {
  assert.deepEqual(up("class"), [2, 4, 0, 3, 1]);
  assert.deepEqual(down("class"), [0, 3, 2, 4, 1]);
});

test("caller status: profiled, failed, not run, and the reverse", () => {
  assert.deepEqual(up("cn:cnvkit"), [2, 3, 0, 4, 1]);
  assert.deepEqual(down("cn:cnvkit"), [1, 0, 4, 2, 3]);
});

test("only the cohort's rows are sorted, and the list given isn't changed", () => {
  const rows = [0, 2, 3];
  assert.deepEqual(sortRows(COHORT, rows, { key: "sample_id", direction: "ascending" }), [2, 3, 0]);
  assert.deepEqual(rows, [0, 2, 3]);
});

test("no sort, or a column this study doesn't have: sheet order", () => {
  assert.deepEqual(sortRows(COHORT, ALL, null), ALL);
  assert.deepEqual(up("stage"), ALL);
});

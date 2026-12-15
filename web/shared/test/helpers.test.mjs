// ═════════════════════════════════════════════════════════════════
//  helpers.test.mjs · The small shared helpers
//
//  Run:   node --test web/shared/test/
//
//  These used to be copied into several modules (docs/redundancy-
//  report.md); now there's one copy each, tested once here.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import { capital, plural } from "../dom.js";
import { isUnnamed, shortName } from "../genome-names.js";
import { clamp01, quantile } from "../stats.js";


test("plural: the count with commas, the word with an s unless 1", () => {
  assert.equal(plural(1, "sample"), "1 sample");
  assert.equal(plural(0, "sample"), "0 samples");
  assert.equal(plural(1284, "subject"), "1,284 subjects");
});

test("capital: the first letter only", () => {
  assert.equal(capital("subclonal"), "Subclonal");
  assert.equal(capital("gain and loss"), "Gain and loss");
});

test("shortName drops a leading chr, and only that", () => {
  assert.equal(shortName("chr9"), "9");
  assert.equal(shortName("chrX"), "X");
  assert.equal(shortName("9"), "9");
});

test("isUnnamed: a gene ID in the name column", () => {
  assert.equal(isUnnamed("ENSG00000272842"), true);
  assert.equal(isUnnamed("TP53"), false);
  assert.equal(isUnnamed("ENSGX"), false);              // ENSG then a digit, as GENCODE writes them
});

test("quantile matches R's quantile(), type 7", () => {
  //  R: quantile(c(1, 2, 3, 4), c(0, .25, .5, .75, 1))  →  1 1.75 2.5 3.25 4
  const x = [1, 2, 3, 4];
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1].map((p) => quantile(x, p)), [1, 1.75, 2.5, 3.25, 4]);
  assert.equal(quantile([7], 0.9), 7);
  assert.ok(Number.isNaN(quantile([], 0.5)));
});

test("clamp01 keeps a number between 0 and 1", () => {
  assert.deepEqual([-0.2, 0, 0.4, 1, 3].map(clamp01), [0, 0, 0.4, 1, 1]);
});

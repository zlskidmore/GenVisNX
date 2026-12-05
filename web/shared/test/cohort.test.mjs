// ═════════════════════════════════════════════════════════════════
//  cohort.test.mjs · The counting behind the home page's tiles
//
//  Run:   node --test web/shared/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  allRows, countSubjects, countSubjectsWithSeveralSamples, moduleCoverage, summarise,
} from "../cohort.js";


// ─────────────────────────────────────────────────────────────────
//  A tiny hand-made cohort: 5 samples, 3 subjects
//
//    sample  subject  cn:cnvkit  cn:dragen     has CN data?
//    S1      P1       profiled   profiled        yes
//    S2      P1       failed     profiled        yes (DRAGEN)
//    S3      P2       failed     null            no
//    S4      P3       profiled   failed          yes
//    S5      P3       null       null            no
// ─────────────────────────────────────────────────────────────────
const TINY = {
  attributes: ["classification"],
  modules: [{
    id: "cn", label: "Copy number", href: "cn-portal/",
    callers: [{ id: "cnvkit", label: "CNVkit" }, { id: "dragen", label: "DRAGEN" }],
  }],
  samples: {
    subject_id:     ["P1", "P1", "P2", "P3", "P3"],
    sample_id:      ["S1", "S2", "S3", "S4", "S5"],
    classification: ["A",  "A",  "B",  "B",  "B"],
    "cn:cnvkit":    ["profiled", "failed", "failed", "profiled", null],
    "cn:dragen":    ["profiled", "profiled", null, "failed", null],
  },
};


// ═════════════════════════════════════════════════════════════════
//  1. Subjects and samples
// ═════════════════════════════════════════════════════════════════
test("allRows: one row number per sample", () => {
  assert.deepEqual(allRows(TINY), [0, 1, 2, 3, 4]);
});

test("countSubjects: distinct subjects, like uniqueN()", () => {
  assert.equal(countSubjects(TINY, allRows(TINY)), 3);
  assert.equal(countSubjects(TINY, [0, 1]), 1);        // two samples, one subject
  assert.equal(countSubjects(TINY, []), 0);
});

test("countSubjectsWithSeveralSamples: only within the rows given", () => {
  assert.equal(countSubjectsWithSeveralSamples(TINY, allRows(TINY)), 2);   // P1 and P3
  assert.equal(countSubjectsWithSeveralSamples(TINY, [0, 2, 3]), 0);       // one each
});


// ═════════════════════════════════════════════════════════════════
//  2. Module coverage
// ═════════════════════════════════════════════════════════════════
test("moduleCoverage: per caller, profiled + failed + not run = all rows", () => {
  const cn = moduleCoverage(TINY, TINY.modules[0], allRows(TINY));
  assert.deepEqual(cn.callers, [
    { id: "cnvkit", label: "CNVkit", profiled: 2, failed: 2, notRun: 1 },
    { id: "dragen", label: "DRAGEN", profiled: 2, failed: 1, notRun: 2 },
  ]);
});

test("moduleCoverage: a sample has data if ANY caller profiled it", () => {
  const cn = moduleCoverage(TINY, TINY.modules[0], allRows(TINY));
  assert.equal(cn.samples, 3);                          // S1, S2, S4
  assert.equal(cn.subjects, 2);                         // P1, P3
});

test("moduleCoverage: a subset of rows counts only those rows", () => {
  const cn = moduleCoverage(TINY, TINY.modules[0], [2, 4]);   // S3, S5: no data
  assert.equal(cn.samples, 0);
  assert.equal(cn.callers[0].failed + cn.callers[0].notRun, 2);
});


// ═════════════════════════════════════════════════════════════════
//  3. The demo cohort agrees with the CN page's own manifest
// ═════════════════════════════════════════════════════════════════
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));

test("demo: tiles agree with the CN page's numbers", () => {
  const cohort = read("../../data/demo/cohort.json");
  const cnPage = read("../../cn-portal/data/demo/manifest.json");
  const summary = summarise(cohort);

  assert.equal(summary.samples, 500);
  const cn = summary.modules.find((m) => m.id === "cn");
  for (const caller of cnPage.callers) {
    const counts = cn.callers.find((c) => c.id === caller.id);
    assert.equal(counts.profiled, caller.n_profiled, `${caller.id} profiled`);
    assert.equal(counts.failed, caller.n_failed, `${caller.id} failed`);
  }
});

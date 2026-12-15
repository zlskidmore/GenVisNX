// ═════════════════════════════════════════════════════════════════
//  study.test.mjs · Which study's files a page loads
//
//  Run:   node --test web/shared/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import { annotationPath, appUrl, DEMO, noDataText, STUDY, studyFromSearch, studyPath } from "../study.js";

test("studyFromSearch: the name in the address, or null", () => {
  assert.equal(studyFromSearch(""), null);
  assert.equal(studyFromSearch("?study=other"), "other");
  assert.equal(studyFromSearch("?study=local"), "local");
  assert.equal(studyFromSearch("?vcf=x.vcf&study=crc_2026"), "crc_2026");
});

test("studyFromSearch: a name can't point outside web/data/", () => {
  for (const bad of ["../x", "a/b", "http://x.com", "", "a.b"]) {
    assert.equal(studyFromSearch(`?study=${encodeURIComponent(bad)}`), null, bad);
  }
});

test("studyPath: each study has its own files", () => {
  assert.equal(studyPath("cohort", "other"), "data/other/cohort.json");
  assert.equal(studyPath("cohort", "local"), "data/local/cohort.json");
  assert.equal(studyPath("cn", "other"), "data/other/cn/manifest.json");
  assert.equal(studyPath("cn", "local"), "data/local/cn/manifest.json");
});

test("appUrl: links stay in the study", () => {
  assert.equal(appUrl("cn-portal/", "local").search, "?study=local");
  assert.equal(appUrl("cn-portal/", "other").search, "?study=other");
});

test("no study in the address, and none built: the demo", () => {
  assert.equal(STUDY, DEMO);                       // Node has no address, so nothing to find
  assert.equal(studyPath("cohort"), "data/demo/cohort.json");
});

test("annotationPath: the demo brings its own gene files, other studies share one folder", () => {
  assert.equal(annotationPath("demo"), "data/demo/annotation/GRCh38/");
  assert.equal(annotationPath("study"), "cn-portal/data/annotation/GRCh38/");
});

test("noDataText: what's missing, and what makes it", () => {
  assert.equal(noDataText("mutations", "genvisnx-mut"),
    "This study has no mutations yet. Make them with genvisnx-mut (README.md, §4).");
});

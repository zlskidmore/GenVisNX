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


// ═════════════════════════════════════════════════════════════════
//  4. The cohort filter (web/cohort-filter)
// ═════════════════════════════════════════════════════════════════
import {
  fieldValues, fieldValue, filterFields, NOT_RUN, rowsMatching, facetCounts, toggleValue, clearField, isFiltered,
  filterToText, textToFilter, cohortTextFromHash, hashWithCohortText, describeFilter,
} from "../cohort.js";

//  The TINY cohort above, with a second attribute and one missing value:
//
//    sample  classification  tissue
//    S1      A               primary
//    S2      A               metastasis
//    S3      B               primary
//    S4      B               null        ← no tissue recorded
//    S5      B               primary
const FILTERABLE = {
  ...TINY,
  attributes: ["classification", "tissue"],
  samples: { ...TINY.samples, tissue: ["primary", "metastasis", "primary", null, "primary"] },
};

test("fieldValues: distinct, sorted, missing left out", () => {
  assert.deepEqual(fieldValues(FILTERABLE, "tissue"), ["metastasis", "primary"]);
  const natural = { samples: { sample_id: ["a", "b", "c", "d"], stage: ["10", "2", "1", "2"] } };
  assert.deepEqual(fieldValues(natural, "stage"), ["1", "2", "10"]);   // 2 before 10
});

test("rowsMatching: OR within an attribute, AND across attributes", () => {
  assert.deepEqual(rowsMatching(FILTERABLE, {}), [0, 1, 2, 3, 4]);                    // everyone
  assert.deepEqual(rowsMatching(FILTERABLE, { classification: ["A"] }), [0, 1]);
  assert.deepEqual(rowsMatching(FILTERABLE, { classification: ["A", "B"] }), [0, 1, 2, 3, 4]);
  assert.deepEqual(rowsMatching(FILTERABLE, { classification: ["B"], tissue: ["primary"] }), [2, 4]);
});

test("rowsMatching: filtering an attribute drops samples missing it", () => {
  assert.deepEqual(rowsMatching(FILTERABLE, { tissue: ["primary", "metastasis"] }), [0, 1, 2, 4]);  // not S4
});

test("facetCounts: each attribute counted under the OTHER attributes' filter", () => {
  const filter = { classification: ["A"], tissue: ["primary"] };
  // classification ignores its own selection: primary samples by class
  assert.deepEqual([...facetCounts(FILTERABLE, filter, "classification")], [["A", 1], ["B", 2]]);
  // tissue ignores its own selection: class A samples by tissue
  assert.deepEqual([...facetCounts(FILTERABLE, filter, "tissue")], [["metastasis", 1], ["primary", 1]]);
});

test("toggleValue / clearField return NEW filters; the last value drops the key", () => {
  const f0 = {};
  const f1 = toggleValue(f0, "tissue", "primary");
  const f2 = toggleValue(f1, "tissue", "metastasis");
  const f3 = toggleValue(f2, "tissue", "primary");
  assert.deepEqual(f0, {});                                     // untouched
  assert.deepEqual(f2, { tissue: ["primary", "metastasis"] });
  assert.deepEqual(f3, { tissue: ["metastasis"] });
  assert.deepEqual(toggleValue(f3, "tissue", "metastasis"), {});
  assert.deepEqual(clearField(f2, "tissue"), {});
  assert.equal(isFiltered(f2), true);
  assert.equal(isFiltered({}), false);
});

test("filterToText: fixed order, encoded values; textToFilter reverses it", () => {
  const filter = { tissue: ["primary"], classification: ["B", "A"] };
  const text = filterToText(filter, FILTERABLE);
  assert.equal(text, "classification:A,B;tissue:primary");      // attribute order, sorted values
  assert.deepEqual(textToFilter(text, FILTERABLE), { classification: ["A", "B"], tissue: ["primary"] });
  assert.equal(filterToText({}, FILTERABLE), "");
});

test("filter text survives values containing separators", () => {
  const odd = { attributes: ["class"], modules: [],
                samples: { sample_id: ["s1", "s2", "s3"], class: ["a,b;c:d", "x & y", "plain"] } };
  const filter = { class: ["a,b;c:d", "x & y"] };
  const text = filterToText(filter, odd);
  assert.equal(text, "class:a%2Cb%3Bc%3Ad,x%20%26%20y");
  assert.deepEqual(textToFilter(text, odd), { class: ["a,b;c:d", "x & y"] });
});

test("textToFilter: unknown attributes, unknown values and broken text are dropped", () => {
  assert.deepEqual(textToFilter("nope:A;classification:A,Z;tissue:%E0%A4%A", FILTERABLE), { classification: ["A"] });
  assert.deepEqual(textToFilter("", FILTERABLE), {});
});

test("hash helpers touch only cohort=, and keep the rest", () => {
  const hash = "#caller=cnvkit&cohort=tissue:primary&chr=chr7";
  assert.equal(cohortTextFromHash(hash), "tissue:primary");
  assert.equal(cohortTextFromHash("#caller=cnvkit"), "");
  assert.equal(hashWithCohortText(hash, "classification:A"), "#cohort=classification:A&caller=cnvkit&chr=chr7");
  assert.equal(hashWithCohortText(hash, ""), "#caller=cnvkit&chr=chr7");
  assert.equal(hashWithCohortText("", ""), "");
});

test("describeFilter: in words, in attribute order", () => {
  assert.equal(describeFilter({ tissue: ["primary"], classification: ["B", "A"] }, FILTERABLE),
    "classification: A or B · tissue: primary");
});

test("demo: Subtype B + primary agrees with the sheet", () => {
  const cohort = read("../../data/demo/cohort.json");
  const rows = rowsMatching(cohort, { classification: ["Subtype B"], tissue: ["primary"] });
  const s = cohort.samples;
  const byHand = s.sample_id.filter((_, i) => s.classification[i] === "Subtype B" && s.tissue[i] === "primary");
  assert.deepEqual(rows.map((i) => s.sample_id[i]), byHand);
  assert.ok(rows.length > 50 && rows.length < 200);
});


// ═════════════════════════════════════════════════════════════════
//  5. Data status as a filter field (web/cohort-summary)
// ═════════════════════════════════════════════════════════════════
//
//    sample  cn:cnvkit  cn:dragen
//    S1      profiled   profiled
//    S2      failed     profiled
//    S3      failed     null       ← "not run"
//    S4      profiled   failed
//    S5      null       null
test("filterFields: attributes first, then one field per module × caller", () => {
  assert.deepEqual(filterFields(FILTERABLE).map((f) => [f.key, f.label, f.group]), [
    ["classification", "classification", null],
    ["tissue", "tissue", null],
    ["cn:cnvkit", "CNVkit", "Copy number"],
    ["cn:dragen", "DRAGEN", "Copy number"],
  ]);
});

test("a null status reads as 'not run'; a null attribute stays missing", () => {
  assert.equal(fieldValue(FILTERABLE, "cn:dragen", 2), NOT_RUN);
  assert.equal(fieldValue(FILTERABLE, "tissue", 3), null);
  // statuses keep a fixed order, not alphabetical
  assert.deepEqual(fieldValues(FILTERABLE, "cn:dragen"), ["profiled", "failed", "not run"]);
});

test("filtering on data status: 'has CNVkit data' and 'DRAGEN never ran'", () => {
  assert.deepEqual(rowsMatching(FILTERABLE, { "cn:cnvkit": ["profiled"] }), [0, 3]);
  assert.deepEqual(rowsMatching(FILTERABLE, { "cn:dragen": [NOT_RUN] }), [2, 4]);
  assert.deepEqual(rowsMatching(FILTERABLE, { classification: ["B"], "cn:dragen": ["profiled", "failed"] }), [3]);
});

test("status fields round-trip through the URL text and read well", () => {
  const filter = { "cn:dragen": [NOT_RUN], classification: ["A"] };
  const text = filterToText(filter, FILTERABLE);
  assert.equal(text, "classification:A;cn%3Adragen:not%20run");
  assert.deepEqual(textToFilter(text, FILTERABLE), { classification: ["A"], "cn:dragen": [NOT_RUN] });
  assert.equal(describeFilter(filter, FILTERABLE), "classification: A · DRAGEN: not run");
});

test("demo: 'CNVkit profiled' gives the CN page's own N", () => {
  const cohort = read("../../data/demo/cohort.json");
  const cnPage = read("../../cn-portal/data/demo/manifest.json");
  const cnvkit = cnPage.callers.find((c) => c.id === "cnvkit");
  assert.equal(rowsMatching(cohort, { "cn:cnvkit": ["profiled"] }).length, cnvkit.n_profiled);
});


// ═════════════════════════════════════════════════════════════════
//  6. Numeric attributes (cohort/csv-numeric)
// ═════════════════════════════════════════════════════════════════
//
//  The engine marks each attribute "numeric" or "category". Until the
//  range slider exists (web/filter-cards), numeric ones are not filter
//  fields: listing every distinct purity as a checkbox would be useless.
import { attributeType } from "../cohort.js";

const WITH_PURITY = {
  ...FILTERABLE,
  attributes: ["classification", "tissue", "purity"],
  attribute_types: { classification: "category", tissue: "category", purity: "numeric" },
  samples: { ...FILTERABLE.samples, purity: [0.46, 0.44, null, 0.77, 0.6] },
};

test("attributeType: read from attribute_types, category when it's absent", () => {
  assert.equal(attributeType(WITH_PURITY, "purity"), "numeric");
  assert.equal(attributeType(WITH_PURITY, "tissue"), "category");
  assert.equal(attributeType(FILTERABLE, "tissue"), "category");   // older cohort.json
});

test("numeric attributes are not filter fields yet, and are ignored in the URL", () => {
  const keys = filterFields(WITH_PURITY).map((f) => f.key);
  assert.ok(!keys.includes("purity"));
  assert.ok(keys.includes("tissue"));
  assert.deepEqual(textToFilter("purity:0.46;tissue:primary", WITH_PURITY), { tissue: ["primary"] });
});

test("demo: purity arrives as numbers, site as a many-valued category", () => {
  const cohort = read("../../data/demo/cohort.json");
  assert.equal(attributeType(cohort, "purity"), "numeric");
  assert.equal(attributeType(cohort, "site"), "category");
  const purity = cohort.samples.purity.filter((p) => p !== null);
  assert.ok(purity.length > 450 && purity.length < 500, "a few purities are missing");
  assert.ok(purity.every((p) => typeof p === "number" && p >= 0.35 && p <= 0.9));
  assert.equal(fieldValues(cohort, "site").length, 12);
});

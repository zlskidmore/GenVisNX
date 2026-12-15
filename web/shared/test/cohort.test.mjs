// ═════════════════════════════════════════════════════════════════
//  cohort.test.mjs · The counting behind the home page's overview strip
//
//  Run:   node --test web/shared/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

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


// ═════════════════════════════════════════════════════════════════
//  6. Numeric attributes (cohort/csv-numeric)
// ═════════════════════════════════════════════════════════════════
//
//  The engine marks each attribute "numeric" or "category".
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

test("filterFields says which fields are numeric", () => {
  assert.deepEqual(filterFields(WITH_PURITY).map((f) => [f.key, f.type]), [
    ["classification", "category"],
    ["tissue", "category"],
    ["purity", "numeric"],
    ["cn:cnvkit", "category"],
    ["cn:dragen", "category"],
  ]);
});


// ═════════════════════════════════════════════════════════════════
//  7. Numeric ranges (web/filter-cards)
// ═════════════════════════════════════════════════════════════════
//
//    sample  classification  purity
//    S1      A               0.46
//    S2      A               0.44
//    S3      B               null      ← no purity
//    S4      B               0.77
//    S5      B               0.6
import {
  isRange, setRange, numericExtent, numericStep, numericValues, formatNumber, histogram,
  rowsMatchingExcept,
} from "../cohort.js";

test("a range keeps values between its ends (both included), never missing", () => {
  assert.deepEqual(rowsMatching(WITH_PURITY, { purity: { min: 0.44, max: 0.6 } }), [0, 1, 4]);
  // AND with a category, like any other field
  assert.deepEqual(rowsMatching(WITH_PURITY, { purity: { min: 0.44, max: 0.6 }, classification: ["B"] }), [4]);
});

test("extent, step and formatting come from the data", () => {
  assert.deepEqual(numericExtent(WITH_PURITY, "purity"), { min: 0.44, max: 0.77 });
  assert.equal(numericStep(WITH_PURITY, "purity"), 0.01);        // 0.46 has 2 decimals
  assert.equal(formatNumber(0.6, 0.01), "0.60");
  const stages = { samples: { sample_id: ["a", "b", "c"], stage: [1, 4, 2] } };
  assert.equal(numericStep(stages, "stage"), 1);
  assert.equal(formatNumber(2, 1), "2");
  const empty = { samples: { sample_id: ["a"], x: [null] } };
  assert.equal(numericExtent(empty, "x"), null);
});

test("setRange: a range covering everything clears the field", () => {
  const narrowed = setRange({}, "purity", { min: 0.45, max: 0.77 }, WITH_PURITY);
  assert.deepEqual(narrowed, { purity: { min: 0.45, max: 0.77 } });
  assert.ok(isRange(narrowed.purity));
  // dragged back to both ends: no filter (so S3, with no purity, comes back)
  assert.deepEqual(setRange(narrowed, "purity", { min: 0.44, max: 0.77 }, WITH_PURITY), {});
});

test("ranges round-trip through the URL text as a..b", () => {
  const filter = { classification: ["A"], purity: { min: 0.45, max: 0.7 } };
  const text = filterToText(filter, WITH_PURITY);
  assert.equal(text, "classification:A;purity:0.45..0.7");
  assert.deepEqual(textToFilter(text, WITH_PURITY), filter);
});

test("odd range text is mended or dropped, never an error", () => {
  const read = (text) => textToFilter(text, WITH_PURITY);
  assert.deepEqual(read("purity:0.7..0.45"), { purity: { min: 0.45, max: 0.7 } });   // swapped
  assert.deepEqual(read("purity:0..1"), {});            // covers everything: no filter
  assert.deepEqual(read("purity:abc..0.5"), {});        // not a number
  assert.deepEqual(read("purity:0.5"), {});             // not a range
  assert.deepEqual(read("purity:0.5.."), {});           // one end missing
  assert.deepEqual(read("tissue:0.1..0.5"), {});        // a category can't take a range
});

test("describeFilter writes a range with the data's precision", () => {
  assert.equal(describeFilter({ purity: { min: 0.5, max: 0.7 } }, WITH_PURITY), "purity: 0.50–0.70");
});

test("rowsMatchingExcept: what a card chooses among", () => {
  const filter = { classification: ["B"], purity: { min: 0.7, max: 0.77 } };
  assert.deepEqual(rowsMatchingExcept(WITH_PURITY, filter, "purity"), [2, 3, 4]);   // all B
  assert.deepEqual(numericValues(WITH_PURITY, "purity", [2, 3, 4]), [0.77, 0.6]);  // S3 has none
});

test("histogram: equal bins, last bin includes its right edge", () => {
  const bins = histogram([0, 1, 2, 9, 10], { min: 0, max: 10 }, 0.1, 5);
  assert.deepEqual(bins.map((b) => b.count), [2, 1, 0, 0, 2]);
  assert.equal(bins[0].x0, 0);
  assert.equal(bins[4].x1, 10);
});

test("histogram: whole numbers with a short span get one bin per number", () => {
  const bins = histogram([1, 2, 2, 4], { min: 1, max: 4 }, 1);
  assert.deepEqual(bins.map((b) => b.count), [1, 2, 0, 1]);
  assert.deepEqual(bins.map((b) => [b.x0, b.x1]), [[0.5, 1.5], [1.5, 2.5], [2.5, 3.5], [3.5, 4.5]]);
});

test("a purity range and a class narrow together", () => {
  // S3 is B but has no purity; S4 (0.77) and S5 (0.6) are B and in the range
  const filter = textToFilter("classification:B;purity:0.6..0.9", WITH_PURITY);
  assert.deepEqual(rowsMatching(WITH_PURITY, filter), [3, 4]);
});

test("histogram: every value lands in a bin, even a column of one value", () => {
  assert.deepEqual(histogram([0.5, 0.5], { min: 0.5, max: 0.5 }, 0.1).map((b) => b.count), [2]);
});


// ═════════════════════════════════════════════════════════════════
//  8. The "Filtered view" banner (web/filtered-banner)
// ═════════════════════════════════════════════════════════════════
//
//  The banner draws one removable item per filterParts() entry, so
//  each entry must carry its field's key (what × removes) and its words.
import { filterParts } from "../cohort.js";
import { bannerCount } from "../cohort-banner.js";

test("filterParts: one part per field, in field order, with its key", () => {
  const filter = { "cn:dragen": [NOT_RUN], purity: { min: 0.5, max: 0.7 }, classification: ["B", "A"] };
  assert.deepEqual(filterParts(filter, WITH_PURITY), [
    { key: "classification", text: "classification: A or B" },
    { key: "purity", text: "purity: 0.50–0.70" },
    { key: "cn:dragen", text: "DRAGEN: not run" },
  ]);
  assert.deepEqual(filterParts({}, WITH_PURITY), []);
});

test("describeFilter is the parts joined", () => {
  const filter = { classification: ["A"], purity: { min: 0.5, max: 0.7 } };
  assert.equal(describeFilter(filter, WITH_PURITY), "classification: A · purity: 0.50–0.70");
});

test("removing a part leaves the others (what × does)", () => {
  const filter = { classification: ["A"], purity: { min: 0.5, max: 0.7 } };
  const [first] = filterParts(filter, WITH_PURITY);
  assert.deepEqual(clearField(filter, first.key), { purity: { min: 0.5, max: 0.7 } });
});

test("bannerCount: thousands separated, noun follows the total", () => {
  assert.equal(bannerCount(27, 500), "27 of 500 samples");
  assert.equal(bannerCount(1, 12000), "1 of 12,000 samples");
});


// ═════════════════════════════════════════════════════════════════
//  9. Module selections: rules (web/cn-selection)
// ═════════════════════════════════════════════════════════════════
//
//  The text side is pure. Evaluating a real CN rule needs CN data, so
//  that's tested in web/cn-portal/test/selection.test.mjs.
import {
  splitCohortText, joinCohortText, parseRuleText, makeRuleText, withRuleRows,
} from "../cohort.js";
import { canEvaluate, rowsAllowedByRules } from "../selections.js";

const RULE = "@cn:cnvkit,gain,chr8,100000000,101000000";

test("splitCohortText / joinCohortText: fields and rules apart, and back", () => {
  const text = `classification:A;${RULE};tissue:primary`;
  assert.deepEqual(splitCohortText(text), { fieldText: "classification:A;tissue:primary", ruleTexts: [RULE] });
  assert.equal(joinCohortText("classification:A", [RULE]), `classification:A;${RULE}`);
  assert.equal(joinCohortText("", [RULE]), RULE);
  assert.equal(joinCohortText("", []), "");
  assert.deepEqual(splitCohortText(""), { fieldText: "", ruleTexts: [] });
});

test("textToFilter ignores rules, so field code never sees them", () => {
  assert.deepEqual(textToFilter(`classification:A;${RULE}`, FILTERABLE), { classification: ["A"] });
});

test("parseRuleText / makeRuleText round-trip, with encoding", () => {
  assert.deepEqual(parseRuleText(RULE),
    { text: RULE, module: "cn", scope: "samples", args: ["cnvkit", "gain", "chr8", "100000000", "101000000"] });
  const odd = makeRuleText("cn", ["a,b", "c;d"]);
  assert.equal(odd, "@cn:a%2Cb,c%3Bd");
  assert.deepEqual(parseRuleText(odd).args, ["a,b", "c;d"]);
  for (const bad of ["cn:x", "@:x", "@cn", "@cn:a,,b", "@cn:%E0"]) {
    assert.equal(parseRuleText(bad), null, bad);
  }
});

//  Rule rows narrow every count, and are never skipped by a card:
//    TINY rows 0..4 = S1..S5; the rule allows S1, S3, S4 (rows 0, 2, 3)
test("rule rows: counted everywhere, invisible to the URL text", () => {
  const filter = withRuleRows({ classification: ["B"] }, new Set([0, 2, 3]));
  assert.deepEqual(rowsMatching(FILTERABLE, filter), [2, 3]);
  // the classification card still skips its OWN field, but not the rule
  assert.deepEqual([...facetCounts(FILTERABLE, filter, "classification")], [["A", 1], ["B", 2]]);
  assert.equal(filterToText(filter, FILTERABLE), "classification:B");
  assert.ok(isFiltered(withRuleRows({}, new Set())));
  // copies (as the cards make them) keep the rule; null removes it
  assert.deepEqual(rowsMatching(FILTERABLE, toggleValue(filter, "classification", "A")), [0, 2, 3]);
  assert.equal(isFiltered(withRuleRows(filter, null)), true);           // the field is still there
  assert.equal(isFiltered(withRuleRows({}, null)), false);
});

test("rowsAllowedByRules: AND across rules, by sample ID", () => {
  const rules = [{ samples: new Set(["S1", "S3", "S4"]) }, { samples: new Set(["S3", "S4", "S5"]) }];
  assert.deepEqual([...rowsAllowedByRules(FILTERABLE, rules)], [2, 3]);
  assert.equal(rowsAllowedByRules(FILTERABLE, []), null);
  assert.ok(canEvaluate("cn"));
  assert.ok(canEvaluate("sv"));
  assert.ok(!canEvaluate("mutations"));
  assert.ok(!canEvaluate("toString"));                                    // not an inherited name
});

test("the banner's parts don't include rules (they come separately)", () => {
  const filter = withRuleRows({ classification: ["A"] }, new Set([0]));
  assert.deepEqual(filterParts(filter, FILTERABLE).map((p) => p.key), ["classification"]);
});


// ═════════════════════════════════════════════════════════════════
//  A rule's scope: samples, or whole subjects  (cohort.js §13, selections.js §2)
// ═════════════════════════════════════════════════════════════════
import { RULE_SCOPES, subjectsOf, widenToSubjects } from "../cohort.js";
import { scopedRule } from "../selections.js";
import { ruleCountText } from "../cohort-banner.js";

test("scope: '.subjects' after the module id; left out means samples", () => {
  const SV = "@sv:BND,chr9,130840112,chr22,23291005";
  assert.equal(parseRuleText(SV).scope, "samples");
  assert.deepEqual(RULE_SCOPES, ["samples", "subjects"]);

  const wide = makeRuleText("sv", ["BND", "chr9", "1"], "subjects");
  assert.equal(wide, "@sv.subjects:BND,chr9,1");
  assert.deepEqual(parseRuleText(wide),
    { text: wide, module: "sv", scope: "subjects", args: ["BND", "chr9", "1"] });

  // the default scope is never written, so older links are unchanged
  assert.equal(makeRuleText("cn", ["x"], "samples"), "@cn:x");

  // a scope we don't know, or two of them, or no module → dropped
  for (const bad of ["@sv.people:x", "@sv.subjects.samples:x", "@.subjects:x"]) {
    assert.equal(parseRuleText(bad), null, bad);
  }
});

//  TINY: S1, S2 → P1   S3 → P2   S4, S5 → P3
test("subjectsOf / widenToSubjects: samples → people → all their samples", () => {
  assert.deepEqual([...subjectsOf(TINY, new Set(["S2", "S4"]))], ["P1", "P3"]);
  assert.deepEqual([...widenToSubjects(TINY, new Set(["S2", "S4"]))], ["S1", "S2", "S4", "S5"]);
  assert.deepEqual([...widenToSubjects(TINY, ["S3"])], ["S3"]);           // one sample, one subject
  assert.deepEqual([...widenToSubjects(TINY, ["NOT-IN-SHEET"])], []);      // unknown: no subject
  assert.deepEqual([...widenToSubjects(TINY, [])], []);
});

test("scopedRule: samples are kept; subjects are widened and say so", () => {
  const result = { label: "SV t(9;22)", samples: new Set(["S2", "S4"]) };

  const narrow = scopedRule(TINY, result, "samples");
  assert.equal(narrow.label, "SV t(9;22)");
  assert.deepEqual([...narrow.samples], ["S2", "S4"]);
  assert.equal(narrow.nSubjects, 2);

  const wide = scopedRule(TINY, result, "subjects");
  assert.equal(wide.label, "Subjects with: SV t(9;22)");
  assert.deepEqual([...wide.samples], ["S1", "S2", "S4", "S5"]);
  assert.equal(wide.nSubjects, 2);
  assert.deepEqual([...result.samples], ["S2", "S4"]);                     // the module's answer untouched
});

test("subjects widen BEFORE the AND with other parts of the cohort", () => {
  //  "Subjects with the SV" AND "classification B": P3's two samples
  //  are both B, P1's are A, so S4 and S5 are left (S5 has no SV itself)
  const wide = scopedRule(TINY, { label: "x", samples: new Set(["S2", "S4"]) }, "subjects");
  const rows = rowsMatching(TINY, withRuleRows({ classification: ["B"] }, rowsAllowedByRules(TINY, [wide])));
  assert.deepEqual(rows.map((i) => TINY.samples.sample_id[i]), ["S4", "S5"]);
});

test("ruleCountText: what one rule alone picks, for its banner item", () => {
  assert.equal(ruleCountText({ scope: "samples", samples: new Set(["a", "b"]) }), "2 samples");
  assert.equal(ruleCountText({ scope: "samples", samples: new Set(["a"]) }), "1 sample");
  assert.equal(ruleCountText({ scope: "subjects", samples: new Set(["a", "b", "c"]), nSubjects: 1 }),
    "1 subject, 3 samples");
});

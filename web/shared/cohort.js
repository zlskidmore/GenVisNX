// ═════════════════════════════════════════════════════════════════
//  cohort.js · Loading cohort.json, and counting things in it
// ═════════════════════════════════════════════════════════════════
//
//  cohort.json is made by the engine (`genvisnx-cohort`) and describes
//  who is in the study: one entry per sample, stored as COLUMNS.
//
//      {
//        cohort: "My cohort", synthetic: false,
//        attributes: ["classification", "tissue", "timepoint", "sex", "purity", "site"],
//        attribute_types: { classification: "category", …, purity: "numeric" },
//        modules: [ { id: "cn", label: "Copy number", href: "cn-portal/",
//                     callers: [ { id: "cnvkit", label: "CNVkit" }, … ] } ],
//        samples: {
//          subject_id: ["P001", "P001", …],
//          sample_id:  ["S001", "S002", …],
//          classification: [...], …,
//          purity:     [0.46, 0.44, null, …]               numbers, not text
//          "cn:cnvkit": ["profiled", "failed", null, …]    null = not run
//        }
//      }
//
//  Column i of every array is the same sample, like the columns of a
//  data.table. A set of samples is just a list of ROW NUMBERS (0, 1, 2…),
//  so the filter (§7) can hand any subset to the same counting functions.
//
//  Every page loads this file: the home page for its numbers, and every
//  page's sidebar for the list of modules.
//
//  Everything below the loading section is PURE (no page, no fetch),
//  so it can be tested in Node:   node --test web/shared/test/
// ═════════════════════════════════════════════════════════════════


import { APP_ROOT, noDataText, studyFile } from "./study.js";


// ─────────────────────────────────────────────────────────────────
//  1. Where things are
// ─────────────────────────────────────────────────────────────────
//
//  study.js knows: web/data/study/, or another folder with ?study=name.
//  (APP_ROOT is passed on, so pages can keep importing it from here.)
export { APP_ROOT };

// The cohort of the study this page is showing
export const COHORT_URL = studyFile("cohort");


// ─────────────────────────────────────────────────────────────────
//  2. Loading (fetched once, then shared by everything on the page)
// ─────────────────────────────────────────────────────────────────
let cohortPromise = null;

// cohort.json, fetched ONCE per page: every caller gets the same promise
export function loadCohort(url = COHORT_URL) {
  if (!cohortPromise) {
    cohortPromise = fetch(url).then((response) => {
      if (response.status === 404) throw new Error(noDataText("samples", "genvisnx-cohort"));
      if (!response.ok) throw new Error(`Couldn't load ${url} (${response.status})`);
      return response.json();
    });
  }
  return cohortPromise;
}


// ─────────────────────────────────────────────────────────────────
//  3. Rows
// ─────────────────────────────────────────────────────────────────

// Every row number: [0, 1, 2, …, n − 1]   (like seq_len(nrow(dt)) in R)
export function allRows(cohort) {
  return cohort.samples.sample_id.map((_, i) => i);
}

// The column name for one module × caller, e.g. "cn:cnvkit"
export function coverageColumn(moduleId, callerId) {
  return `${moduleId}:${callerId}`;
}


// ─────────────────────────────────────────────────────────────────
//  4. Counting subjects and samples
// ─────────────────────────────────────────────────────────────────
//
//  A Set keeps each value once, so its size is the number of distinct
//  values: uniqueN() in data.table.
// ─────────────────────────────────────────────────────────────────
export function countSubjects(cohort, rows) {
  const subjects = cohort.samples.subject_id;
  return new Set(rows.map((i) => subjects[i])).size;
}

// Subjects that gave more than one sample (e.g. diagnosis + relapse)
export function countSubjectsWithSeveralSamples(cohort, rows) {
  const perSubject = new Map();                       // subject → number of samples
  for (const i of rows) {
    const subject = cohort.samples.subject_id[i];
    perSubject.set(subject, (perSubject.get(subject) ?? 0) + 1);
  }
  let n = 0;
  for (const count of perSubject.values()) if (count > 1) n += 1;
  return n;
}


// ─────────────────────────────────────────────────────────────────
//  5. One module's coverage: how many samples have its data?
// ─────────────────────────────────────────────────────────────────
//
//  For each caller:  profiled / failed / not run  (they add up to rows.length)
//  For the module:   samples (and subjects) profiled by AT LEAST ONE caller
//
//      sample   cn:cnvkit  cn:dragen      → has CN data?
//      S001     profiled   profiled         yes
//      S002     failed     profiled         yes  (DRAGEN worked)
//      S003     failed     null             no
// ─────────────────────────────────────────────────────────────────
export function moduleCoverage(cohort, module, rows) {
  const columns = module.callers.map((c) => cohort.samples[coverageColumn(module.id, c.id)]);

  // ── a. per caller ────────────────────────────────────────────
  const callers = module.callers.map((caller, k) => {
    const counts = { id: caller.id, label: caller.label, profiled: 0, failed: 0, notRun: 0 };
    for (const i of rows) {
      const status = columns[k][i];
      if (status === "profiled") counts.profiled += 1;
      else if (status === "failed") counts.failed += 1;
      else counts.notRun += 1;                        // null: never run
    }
    return counts;
  });

  // ── b. the module as a whole ─────────────────────────────────
  const withData = rows.filter((i) => columns.some((col) => col[i] === "profiled"));

  return {
    id: module.id,
    label: module.label,
    href: module.href,
    samples: withData.length,
    subjects: countSubjects(cohort, withData),
    callers,
  };
}


// ─────────────────────────────────────────────────────────────────
//  6. Everything the home page's overview strip needs, in one object
// ─────────────────────────────────────────────────────────────────
export function summarise(cohort, rows = allRows(cohort)) {
  return {
    samples: rows.length,
    subjects: countSubjects(cohort, rows),
    subjectsWithSeveral: countSubjectsWithSeveralSamples(cohort, rows),
    modules: cohort.modules.map((m) => moduleCoverage(cohort, m, rows)),
  };
}


// ═════════════════════════════════════════════════════════════════
//  7. The cohort FILTER: which samples you're looking at
// ═════════════════════════════════════════════════════════════════
//
//  A filter says, for some FIELDS, which values to keep:
//
//      { classification: ["Subtype A", "Subtype B"], "cn:cnvkit": ["profiled"] }
//
//  Meaning: (classification is A OR B) AND (CNVkit profiled the sample).
//    • OR within one field:  ticking a second class widens the cohort
//    • AND across fields:    adding CNVkit narrows it
//    • a field not in the filter keeps everything, missing values too
//    • a field in the filter drops samples with NO value for it
//
//  A NUMERIC field (purity) keeps a RANGE instead of a list of values,
//  both ends included:
//
//      { purity: { min: 0.4, max: 0.94 }, classification: ["Subtype A"] }
//
//  A range that covers every value in the study would keep everyone
//  who HAS a value, which surprises people ("why did 19 samples go?").
//  So a full-width range is never stored: dragging both handles back
//  to the ends clears the field (setRange, §9).
//
//  {} (no fields) is the whole cohort.
//
//  TWO KINDS OF FIELD (filterFields, just below)
//    attributes  from the sample sheet: classification, tissue, …
//    data status one per module × caller, e.g. "cn:cnvkit":
//                profiled / failed / not run. In cohort.json "not run"
//                is null; here it's a real value you can pick, so
//                "samples CNVkit never ran on" is a cohort too.
//
//  Filters are never changed in place: every function returns a NEW
//  object. That makes "what changed?" easy to reason about, the same
//  reason data.table's copy() exists.
// ─────────────────────────────────────────────────────────────────

// ── 7a. The fields you can filter on ─────────────────────────────
//
//   [ { key: "classification", label: "classification", group: null, type: "category" },
//     { key: "purity",         label: "purity",         group: null, type: "numeric" },
//     …,
//     { key: "cn:cnvkit", label: "CNVkit", group: "Copy number", type: "category" }, … ]
//
//   `group` is null for sheet attributes, or the module's label.
//   `type` says how the field is picked: "category" → a list of values
//   to tick; "numeric" → a range. Data statuses are always categories.
export const NOT_RUN = "not run";
const STATUS_ORDER = ["profiled", "failed", NOT_RUN];

// "numeric" or "category". A cohort.json made before attribute_types
// existed has text columns only, so a missing type means category.
export function attributeType(cohort, attr) {
  return cohort.attribute_types?.[attr] ?? "category";
}

// Every field you can filter on: the sheet's attributes first, then one
// "profiled / failed / not run" field per module caller
export function filterFields(cohort) {
  const attributes = cohort.attributes.map((attr) => ({
    key: attr, label: attr, group: null, type: attributeType(cohort, attr),
  }));
  const statuses = cohort.modules.flatMap((m) => m.callers.map((c) => ({
    key: coverageColumn(m.id, c.id), label: c.label, group: m.label, type: "category",
  })));
  return [...attributes, ...statuses];
}

// A data-status column? ("cn:cnvkit"; the sheet can't use ":" in names)
const isStatusField = (key) => key.includes(":");

// The value of one field for row i. A status of null means "not run".
export function fieldValue(cohort, key, i) {
  const value = cohort.samples[key][i];
  return value === null && isStatusField(key) ? NOT_RUN : value;
}

// Is this field numeric? (statuses never are)
export function isNumericField(cohort, key) {
  return !isStatusField(key) && attributeType(cohort, key) === "numeric";
}

// The distinct values of one field, missing values left out.
//   Text attributes are sorted (numeric: true puts "stage 2" before
//   "stage 10", like mixedsort()); numbers are sorted as numbers;
//   statuses keep the order profiled, failed, not run.
export function fieldValues(cohort, key) {
  const present = new Set(allRows(cohort).map((i) => fieldValue(cohort, key, i)));
  present.delete(null);
  if (isStatusField(key)) return STATUS_ORDER.filter((v) => present.has(v));
  if (isNumericField(cohort, key)) return [...present].sort((a, b) => a - b);
  return [...present].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

// Is this selection a range ({min, max}) rather than a list of values?
export function isRange(keep) {
  return keep !== null && typeof keep === "object" && !Array.isArray(keep);
}

// Does one field's selection keep this value? Missing never passes.
function keepsValue(keep, value) {
  if (value === null) return false;
  if (isRange(keep)) return value >= keep.min && value <= keep.max;
  return keep.includes(value);
}

// Does row i pass the filter? `skip` ignores one field (see facetCounts).
//   Module selections (rules, §13) are never skipped: they narrow the
//   cohort before any card counts anything.
function rowPasses(cohort, filter, i, skip = null) {
  const allowed = filter[RULE_ROWS];
  if (allowed && !allowed.has(i)) return false;
  for (const [key, keep] of Object.entries(filter)) {
    if (key === skip) continue;
    if (!keepsValue(keep, fieldValue(cohort, key, i))) return false;
  }
  return true;
}

// The row numbers that pass: dt[classification %in% c(...) & tissue %in% c(...)]
export function rowsMatching(cohort, filter) {
  return allRows(cohort).filter((i) => rowPasses(cohort, filter, i));
}

// The rows that pass every part of the filter EXCEPT one field: what
// that field's card has to choose from (same idea as facetCounts, §8)
export function rowsMatchingExcept(cohort, filter, key) {
  return allRows(cohort).filter((i) => rowPasses(cohort, filter, i, key));
}

// Is anything filtered at all? (a field, or a module selection)
export function isFiltered(filter) {
  return Object.keys(filter).length > 0 || filter[RULE_ROWS] !== undefined;
}


// ─────────────────────────────────────────────────────────────────
//  8. Counts for the filter buttons ("facets")
// ─────────────────────────────────────────────────────────────────
//
//  Next to each value we show how many samples you'd get by picking
//  it, given every OTHER part of the filter. That's why the attribute's
//  own selection is skipped: with "Subtype A" ticked, "Subtype B" still
//  shows its own count, not 0, so you can see what adding it would do.
//
//      filter = { classification: [A], tissue: [primary] }
//      counts for classification → rows with tissue = primary, by class
//      counts for tissue         → rows with class = A, by tissue
// ─────────────────────────────────────────────────────────────────
export function facetCounts(cohort, filter, key) {
  const counts = new Map(fieldValues(cohort, key).map((v) => [v, 0]));
  for (const i of allRows(cohort)) {
    const value = fieldValue(cohort, key, i);
    if (value === null || !rowPasses(cohort, filter, i, key)) continue;
    counts.set(value, counts.get(value) + 1);
  }
  return counts;                                     // Map: value → count
}


// ─────────────────────────────────────────────────────────────────
//  8b. Numeric fields: extent, step, histogram
// ─────────────────────────────────────────────────────────────────
//
//  What a range slider needs to know about a column like purity:
//
//    numericExtent   smallest and largest value in the WHOLE study
//                    (the slider's ends; never moves with the filter)
//    numericStep     how finely values are recorded: 0.01 for 0.62,
//                    1 for whole numbers. The slider moves in these
//                    steps and numbers are shown to that many decimals.
//    histogram       counts per bin, like hist(x, plot = FALSE)$counts
// ─────────────────────────────────────────────────────────────────

// How many samples have NO value in one column (null), e.g. 19 for purity
export function countMissingValues(cohort, key) {
  return cohort.samples[key].filter((v) => v === null).length;
}

// The numbers in one column for some rows, missing values left out
export function numericValues(cohort, key, rows = allRows(cohort)) {
  return rows.map((i) => cohort.samples[key][i]).filter((v) => v !== null);
}

// { min, max } over the whole study, or null if the column is empty
export function numericExtent(cohort, key) {
  const values = numericValues(cohort, key);
  if (!values.length) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
}

// How many decimals a number is written with: 0.62 → 2, 3 → 0
function decimalsOf(x) {
  const text = String(x);
  if (text.includes("e")) return 6;                 // 1e-7: tiny; cap it
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : Math.min(6, text.length - dot - 1);
}

// The step: 10^-(most decimals any value has). purity → 0.01, stage → 1
export function numericStep(cohort, key) {
  const decimals = Math.max(0, ...numericValues(cohort, key).map(decimalsOf));
  return 10 ** -decimals;
}

// Show a number to the step's precision: 0.4 with step 0.01 → "0.40"
export function formatNumber(x, step) {
  return x.toFixed(decimalsOf(step));
}

// Does a range reach both ends of the study's values? (= keeps everyone)
export function coversExtent(range, extent) {
  return range.min <= extent.min && range.max >= extent.max;
}

// Count values into bins between the study's extent.
//
//   Whole numbers with a short span (stage 1–4) get one bin per number,
//   so a bar never mixes 2s and 3s. Anything else gets `nBins` equal
//   bins. The last bin includes its right edge, like hist()'s default.
//
//   Returns [{ x0, x1, count }, …], left to right.
export function histogram(values, extent, step, nBins = 20) {
  const span = extent.max - extent.min;
  const oneBinPerNumber = step >= 1 && span + 1 <= nBins;

  const count = oneBinPerNumber ? span + 1 : (span === 0 ? 1 : nBins);
  const start = oneBinPerNumber ? extent.min - 0.5 : extent.min;
  const width = oneBinPerNumber ? 1 : (span === 0 ? 1 : span / count);

  const bins = Array.from({ length: count }, (_, b) => ({
    x0: start + b * width, x1: start + (b + 1) * width, count: 0,
  }));
  for (const v of values) {
    const b = Math.min(count - 1, Math.max(0, Math.floor((v - start) / width)));
    bins[b].count += 1;
  }
  return bins;
}


// ─────────────────────────────────────────────────────────────────
//  9. Changing the filter
// ─────────────────────────────────────────────────────────────────

// Tick or untick one value. Unticking the last one drops the field.
export function toggleValue(filter, key, value) {
  const current = filter[key] ?? [];
  const next = current.includes(value)
    ? current.filter((v) => v !== value)
    : [...current, value];

  const copy = { ...filter };
  if (next.length) copy[key] = next;
  else delete copy[key];
  return copy;
}

// Keep a numeric field between min and max (both included).
//   A range covering the whole study clears the field instead (§7).
export function setRange(filter, key, range, cohort) {
  const extent = numericExtent(cohort, key);
  if (!extent || coversExtent(range, extent)) return clearField(filter, key);
  return { ...filter, [key]: { min: range.min, max: range.max } };
}

// Remove one field's selection entirely
export function clearField(filter, key) {
  const copy = { ...filter };
  delete copy[key];
  return copy;
}


// ─────────────────────────────────────────────────────────────────
//  10. Filter ⇄ text, for the URL
// ─────────────────────────────────────────────────────────────────
//
//      { classification: ["Subtype A", "Subtype B"], "cn:cnvkit": ["profiled"] }
//                               ⇅
//      classification:Subtype%20A,Subtype%20B;cn%3Acnvkit:profiled
//
//    ;  separates fields      :  a field from its values
//    ,  separates values      .. the two ends of a range:
//
//      { purity: { min: 0.4, max: 0.94 } }   ⇄   purity:0.4..0.94
//
//  Each NAME and VALUE is encodeURIComponent'd, which turns any ; : , &
//  inside it into %3B %3A %2C %26 (that's why "cn:cnvkit" is written
//  cn%3Acnvkit), so the separators stay unambiguous.
//
//  Fields are written in filterFields() order and values in
//  fieldValues() order, so the same cohort always gives the same link.
// ─────────────────────────────────────────────────────────────────
export function filterToText(filter, cohort) {
  const parts = [];
  for (const { key } of filterFields(cohort)) {
    const keep = filter[key];
    if (isRange(keep)) {
      parts.push(`${encodeURIComponent(key)}:${keep.min}..${keep.max}`);
      continue;
    }
    if (!keep?.length) continue;
    const values = fieldValues(cohort, key).filter((v) => keep.includes(v));
    parts.push(`${encodeURIComponent(key)}:${values.map(encodeURIComponent).join(",")}`);
  }
  return parts.join(";");
}

// The reverse. Anything unknown (a field or value this cohort doesn't
// have) is dropped, so an old or hand-edited link never breaks the
// page: it just filters on what still makes sense.
export function textToFilter(text, cohort) {
  const filter = {};
  if (!text) return filter;
  const keys = filterFields(cohort).map((f) => f.key);

  for (const part of text.split(";")) {
    const [rawKey, rawValues = ""] = part.split(":");
    const key = safeDecode(rawKey);
    if (!keys.includes(key)) continue;

    // ── a numeric field: "0.4..0.94" ───────────────────────────
    if (isNumericField(cohort, key)) {
      const range = textToRange(rawValues);
      const extent = numericExtent(cohort, key);
      if (range && extent && !coversExtent(range, extent)) filter[key] = range;
      continue;
    }

    // ── a category: "Subtype%20A,Subtype%20B" ──────────────────
    const known = fieldValues(cohort, key);
    const values = rawValues.split(",").map(safeDecode).filter((v) => known.includes(v));
    if (values.length) filter[key] = values;
  }
  return filter;
}

// "0.4..0.94" → { min: 0.4, max: 0.94 }; anything else → null.
//   Ends given the wrong way round are swapped, not refused.
function textToRange(text) {
  const ends = text.split("..");
  if (ends.length !== 2 || ends.some((end) => end.trim() === "")) return null;
  const [a, b] = ends.map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

// decodeURIComponent throws on a broken "%" sequence; treat that as unknown
function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}


// ─────────────────────────────────────────────────────────────────
//  11. Reading and writing `cohort=` in the address bar
// ─────────────────────────────────────────────────────────────────
//
//  Every page keeps its own settings in the hash too (the CN page has
//  caller=, chr=, …). These two functions touch ONLY the cohort= part,
//  and leave the rest exactly as it was:
//
//      #caller=cnvkit&cohort=tissue:primary&chr=chr7
//                     └──────── ours ─────┘
//
//  We split on "&" ourselves instead of using URLSearchParams, because
//  URLSearchParams would decode the %2C inside a value back into a
//  comma, and then the value couldn't be told from a separator.
// ─────────────────────────────────────────────────────────────────
const COHORT_KEY = "cohort=";

// "#cohort=tissue:primary&chr=chr7" → "tissue:primary" ("" if none)
export function cohortTextFromHash(hash) {
  const part = hash.replace(/^#/, "").split("&").find((p) => p.startsWith(COHORT_KEY));
  return part ? part.slice(COHORT_KEY.length) : "";
}

// The same hash with its cohort part replaced (or removed, when text is ""),
// the cohort always first, every other part kept as it was
export function hashWithCohortText(hash, text) {
  const others = hash.replace(/^#/, "").split("&")
    .filter((p) => p && !p.startsWith(COHORT_KEY));
  const parts = text ? [COHORT_KEY + text, ...others] : others;
  return parts.length ? "#" + parts.join("&") : "";
}


// ─────────────────────────────────────────────────────────────────
//  12. Saying the filter in words
// ─────────────────────────────────────────────────────────────────
//
//  filterParts: one entry per field in the filter, in filterFields()
//  order. The banner (shared/cohort-banner.js) draws each as an item
//  you can remove, which is why the key travels with the words.
//
//    { classification: [A, B], "cn:cnvkit": [profiled], purity: {0.4, 0.9} }
//      → [ { key: "classification", text: "classification: Subtype A or Subtype B" },
//          { key: "purity",         text: "purity: 0.40–0.90" },
//          { key: "cn:cnvkit",      text: "CNVkit: profiled" } ]
//
//  describeFilter: the same, as one line joined with " · ".
// ─────────────────────────────────────────────────────────────────
export function filterParts(filter, cohort) {
  return filterFields(cohort)
    .filter(({ key }) => isRange(filter[key]) || filter[key]?.length)
    .map(({ key, label }) => {
      if (isRange(filter[key])) {
        const step = numericStep(cohort, key);
        const range = `${formatNumber(filter[key].min, step)}–${formatNumber(filter[key].max, step)}`;
        return { key, text: `${label}: ${range}` };
      }
      const values = fieldValues(cohort, key).filter((v) => filter[key].includes(v));
      return { key, text: `${label}: ${values.join(" or ")}` };
    });
}

// The whole filter as one line of text: "tissue: primary · purity: 0.4–0.9"
export function describeFilter(filter, cohort) {
  return filterParts(filter, cohort).map((part) => part.text).join(" · ");
}


// ─────────────────────────────────────────────────────────────────
//  13. Selections from modules: RULES
// ─────────────────────────────────────────────────────────────────
//
//  A module can add to the cohort too: "the samples with a CNVkit gain
//  in chr8:100–101 Mb". That isn't a column of cohort.json, so it's
//  stored as a RULE: a recipe the module can re-run, not a list of IDs.
//
//  In the URL a rule is one more part of cohort=, marked with @ and
//  the module's id, so every link and the sidebar carry it for free:
//
//      cohort=classification:Subtype%20B;@cn:cnvkit,gain,chr8,100000000,101000000
//             └──── a field ───────────┘ └────────────── a rule ─────────────────┘
//
//  Why a rule and not the IDs? It stays short, reads as what you did,
//  and could be re-run on new data. textToFilter() ignores @ parts
//  (they aren't fields), so the field code never sees them.
//
//  WHAT THIS SECTION DOES (pure; the evaluating is shared/selections.js)
//    splitCohortText   "fields;@rule;@rule" → { fieldText, ruleTexts }
//    joinCohortText    the reverse: fields first, then rules
//    parseRuleText     "@cn:a,b" → { module: "cn", scope: "samples", args: ["a", "b"] }
//    makeRuleText      the reverse
//    withRuleRows      attach the rows the rules allow to a filter
//    subjectsOf        sample IDs → the subjects they belong to
//    widenToSubjects   sample IDs → EVERY sample of those subjects
//
//  A RULE'S SCOPE: SAMPLES OR WHOLE SUBJECTS
//    A rule picks samples. Written with ".subjects" after the module
//    id, it picks the SUBJECTS those samples belong to, and with them
//    every one of their samples:
//
//        @sv:BND,chr9,…             the samples that carry the event
//        @sv.subjects:BND,chr9,…    + the other samples of the same people
//
//    The widening is done here and in selections.js, never by the
//    module, so every module's rules can be scoped the same way.
//
//  HOW RULES REACH THE COUNTING: RULE_ROWS
//    Once evaluated, the rules allow some row numbers. That Set rides
//    on the filter object under a Symbol key:
//
//        filter = { classification: ["Subtype B"], [RULE_ROWS]: Set {3, 17, …} }
//
//    rowPasses() checks it (§7), so rowsMatching, facetCounts and
//    everything built on them honour rules with no new arguments. A
//    Symbol key is invisible to Object.keys / Object.entries, so the
//    field code (filterToText, filterParts…) never mistakes it for a
//    field, while { ...filter } copies it along.
// ─────────────────────────────────────────────────────────────────
export const RULE_MARK = "@";
const RULE_ROWS = Symbol("rows allowed by module selections");

// "classification:B;@cn:x;tissue:primary" → { fieldText: "classification:B;tissue:primary",
//                                             ruleTexts: ["@cn:x"] }
export function splitCohortText(text) {
  const parts = (text ?? "").split(";").filter(Boolean);
  return {
    fieldText: parts.filter((p) => !p.startsWith(RULE_MARK)).join(";"),
    ruleTexts: parts.filter((p) => p.startsWith(RULE_MARK)),
  };
}

// The reverse: fields first, then rules in the order they were added
export function joinCohortText(fieldText, ruleTexts = []) {
  return [fieldText, ...ruleTexts].filter(Boolean).join(";");
}

// "@cn:cnvkit,gain,chr8,1,2"
//     → { text, module: "cn", scope: "samples", args: ["cnvkit", "gain", "chr8", "1", "2"] }
// "@sv.subjects:BND,…"
//     → { text, module: "sv", scope: "subjects", args: ["BND", …] }
//
//   Anything that isn't shaped like a rule → null (dropped, like an
//   unknown field), and so is a scope we don't know ("@cn.people:…").
//   Whether the ARGS make sense is the module's call.
export const RULE_SCOPES = ["samples", "subjects"];
const SCOPE_MARK = ".";

export function parseRuleText(text) {
  if (!text?.startsWith(RULE_MARK)) return null;
  const colon = text.indexOf(":");
  if (colon < 2) return null;                       // need "@x:" at least

  // ── "sv.subjects" → module "sv", scope "subjects" ──────────────
  //    (no ".": the default scope, samples)
  const head = safeDecode(text.slice(1, colon));
  if (head === null) return null;
  const [module, scope = "samples", ...extra] = head.split(SCOPE_MARK);
  if (module === "" || extra.length || !RULE_SCOPES.includes(scope)) return null;

  const args = text.slice(colon + 1).split(",").map(safeDecode);
  if (args.some((a) => a === null || a === "")) return null;
  return { text, module, scope, args };
}

// The reverse. Each piece is encoded, so a "," or ";" inside can't
// be mistaken for a separator. The default scope (samples) is left
// out, so older links and new ones read the same.
export function makeRuleText(module, args, scope = "samples") {
  const head = scope === "samples" ? encodeURIComponent(module)
    : `${encodeURIComponent(module)}${SCOPE_MARK}${scope}`;
  return `${RULE_MARK}${head}:${args.map((a) => encodeURIComponent(String(a))).join(",")}`;
}

// A copy of the filter that also allows only these rows (a Set of row
// numbers), or allows any row again when rows is null.
export function withRuleRows(filter, rows) {
  const copy = { ...filter };
  if (rows) copy[RULE_ROWS] = rows;
  else delete copy[RULE_ROWS];
  return copy;
}


// ── Subjects ─────────────────────────────────────────────────────
//
//  sampleIds   any iterable of sample IDs (a Set from an evaluator)
//
//  subjectsOf        → Set of the subject_ids those samples belong to.
//                      A sample not in cohort.json has no subject we
//                      know of, so it adds none.
//  widenToSubjects   → Set of EVERY sample ID of those subjects, the
//                      samples you gave included (if they're known).
//
//  Like R:   subj <- unique(sheet$subject_id[sheet$sample_id %in% ids])
//            sheet$sample_id[sheet$subject_id %in% subj]
// ─────────────────────────────────────────────────────────────────
export function subjectsOf(cohort, sampleIds) {
  const wanted = new Set(sampleIds);
  const { sample_id, subject_id } = cohort.samples;
  const subjects = new Set();
  sample_id.forEach((id, i) => {
    if (wanted.has(id)) subjects.add(subject_id[i]);
  });
  return subjects;
}

export function widenToSubjects(cohort, sampleIds) {
  const subjects = subjectsOf(cohort, sampleIds);
  const { sample_id, subject_id } = cohort.samples;
  return new Set(sample_id.filter((_, i) => subjects.has(subject_id[i])));
}

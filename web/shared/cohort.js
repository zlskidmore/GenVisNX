// ═════════════════════════════════════════════════════════════════
//  cohort.js · Loading cohort.json, and counting things in it
// ═════════════════════════════════════════════════════════════════
//
//  cohort.json is made by the engine (`genvisnx-cohort`) and describes
//  who is in the study: one entry per sample, stored as COLUMNS.
//
//      {
//        cohort: "Synthetic demo cohort", synthetic: true,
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


// ─────────────────────────────────────────────────────────────────
//  1. Where things are
// ─────────────────────────────────────────────────────────────────
//
//  import.meta.url is the address of THIS file (…/web/shared/cohort.js),
//  so "../" is the app's root folder (…/web/) wherever the page lives.
//  Pages in different folders (web/index.html, web/cn-portal/index.html)
//  therefore all find the same files without knowing where they are.
export const APP_ROOT = new URL("../", import.meta.url);

// The only cohort for now: the synthetic demo
export const COHORT_URL = new URL("data/demo/cohort.json", APP_ROOT);


// ─────────────────────────────────────────────────────────────────
//  2. Loading (fetched once, then shared by everything on the page)
// ─────────────────────────────────────────────────────────────────
let cohortPromise = null;

export function loadCohort(url = COHORT_URL) {
  if (!cohortPromise) {
    cohortPromise = fetch(url).then((response) => {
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
//  6. Everything the home page's tiles need, in one object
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
//   [ { key: "classification", label: "classification", group: null },
//     …,
//     { key: "cn:cnvkit", label: "CNVkit", group: "Copy number" }, … ]
//
//   `group` is null for sheet attributes, or the module's label.
//
//   NUMERIC attributes (purity) are left out FOR NOW: a list of every
//   distinct purity value would be a useless filter. They get a range
//   slider in a later branch (web/filter-cards); until then they show
//   in the sample table but can't be filtered on, and a "purity:" in
//   the URL is ignored like any unknown field.
export const NOT_RUN = "not run";
const STATUS_ORDER = ["profiled", "failed", NOT_RUN];

// "numeric" or "category". A cohort.json made before attribute_types
// existed has text columns only, so a missing type means category.
export function attributeType(cohort, attr) {
  return cohort.attribute_types?.[attr] ?? "category";
}

export function filterFields(cohort) {
  const attributes = cohort.attributes
    .filter((attr) => attributeType(cohort, attr) === "category")     // see above
    .map((attr) => ({ key: attr, label: attr, group: null }));
  const statuses = cohort.modules.flatMap((m) => m.callers.map((c) => ({
    key: coverageColumn(m.id, c.id), label: c.label, group: m.label,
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

// The distinct values of one field, missing values left out.
//   Attributes are sorted (numeric: true puts "stage 2" before "stage 10",
//   like mixedsort()); statuses keep the order profiled, failed, not run.
export function fieldValues(cohort, key) {
  const present = new Set(allRows(cohort).map((i) => fieldValue(cohort, key, i)));
  present.delete(null);
  if (isStatusField(key)) return STATUS_ORDER.filter((v) => present.has(v));
  return [...present].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

// Does row i pass the filter? `skip` ignores one field (see facetCounts)
function rowPasses(cohort, filter, i, skip = null) {
  for (const [key, keep] of Object.entries(filter)) {
    if (key === skip) continue;
    if (!keep.includes(fieldValue(cohort, key, i))) return false;
  }
  return true;
}

// The row numbers that pass: dt[classification %in% c(...) & tissue %in% c(...)]
export function rowsMatching(cohort, filter) {
  return allRows(cohort).filter((i) => rowPasses(cohort, filter, i));
}

// Is anything filtered at all?
export function isFiltered(filter) {
  return Object.keys(filter).length > 0;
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
//    ,  separates values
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

    const known = fieldValues(cohort, key);
    const values = rawValues.split(",").map(safeDecode).filter((v) => known.includes(v));
    if (values.length) filter[key] = values;
  }
  return filter;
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

export function cohortTextFromHash(hash) {
  const part = hash.replace(/^#/, "").split("&").find((p) => p.startsWith(COHORT_KEY));
  return part ? part.slice(COHORT_KEY.length) : "";
}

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
//  { classification: [A, B], "cn:cnvkit": [profiled] }
//    → "classification: Subtype A or Subtype B · CNVkit: profiled"
// ─────────────────────────────────────────────────────────────────
export function describeFilter(filter, cohort) {
  return filterFields(cohort)
    .filter(({ key }) => filter[key]?.length)
    .map(({ key, label }) => {
      const values = fieldValues(cohort, key).filter((v) => filter[key].includes(v));
      return `${label}: ${values.join(" or ")}`;
    })
    .join(" · ");
}

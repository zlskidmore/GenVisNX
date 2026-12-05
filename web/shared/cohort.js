// ═════════════════════════════════════════════════════════════════
//  cohort.js · Loading cohort.json, and counting things in it
// ═════════════════════════════════════════════════════════════════
//
//  cohort.json is made by the engine (`genvisnx-cohort`) and describes
//  who is in the study: one entry per sample, stored as COLUMNS.
//
//      {
//        cohort: "Synthetic demo cohort", synthetic: true,
//        attributes: ["classification", "tissue", "timepoint", "sex"],
//        modules: [ { id: "cn", label: "Copy number", href: "cn-portal/",
//                     callers: [ { id: "cnvkit", label: "CNVkit" }, … ] } ],
//        samples: {
//          subject_id: ["P001", "P001", …],
//          sample_id:  ["S001", "S002", …],
//          classification: [...], …,
//          "cn:cnvkit": ["profiled", "failed", null, …]    null = not run
//        }
//      }
//
//  Column i of every array is the same sample, like the columns of a
//  data.table. A set of samples is just a list of ROW NUMBERS (0, 1, 2…),
//  so a filter (next branch) can hand any subset to the same functions.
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

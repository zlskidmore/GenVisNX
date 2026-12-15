// ═════════════════════════════════════════════════════════════════
//  sample-table.js · One row per sample in the current cohort
// ═════════════════════════════════════════════════════════════════
//
//    Subject  Sample  classification  tissue   timepoint  sex  │ Copy number
//                                                              │ CNVkit  DRAGEN
//    P001     S001    Subtype C       primary  diagnosis  XY   │ ✓       ✓
//    P001     S002    Subtype C       primary  relapse    XY   │ ✓       failed
//
//  • Columns: the two IDs, every attribute, then one column per caller
//    of every module (grouped under the module's name).
//  • Rows: only the samples that pass the filter, in sample-sheet order
//    until you sort.
//  • Sorting: click a column's name for ▲ ascending, again for
//    ▼ descending, again for sample-sheet order. Only the list of row
//    numbers is reordered; cohort.json's columns never change.
//  • Numeric attributes (purity) are right-aligned, as numbers in a
//    table usually are, so their decimal points line up.
//  • Status cells: ✓ profiled · "failed" · – not run. The words are in
//    the cells (and in a title on hover), so nothing relies on colour.
//
//  Plain HTML <table>: 500 rows is small for a browser, and a real
//  table can be copied into a spreadsheet and read by a screen reader
//  with no extra work.
// ═════════════════════════════════════════════════════════════════

import { attributeType, coverageColumn } from "../shared/cohort.js";
import { focusedKey, make, restoreFocus } from "../shared/dom.js";


// How each module status is shown
const STATUS = {
  profiled: { text: "✓", title: "profiled", className: "status-ok" },
  failed:   { text: "failed", title: "profiling failed", className: "status-failed" },
  null:     { text: "–", title: "not run", className: "status-none" },
};


// ─────────────────────────────────────────────────────────────────
//  1. Sorting (pure: tested in Node)
// ─────────────────────────────────────────────────────────────────
//
//  A sort is { key, direction }, or null for sample-sheet order:
//
//    key        a column of cohort.samples: "purity", "cn:cnvkit", …
//    direction  "ascending" or "descending" (the words aria-sort uses)
// ─────────────────────────────────────────────────────────────────

// What clicking a column's name does: ascending → descending → sheet order.
// A different column always starts at ascending.
export function nextSort(sort, key) {
  if (sort?.key !== key) return { key, direction: "ascending" };
  if (sort.direction === "ascending") return { key, direction: "descending" };
  return null;
}

// The order caller statuses sort in: alphabetical would put "failed"
// first. null is "not run", a status of its own rather than a gap.
const STATUS_ORDER = ["profiled", "failed", null];

// Every column you can sort by, the same ones header() draws
function sortableColumns(cohort) {
  const statuses = cohort.modules.flatMap((m) => m.callers.map((c) => coverageColumn(m.id, c.id)));
  return { statuses, all: ["subject_id", "sample_id", ...cohort.attributes, ...statuses] };
}

// The row numbers, reordered. Returns a new list; `rows` isn't changed.
//   In R:  rows[order(purity[rows], na.last = TRUE)]
//
//   • numbers as numbers; text naturally, so S2 comes before S10
//   • missing values last, in BOTH directions
//   • ties keep sample-sheet order (JavaScript's sort is stable)
//   • a column this cohort doesn't have (remembered from another
//     study): sample-sheet order
export function sortRows(cohort, rows, sort) {
  const columns = sortableColumns(cohort);
  if (!sort || !columns.all.includes(sort.key)) return rows;

  const values = cohort.samples[sort.key];
  const sign = sort.direction === "descending" ? -1 : 1;

  // ── caller status: by its place in STATUS_ORDER ────────────────
  if (columns.statuses.includes(sort.key)) {
    const place = (i) => STATUS_ORDER.indexOf(values[i] ?? null);
    return [...rows].sort((i, j) => sign * (place(i) - place(j)));
  }

  // ── everything else: compare two values that both exist ────────
  const compare = attributeType(cohort, sort.key) === "numeric"
    ? (a, b) => a - b
    : (a, b) => a.localeCompare(b, undefined, { numeric: true });

  return [...rows].sort((i, j) => {
    const a = values[i];
    const b = values[j];
    if (a === null && b === null) return 0;
    if (a === null) return 1;                  // outside `sign`, so always last
    if (b === null) return -1;
    return sign * compare(a, b);
  });
}


// ─────────────────────────────────────────────────────────────────
//  2. Remembering the sort
// ─────────────────────────────────────────────────────────────────
//
//  Like which filter cards are open, the sort is about YOUR VIEW, not
//  which samples are in the cohort. So it's kept for this browser tab
//  (sessionStorage), not in the URL that you might share.
// ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = "genvisnx.sampleTableSort";

function loadSort() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return null;                               // storage off or junk: sheet order
  }
}

function saveSort(sort) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(sort));
  } catch {
    // private browsing can refuse storage; sorting still works, just unsaved
  }
}

let currentSort = loadSort();


// ─────────────────────────────────────────────────────────────────
//  3. The header: two rows, so callers sit under their module
// ─────────────────────────────────────────────────────────────────
//
//    ┌─────────┬────────┬──────┬──────────────────┐
//    │ Subject │ Sample │ …    │   Copy number    │   ← row 1
//    │         │        │      ├────────┬─────────┤
//    │         │        │      │ CNVkit │ DRAGEN  │   ← row 2
//    └─────────┴────────┴──────┴────────┴─────────┘
//
//  rowSpan = 2 makes the left cells cover both rows; colSpan makes
//  the module name stretch over its callers.
//
//  Every column name is a real <button>, so it works from the keyboard.
//  aria-sort on the sorted column tells a screen reader the direction;
//  the ▲/▼ shows it. Module names cover several columns, so they don't
//  sort.
// ─────────────────────────────────────────────────────────────────
const ARROW = { ascending: "▲", descending: "▼" };

function sortableHeader(key, label, className, onSort) {
  const th = make("th", className);
  th.scope = "col";
  const button = make("button", "sort-button", label);
  button.type = "button";
  button.dataset.focusKey = `${key}|sort`;     // see restoreFocus in shared/dom.js
  button.addEventListener("click", () => onSort(key));

  if (currentSort?.key === key) {
    th.setAttribute("aria-sort", currentSort.direction);
    const arrow = make("span", "sort-arrow", ARROW[currentSort.direction]);
    arrow.setAttribute("aria-hidden", "true"); // aria-sort already says it
    button.append(arrow);
  }
  th.append(button);
  return th;
}

function header(cohort, onSort) {
  const top = make("tr");
  const bottom = make("tr");

  const spanning = (key, label) => {
    const th = sortableHeader(key, label, null, onSort);
    th.rowSpan = 2;
    return th;
  };
  top.append(spanning("subject_id", "Subject"), spanning("sample_id", "Sample"));
  for (const attr of cohort.attributes) top.append(spanning(attr, attr));

  for (const module of cohort.modules) {
    const group = make("th", "module-group", module.label);
    group.colSpan = module.callers.length;
    group.scope = "colgroup";
    top.append(group);
    for (const caller of module.callers) {
      bottom.append(sortableHeader(coverageColumn(module.id, caller.id), caller.label, "status", onSort));
    }
  }

  const thead = make("thead");
  thead.append(top, bottom);
  return thead;
}


// ─────────────────────────────────────────────────────────────────
//  4. The body: one <tr> per row number in `rows`
// ─────────────────────────────────────────────────────────────────
function body(cohort, rows) {
  const s = cohort.samples;

  // the status columns, looked up once instead of once per row
  const statusColumns = cohort.modules.flatMap((m) =>
    m.callers.map((c) => s[coverageColumn(m.id, c.id)]));

  const tbody = make("tbody");
  for (const i of rows) {
    const tr = make("tr");
    tr.append(make("td", null, s.subject_id[i]));

    const sample = make("th", null, s.sample_id[i]);          // the row's name
    sample.scope = "row";
    tr.append(sample);

    for (const attr of cohort.attributes) {
      const classes = [];
      if (attributeType(cohort, attr) === "numeric") classes.push("num");
      if (s[attr][i] === null) classes.push("missing");
      tr.append(make("td", classes.join(" ") || null, s[attr][i] ?? "–"));
    }
    for (const column of statusColumns) {
      const look = STATUS[column[i]] ?? STATUS.null;
      const td = make("td", `status ${look.className}`, look.text);
      td.title = look.title;
      tr.append(td);
    }
    tbody.append(tr);
  }
  return tbody;
}


// ─────────────────────────────────────────────────────────────────
//  5. Draw the whole table
// ─────────────────────────────────────────────────────────────────
//
//  rows  the cohort's row numbers, in sample-sheet order
//
//  Sorting redraws THIS TABLE only, always starting from `rows`, so
//  sheet order is never lost. Afterwards:
//    • focus returns to the column you clicked (its button is new)
//    • the box stays scrolled sideways where it was, but goes back to
//      the top, where the start of the new order is
// ─────────────────────────────────────────────────────────────────
export function renderSampleTable(container, cohort, rows) {
  if (!rows.length) {
    container.replaceChildren(make("p", "empty-note", "No samples match this filter."));
    return;
  }

  const onSort = (key) => {
    const scrollLeft = container.scrollLeft;
    const wasFocused = focusedKey(container);

    currentSort = nextSort(currentSort, key);
    saveSort(currentSort);
    renderSampleTable(container, cohort, rows);

    restoreFocus(container, wasFocused, "sort");
    container.scrollTo(scrollLeft, 0);
  };

  const table = make("table", "samples-table");
  table.append(header(cohort, onSort), body(cohort, sortRows(cohort, rows, currentSort)));
  container.replaceChildren(table);
}

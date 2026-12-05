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
//  • Rows: only the samples that pass the filter, in sample-sheet order.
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


// Make an element with a class and (optionally) text
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// How each module status is shown
const STATUS = {
  profiled: { text: "✓", title: "profiled", className: "status-ok" },
  failed:   { text: "failed", title: "profiling failed", className: "status-failed" },
  null:     { text: "–", title: "not run", className: "status-none" },
};


// ─────────────────────────────────────────────────────────────────
//  1. The header: two rows, so callers sit under their module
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
// ─────────────────────────────────────────────────────────────────
function header(cohort) {
  const top = make("tr");
  const bottom = make("tr");

  const spanning = (text, className) => {
    const th = make("th", className, text);
    th.rowSpan = 2;
    th.scope = "col";
    return th;
  };
  top.append(spanning("Subject"), spanning("Sample"));
  for (const attr of cohort.attributes) top.append(spanning(attr));

  for (const module of cohort.modules) {
    const group = make("th", "module-group", module.label);
    group.colSpan = module.callers.length;
    group.scope = "colgroup";
    top.append(group);
    for (const caller of module.callers) {
      const th = make("th", "status", caller.label);
      th.scope = "col";
      bottom.append(th);
    }
  }

  const thead = make("thead");
  thead.append(top, bottom);
  return thead;
}


// ─────────────────────────────────────────────────────────────────
//  2. The body: one <tr> per row number in `rows`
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
//  3. Draw the whole table
// ─────────────────────────────────────────────────────────────────
export function renderSampleTable(container, cohort, rows) {
  if (!rows.length) {
    container.replaceChildren(make("p", "empty-note", "No samples match this filter."));
    return;
  }
  const table = make("table", "samples-table");
  table.append(header(cohort), body(cohort, rows));
  container.replaceChildren(table);
}

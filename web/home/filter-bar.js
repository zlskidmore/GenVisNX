// ═════════════════════════════════════════════════════════════════
//  filter-bar.js · The cohort at a glance, and where you choose it
// ═════════════════════════════════════════════════════════════════
//
//  One small card per field. Each value is a row you can click:
//
//    ┌ classification ─────────────────── clear ┐
//    │ ✓ Subtype B   ██████████████░░░░   146 / 152 │  ← picked
//    │   Subtype A   █████░░░░░░░░░░░░░░   56 / 201 │
//    │   Subtype C   ███░░░░░░░░░░░░░░░░   37 / 147 │
//    └──────────────────────────────────────────────┘
//
//    ░ the faint bar   that value in the WHOLE study (never changes)
//    █ the solid bar   how many samples you'd have if you picked it,
//                      given the rest of the filter (facetCounts)
//
//  So with "primary" picked, the classification card shows how much of
//  each class is primary: the shape of the cohort, in one glance.
//
//  Cards come in two groups:
//    Sample attributes   from the sample sheet (classification, tissue, …)
//    <module> data       one card per caller: profiled / failed / not run
//
//  Picking: two values in one card = either one (OR); values in
//  different cards = both (AND).
//
//  This file only DRAWS. It calls onChange(newFilter), and main.js
//  writes it to the URL, which redraws the page.
// ═════════════════════════════════════════════════════════════════

import { clearField, facetCounts, fieldValues, filterFields, toggleValue } from "../shared/cohort.js";


// ─────────────────────────────────────────────────────────────────
//  1. Small helpers
// ─────────────────────────────────────────────────────────────────
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const formatCount = (n) => n.toLocaleString("en-US");


// ─────────────────────────────────────────────────────────────────
//  2. One value: a row that is also a toggle button
// ─────────────────────────────────────────────────────────────────
//
//  scaleMax  the field's largest WHOLE-study count: it fills the bar
//            width, so every row in a card shares one scale
// ─────────────────────────────────────────────────────────────────
function valueRow({ value, count, whole, scaleMax, picked, onClick }) {
  const row = make("button", "facet-row");
  row.type = "button";
  row.setAttribute("aria-pressed", String(picked));
  // what a screen reader says: "Subtype B, 146 of 152 samples" (+ "pressed")
  row.setAttribute("aria-label", `${value}, ${formatCount(count)} of ${formatCount(whole)} samples`);
  if (count === 0) row.classList.add("empty");
  row.addEventListener("click", onClick);

  // ── the bar: faint whole-study bar, solid in-cohort bar on top ─
  const bar = make("span", "facet-bar");
  const wholeBar = make("span", "facet-bar-whole");
  const fillBar = make("span", "facet-bar-fill");
  wholeBar.style.width = `${(100 * whole / scaleMax).toFixed(1)}%`;
  fillBar.style.width = `${(100 * count / scaleMax).toFixed(1)}%`;
  bar.append(wholeBar, fillBar);

  // ── the figures: "146 / 152", or just "152" when nothing's left out ─
  const figures = make("span", "facet-count", formatCount(count));
  if (count !== whole) figures.append(make("span", "facet-of", ` / ${formatCount(whole)}`));

  row.append(
    make("span", "facet-check", picked ? "✓" : ""),
    make("span", "facet-value", value),
    bar,
    figures,
  );
  return row;
}


// ─────────────────────────────────────────────────────────────────
//  3. One field: a card of value rows
// ─────────────────────────────────────────────────────────────────
function fieldCard(cohort, filter, field, onChange) {
  const picked = filter[field.key] ?? [];
  const counts = facetCounts(cohort, filter, field.key);   // given the rest of the filter
  const whole = facetCounts(cohort, {}, field.key);        // the whole study
  const scaleMax = Math.max(1, ...whole.values());

  // ── header: name, and "clear" when something is picked ───────
  //    role="group" + aria-labelledby: a screen reader announces
  //    "classification, group" before the rows
  const card = make("section", "facet");
  card.setAttribute("role", "group");
  const title = make("h3", "facet-name", field.label);
  title.id = `facet-${field.key.replace(/\W/g, "-")}`;
  card.setAttribute("aria-labelledby", title.id);

  const header = make("div", "facet-header");
  header.append(title);
  if (picked.length) {
    const clear = make("button", "facet-clear", "clear");
    clear.type = "button";
    clear.setAttribute("aria-label", `Clear the ${field.label} filter`);
    clear.addEventListener("click", () => onChange(clearField(filter, field.key)));
    header.append(clear);
  }
  card.append(header);

  // ── one row per value ────────────────────────────────────────
  for (const value of fieldValues(cohort, field.key)) {
    card.append(valueRow({
      value,
      count: counts.get(value),
      whole: whole.get(value),
      scaleMax,
      picked: picked.includes(value),
      onClick: () => onChange(toggleValue(filter, field.key, value)),
    }));
  }
  return card;
}


// ─────────────────────────────────────────────────────────────────
//  4. Draw every card, grouped: attributes, then each module's data
// ─────────────────────────────────────────────────────────────────
export function renderFilterBar(container, cohort, filter, onChange) {
  const fields = filterFields(cohort);

  // ── group the fields: null → "Sample attributes" ─────────────
  const groups = new Map();
  for (const field of fields) {
    const name = field.group ? `${field.group} data` : "Sample attributes";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(field);
  }

  const sections = [];
  for (const [name, groupFields] of groups) {
    const heading = make("h3", "facet-group", name);
    const cards = make("div", "facets");
    cards.append(...groupFields.map((field) => fieldCard(cohort, filter, field, onChange)));
    sections.push(heading, cards);
  }
  container.replaceChildren(...sections);
}

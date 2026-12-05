// ═════════════════════════════════════════════════════════════════
//  filter-bar.js · One row of buttons per attribute; click to filter
// ═════════════════════════════════════════════════════════════════
//
//    classification  [Subtype A 198] [Subtype B 152] [Subtype C 150]
//    tissue          [metastasis 80]  [primary 420]
//    timepoint       [diagnosis 427]  [relapse 73]
//    sex             [XX 251]         [XY 249]
//
//  • A pressed button is part of the filter. Press a second value of
//    the same attribute to add it (OR); press values in another row to
//    narrow further (AND).
//  • The number on each button is how many samples you'd have if you
//    picked it, given the rest of the filter (facetCounts in cohort.js).
//    A value at 0 is dimmed: picking it would leave nothing, unless you
//    also pick another value in its row.
//  • "clear" at the end of a row removes that row's selection.
//
//  This file only DRAWS. It never changes the filter itself: it calls
//  onChange(newFilter) and main.js decides what happens (it writes the
//  URL, and the URL redraws the page).
// ═════════════════════════════════════════════════════════════════

import { attributeValues, clearAttribute, facetCounts, toggleValue } from "../shared/cohort.js";


// Make an element with a class and (optionally) text
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}


// ─────────────────────────────────────────────────────────────────
//  Draw every row
// ─────────────────────────────────────────────────────────────────
export function renderFilterBar(container, cohort, filter, onChange) {
  const rows = cohort.attributes.map((attr) => {
    const selected = filter[attr] ?? [];
    const counts = facetCounts(cohort, filter, attr);

    // ── a. the attribute's name ────────────────────────────────
    //    role="group" + aria-labelledby: a screen reader says
    //    "classification, group" before reading the buttons
    const row = make("div", "facet");
    row.setAttribute("role", "group");
    const label = make("span", "facet-name", attr);
    label.id = `facet-${attr}`;
    row.setAttribute("aria-labelledby", label.id);
    row.append(label);

    // ── b. one toggle button per value ─────────────────────────
    const buttons = make("div", "facet-values");
    for (const value of attributeValues(cohort, attr)) {
      const count = counts.get(value);
      const button = make("button", "chip");
      button.type = "button";
      button.setAttribute("aria-pressed", String(selected.includes(value)));
      if (count === 0) button.classList.add("empty");
      // what a screen reader says: "Subtype B, 146 samples" (+ "pressed")
      button.setAttribute("aria-label", `${value}, ${count.toLocaleString("en-US")} samples`);
      button.append(make("span", "chip-value", value), make("span", "chip-count", count.toLocaleString("en-US")));
      button.addEventListener("click", () => onChange(toggleValue(filter, attr, value)));
      buttons.append(button);
    }

    // ── c. "clear", only when this row has a selection ─────────
    if (selected.length) {
      const clear = make("button", "facet-clear", "clear");
      clear.type = "button";
      clear.setAttribute("aria-label", `Clear the ${attr} filter`);
      clear.addEventListener("click", () => onChange(clearAttribute(filter, attr)));
      buttons.append(clear);
    }

    row.append(buttons);
    return row;
  });

  container.replaceChildren(...rows);
}

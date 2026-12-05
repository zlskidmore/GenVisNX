// ═════════════════════════════════════════════════════════════════
//  filter-strip.js · Your pinned filters, at the top of a module page
// ═════════════════════════════════════════════════════════════════
//
//  The home page has every filter. A module page has only the ones
//  you PINNED there (shared/pins.js), as one compact strip:
//
//    ┌────────────────────────────────────────────────────────────────┐
//    │ 📌 classification  [Subtype A 61] [Subtype B 52] [Subtype C 47] │
//    │ 📌 purity          [0.40 – 0.90 ▾]                              │
//    └────────────────────────────────────────────────────────────────┘
//
//  • A CATEGORY is a row of chips. Click one to keep only it; click a
//    second to keep either (OR), same as the home page's cards.
//    "clear" appears once something is picked.
//  • A NUMBER is a button showing the range; it opens the same
//    histogram + slider as the home page (shared/range-filter.js).
//  • The pin at the front of each row unpins it (from every page).
//
//  THE COUNTS ARE THIS PAGE'S SAMPLES
//    Each chip says how many samples THIS PLOT would have if you
//    picked it, given the rest of the filter. The page passes the
//    rows it can draw (`within`): the mutation page, the samples in
//    its VCF; the CN page, the samples its caller profiled. So
//    "Subtype A 61" on the mutation page means 61 sequenced samples,
//    not 201 in the whole study.
//
//  Like the banner and the cards, this file only DRAWS. A click calls
//  onChange(newFilter); the page writes it to the URL, and the URL
//  change redraws the page, this strip included. That redraw happens
//  WITHOUT a page load, which is what lets a plot animate to the
//  new cohort.
//
//  USE IT
//      <div id="filter-strip"></div>
//      renderFilterStrip(container, { cohort, filter, within, onChange, homeHref });
//
//  Styles: shared/app.css §7–8.
// ═════════════════════════════════════════════════════════════════

import {
  allRows, clearField, fieldValue, fieldValues, filterFields, formatNumber, isRange,
  numericExtent, numericStep, rowsMatchingExcept, toggleValue,
} from "./cohort.js";
import { loadPins, pinIcon, pinnedFields, togglePin } from "./pins.js";
import { rangeFilterBody } from "./range-filter.js";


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
//  2. The chip counts (pure: tested in Node)
// ─────────────────────────────────────────────────────────────────
//
//  For one field: value → how many of the `within` rows you'd have if
//  you picked that value, given every OTHER part of the filter.
//  That's facetCounts() (shared/cohort.js §8), restricted to the rows
//  this page can draw.
//
//      within = the 160 sequenced samples,  filter = { tissue: [primary] }
//      → Subtype A: 41,  Subtype B: 33, …   (primary AND sequenced AND that class)
// ─────────────────────────────────────────────────────────────────
export function stripCounts(cohort, filter, key, within = null) {
  const counts = new Map(fieldValues(cohort, key).map((v) => [v, 0]));
  const allowed = within ? new Set(within) : null;
  for (const i of rowsMatchingExcept(cohort, filter, key)) {
    if (allowed && !allowed.has(i)) continue;
    const value = fieldValue(cohort, key, i);
    if (value !== null) counts.set(value, counts.get(value) + 1);
  }
  return counts;
}


// ─────────────────────────────────────────────────────────────────
//  3. Remembering what's open, and where the keyboard was
// ─────────────────────────────────────────────────────────────────
//
//  Every filter change redraws the strip (new elements). Two things
//  must survive that:
//    • an open range pop-out (you might drag twice in a row)
//    • keyboard focus: tab to "Subtype B", press Enter, and focus
//      should still be on "Subtype B" afterwards
//  Both are keyed by data-focus-key, as in the home page's cards.
// ─────────────────────────────────────────────────────────────────
const openRanges = new Set();                      // field keys with the pop-out open

function focusedKey(container) {
  const active = document.activeElement;
  return active && container.contains(active) ? active.dataset.focusKey ?? null : null;
}

function restoreFocus(container, key) {
  if (!key) return;
  const byKey = (k) => [...container.querySelectorAll("[data-focus-key]")].find((n) => n.dataset.focusKey === k);
  (byKey(key) ?? byKey(`${key.split("|")[0]}|pin`))?.focus();
}


// ─────────────────────────────────────────────────────────────────
//  4. One row: the pin, the name, then chips or a range
// ─────────────────────────────────────────────────────────────────
function pinButton(field, redraw) {
  const button = make("button", "strip-pin");
  button.type = "button";
  button.setAttribute("aria-pressed", "true");
  button.setAttribute("aria-label", `Unpin ${field.label} from every page`);
  button.title = "Unpin (pin filters on the Cohort page)";
  button.dataset.focusKey = `${field.key}|pin`;
  button.append(pinIcon());
  button.addEventListener("click", () => {
    togglePin(field.key);
    redraw();
  });
  return button;
}

function categoryChips(cohort, filter, field, within, onChange) {
  const picked = filter[field.key] ?? [];
  const counts = stripCounts(cohort, filter, field.key, within);
  const chips = make("div", "strip-chips");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", field.label);

  for (const value of fieldValues(cohort, field.key)) {
    const n = counts.get(value);
    const isOn = picked.includes(value);
    const chip = make("button", "strip-chip");
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(isOn));
    chip.setAttribute("aria-label", `${value}, ${formatCount(n)} samples in this plot`);
    chip.dataset.focusKey = `${field.key}|value|${value}`;
    if (n === 0 && !isOn) chip.classList.add("empty");
    chip.append(make("span", "strip-value", String(value)), make("span", "strip-count", formatCount(n)));
    chip.addEventListener("click", () => onChange(toggleValue(filter, field.key, value)));
    chips.append(chip);
  }
  return chips;
}

function rangeControl(cohort, filter, field, onChange, redraw) {
  const extent = numericExtent(cohort, field.key);
  const step = numericStep(cohort, field.key);
  const keep = isRange(filter[field.key]) ? filter[field.key] : extent;
  const isOpen = openRanges.has(field.key);

  // ── the button: "0.40 – 0.90 ▾", or "all ▾" when the whole range is kept ─
  const wrap = make("div", "strip-range");
  const button = make("button", "strip-chip strip-range-button");
  button.type = "button";
  button.setAttribute("aria-expanded", String(isOpen));
  button.dataset.focusKey = `${field.key}|range`;
  button.setAttribute("aria-pressed", String(isRange(filter[field.key])));
  const text = !extent ? "no values"
    : isRange(filter[field.key]) ? `${formatNumber(keep.min, step)} – ${formatNumber(keep.max, step)}`
    : "all";
  button.append(make("span", "strip-value", text), make("span", "strip-caret", isOpen ? "▴" : "▾"));
  button.addEventListener("click", () => {
    if (isOpen) openRanges.delete(field.key); else openRanges.add(field.key);
    redraw();
  });
  wrap.append(button);

  // ── open: the same slider as the home page, in a pop-out ────────
  if (isOpen && extent) {
    const pop = make("div", "strip-pop");
    pop.append(rangeFilterBody(cohort, filter, field, onChange));
    wrap.append(pop);
  }
  return wrap;
}

function fieldRow(cohort, filter, field, within, onChange, redraw) {
  const row = make("div", "strip-row");
  const name = make("span", "strip-name", field.group ? `${field.group}: ${field.label}` : field.label);
  row.append(pinButton(field, redraw), name);

  row.append(field.type === "numeric"
    ? rangeControl(cohort, filter, field, onChange, redraw)
    : categoryChips(cohort, filter, field, within, onChange));

  // "clear": only when this field is narrowing the cohort
  if (filter[field.key] !== undefined) {
    const clear = make("button", "strip-clear", "clear");
    clear.type = "button";
    clear.setAttribute("aria-label", `Clear the ${field.label} filter`);
    clear.dataset.focusKey = `${field.key}|clear`;
    clear.addEventListener("click", () => onChange(clearField(filter, field.key)));
    row.append(clear);
  }
  return row;
}


// ─────────────────────────────────────────────────────────────────
//  4b. Closing a range pop-out: Escape, or a click anywhere else
// ─────────────────────────────────────────────────────────────────
//
//  The listeners go on the document ONCE per strip (a flag on the
//  container), and always call the LATEST redraw, since every
//  render makes a new one.
// ─────────────────────────────────────────────────────────────────
function closeOnOutsideClick(container, redraw) {
  container._stripRedraw = redraw;
  if (container._stripListening) return;
  container._stripListening = true;

  const closeAll = () => {
    if (!openRanges.size) return;
    openRanges.clear();
    container._stripRedraw();
  };
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest?.(".strip-range")) closeAll();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeAll();
  });
}


// ─────────────────────────────────────────────────────────────────
//  5. The whole strip
// ─────────────────────────────────────────────────────────────────
//
//  within    row numbers this page can draw (null = every sample)
//  homeHref  the home page, with the current cohort (for the tip)
// ─────────────────────────────────────────────────────────────────
export function renderFilterStrip(container, { cohort, filter, within = null, onChange, homeHref }) {
  const wasFocused = focusedKey(container);
  const redraw = () => renderFilterStrip(container, { cohort, filter, within, onChange, homeHref });
  closeOnOutsideClick(container, redraw);
  const fields = pinnedFields(filterFields(cohort), loadPins());

  container.classList.add("filter-strip");
  container.hidden = false;

  // ── nothing pinned: a one-line tip, so the feature can be found ─
  if (!fields.length) {
    const tip = make("p", "strip-tip");
    const link = make("a", null, "Cohort page");
    link.href = homeHref;
    tip.append("Tip: pin a filter on the ", link, " to change it here, next to the plot.");
    container.replaceChildren(tip);
    return;
  }

  container.replaceChildren(...fields.map((field) =>
    fieldRow(cohort, filter, field, within ?? allRows(cohort), onChange, redraw)));
  restoreFocus(container, wasFocused);
}

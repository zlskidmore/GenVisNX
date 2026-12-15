// ═════════════════════════════════════════════════════════════════
//  pins.js · Which filters you've pinned to every page
// ═════════════════════════════════════════════════════════════════
//
//  Pin a filter card on the home page (the pin button in its corner)
//  and that field appears in the FILTER STRIP at the top of every
//  module page (shared/filter-strip.js), where you can change it
//  without leaving the plot.
//
//  WHERE PINS LIVE: the browser (localStorage), not the URL
//    The cohort is in the URL, so a shared link shows the same samples.
//    Pins are a personal preference about the controls, like a
//    favourites bar: a link you send shouldn't rearrange someone
//    else's pages. localStorage also survives closing the tab.
//
//  Stored as a list of field keys, in the order you pinned them:
//      ["classification", "purity", "mut:vep"]
//
//  Nothing is pinned to start with.
//
//  The list functions (§2) are PURE and tested in Node; §3 reads and
//  writes the browser's storage.
// ═════════════════════════════════════════════════════════════════

import { fieldValue, filterFields } from "./cohort.js";

const STORAGE_KEY = "genvisnx.pinnedFilters";


// ─────────────────────────────────────────────────────────────────
//  1. Reading what's stored (junk-proof)
// ─────────────────────────────────────────────────────────────────
//
//  Storage can hold anything: an old format, a hand edit, nothing.
//  Anything that isn't a list of strings counts as "no pins".
// ─────────────────────────────────────────────────────────────────
export function parsePins(text) {
  try {
    const value = JSON.parse(text ?? "[]");
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((key) => typeof key === "string"))];   // no repeats
  } catch {
    return [];
  }
}


// ─────────────────────────────────────────────────────────────────
//  2. Changing the list (pure)
// ─────────────────────────────────────────────────────────────────

// Pinned → unpinned, unpinned → pinned (added at the END: newest last)
export function togglePinIn(pins, key) {
  return pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
}

// The pinned fields this cohort actually has, in pin order.
//   `fields` is filterFields(cohort). A pin for a column that isn't in
//   this cohort (another study, a renamed column) is simply skipped.
export function pinnedFields(fields, pins) {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return pins.map((key) => byKey.get(key)).filter(Boolean);
}


// ─────────────────────────────────────────────────────────────────
//  3. The browser's storage
// ─────────────────────────────────────────────────────────────────
//
//  try/catch: private browsing can refuse storage. Then pins still
//  work until the page reloads; they just aren't saved.
// ─────────────────────────────────────────────────────────────────
let memory = null;                                 // fallback when storage is off

// The pinned field keys, in pin order
export function loadPins() {
  try {
    return parsePins(localStorage.getItem(STORAGE_KEY));
  } catch {
    return memory ?? [];
  }
}

// Keep the list in memory AND in localStorage (if allowed)
function savePins(pins) {
  memory = pins;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pins));
  } catch {
    // not saved; `memory` keeps it for this page
  }
}

// Is this field in the strip on module pages?
export function isPinned(key) {
  return loadPins().includes(key);
}

// Pin it if it isn't, unpin it if it is; returns the new list
export function togglePin(key) {
  const next = togglePinIn(loadPins(), key);
  savePins(next);
  return next;
}


// ─────────────────────────────────────────────────────────────────
//  3b. A sample, in the words of your pinned filters
// ─────────────────────────────────────────────────────────────────
//
//  For the side panels that list samples (the lollipop's, the SV's):
//  each sample gets the values of your PINNED category filters,
//  "Subtype A · primary", the same fields the filter strip shows.
//  Numeric fields (purity, age) are left out: a list of numbers with
//  no names says little.
//
//  view    { cohort } from the page (null: no cohort, so no words)
//
//  Returns a function: sample id → its values, e.g. ["Subtype A", "primary"]
//  (a sample not in the cohort gets []). Like a closure in R that
//  remembers the row lookup, so it's built once per draw.
// ─────────────────────────────────────────────────────────────────
export function pinnedDescriber(view) {
  if (!view) return () => [];
  const fields = pinnedFields(filterFields(view.cohort), loadPins()).filter((f) => f.type !== "numeric");
  const row = new Map(view.cohort.samples.sample_id.map((id, i) => [id, i]));
  return (sample) => (row.has(sample)
    ? fields.map((f) => fieldValue(view.cohort, f.key, row.get(sample))).filter((v) => v !== null)
    : []);
}


// ─────────────────────────────────────────────────────────────────
//  4. The pin icon (drawn the same on the home page and the strip)
// ─────────────────────────────────────────────────────────────────
//
//  A small push-pin, in the text colour (currentColor). Filled when
//  pinned, outlined when not, so the state never relies on colour;
//  the button's aria-pressed says it to screen readers.
// ─────────────────────────────────────────────────────────────────
export function pinIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("pin-icon");
  const path = document.createElementNS(ns, "path");
  //  head (a rounded cap), collar, and the needle pointing down
  path.setAttribute("d", "M5 1.5h6l-1 4.5 2.5 2.5v1.5H3.5V8.5L6 6 5 1.5Z M8 10v4.5");
  svg.append(path);
  return svg;
}

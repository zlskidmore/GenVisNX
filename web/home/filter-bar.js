// ═════════════════════════════════════════════════════════════════
//  filter-bar.js · The cohort's fields as cards you open to choose
// ═════════════════════════════════════════════════════════════════
//
//  One card per field. A card is COLLAPSED until you click its name:
//
//    ┌ ▸ site ─────────────────────┐     ┌ ▸ purity ───────────────────┐
//    │ 12 values                    │     │ numeric · 0.35–0.90         │
//    │ Picked: Site 03              │     │ 19 missing                  │
//    └──────────────────────────────┘     │ Range: 0.40–0.90            │
//                                         └─────────────────────────────┘
//
//  OPEN, a category card lists its values, largest first, each a
//  toggle with a two-layer bar (a search box appears past 8 values):
//
//    ┌ ▾ site ─────────────────────────────────── clear ┐
//    │ [ Search site values…                       ]     │
//    │ ✓ Site 03   ██████████░░░░░░░░░░░░   41 / 52      │
//    │   Site 07   ░░░░░░░░░░░░░░░░░░░░░░    0 / 48      │
//    └───────────────────────────────────────────────────┘
//      ░ faint bar   that value in the WHOLE study (never changes)
//      █ solid bar   how many samples you'd have if you picked it,
//                    given the rest of the filter (facetCounts)
//
//  OPEN, a numeric card shows a histogram and a two-handle slider:
//
//    ┌ ▾ purity ──────────────────────────────── clear ┐
//    │   ▁▂▄▇█▇▅▃▂▁     faint: whole study              │
//    │   ▁▂▄▇█▇▅        solid: samples in the cohort    │
//    │ ○━━━━━━━━━━━━○   0.40 – 0.90                     │
//    │ 312 samples in range · 19 have no purity         │
//    └──────────────────────────────────────────────────┘
//
//  Picking: two values in one card = either one (OR); values in
//  different cards, or a range, = both (AND).
//
//  WHAT LIVES WHERE
//    The filter       the URL. This file calls onChange(newFilter),
//                     main.js writes it to the URL, and the page redraws.
//    Which cards are  a page setting, not part of the cohort, so it's
//    open, searches   NOT in the URL (a shared link shouldn't open your
//                     cards). Kept in sessionStorage so it survives a
//                     trip to the CN page and back in the same tab.
// ═════════════════════════════════════════════════════════════════

import {
  clearField, facetCounts, fieldValues, filterFields, formatNumber, histogram, isRange,
  numericExtent, numericStep, numericValues, rowsMatching, rowsMatchingExcept, setRange,
  toggleValue,
} from "../shared/cohort.js";


// ─────────────────────────────────────────────────────────────────
//  1. Small helpers
// ─────────────────────────────────────────────────────────────────
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SVG = "http://www.w3.org/2000/svg";
function makeSvg(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

const formatCount = (n) => n.toLocaleString("en-US");

// A safe id fragment from a field key ("cn:cnvkit" → "cn-cnvkit")
const idFor = (key) => key.replace(/\W/g, "-");

// Show a search box once a card has more values than this
export const SEARCH_THRESHOLD = 8;


// ─────────────────────────────────────────────────────────────────
//  2. Card settings: which are open, what's typed in each search
// ─────────────────────────────────────────────────────────────────
//
//  One object for the page: { open: Set of keys, search: { key: text } }
//  Read once from sessionStorage; written back on every change.
// ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = "genvisnx.filterCards";

function loadCardSettings() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}");
    return { open: new Set(saved.open ?? []), search: saved.search ?? {} };
  } catch {
    return { open: new Set(), search: {} };       // storage off or junk: start closed
  }
}

function saveCardSettings(settings) {
  try {
    sessionStorage.setItem(STORAGE_KEY,
      JSON.stringify({ open: [...settings.open], search: settings.search }));
  } catch {
    // private browsing can refuse storage; the cards still work, just unsaved
  }
}

const cardSettings = loadCardSettings();


// ─────────────────────────────────────────────────────────────────
//  3. What a collapsed card says (pure: tested in Node)
// ─────────────────────────────────────────────────────────────────
//
//  summaryLine   "3 values · 1 missing"   or   "numeric · 0.35–0.90"
//  missingLine   numeric only: "19 missing" (null when none)
//  pickedLine    "Picked: Subtype A, Subtype B"  or  "Range: 0.40–0.90"
//                (null when nothing is picked)
// ─────────────────────────────────────────────────────────────────
export function countMissing(cohort, key) {
  return cohort.samples[key].filter((v) => v === null).length;
}

export function cardLines(cohort, filter, field) {
  const keep = filter[field.key];

  if (field.type === "numeric") {
    const extent = numericExtent(cohort, field.key);
    const step = numericStep(cohort, field.key);
    const missing = countMissing(cohort, field.key);
    const range = (r) => `${formatNumber(r.min, step)}–${formatNumber(r.max, step)}`;
    return {
      summaryLine: extent ? `numeric · ${range(extent)}` : "numeric · no values",
      missingLine: missing ? `${formatCount(missing)} missing` : null,
      pickedLine: isRange(keep) ? `Range: ${range(keep)}` : null,
    };
  }

  // ── a category (or a data status) ──────────────────────────────
  //    "missing" makes no sense for a status: null there is "not run",
  //    a value of its own
  const nValues = fieldValues(cohort, field.key).length;
  const missing = field.group ? 0 : countMissing(cohort, field.key);
  const parts = [`${nValues} value${nValues === 1 ? "" : "s"}`];
  if (missing) parts.push(`${formatCount(missing)} missing`);
  const picked = fieldValues(cohort, field.key).filter((v) => keep?.includes?.(v));
  return {
    summaryLine: parts.join(" · "),
    missingLine: null,
    pickedLine: picked.length ? `Picked: ${picked.join(", ")}` : null,
  };
}

// The order of values in an open category card.
//   Sheet attributes: largest whole-study count first (ties A→Z), so
//   the common values are at the top of a long list.
//   Data statuses keep their fixed order (profiled, failed, not run),
//   which reads as a sequence.
export function valuesForCard(cohort, field) {
  const values = fieldValues(cohort, field.key);            // already A→Z / fixed
  if (field.group) return values;
  const whole = facetCounts(cohort, {}, field.key);
  return [...values].sort((a, b) => whole.get(b) - whole.get(a));   // stable: ties stay A→Z
}


// ─────────────────────────────────────────────────────────────────
//  4. One value in an open category card: a row that is a toggle
// ─────────────────────────────────────────────────────────────────
//
//  scaleMax  the field's largest WHOLE-study count: it fills the bar
//            width, so every row in a card shares one scale
// ─────────────────────────────────────────────────────────────────
function valueRow({ key, value, count, whole, scaleMax, picked, onClick }) {
  const row = make("button", "facet-row");
  row.type = "button";
  row.dataset.value = String(value).toLowerCase();          // for the search box
  row.dataset.focusKey = `${key}|value|${value}`;           // see §8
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
    make("span", "facet-value", String(value)),
    bar,
    figures,
  );
  return row;
}


// ─────────────────────────────────────────────────────────────────
//  5. An open CATEGORY card's body: search box + value rows
// ─────────────────────────────────────────────────────────────────
function categoryBody(cohort, filter, field, onChange) {
  const body = make("div", "facet-body");
  const picked = filter[field.key] ?? [];
  const counts = facetCounts(cohort, filter, field.key);   // given the rest of the filter
  const whole = facetCounts(cohort, {}, field.key);        // the whole study
  const scaleMax = Math.max(1, ...whole.values());
  const values = valuesForCard(cohort, field);

  // ── the rows, in a box that scrolls when the list is long ──────
  const list = make("div", "facet-list");
  for (const value of values) {
    list.append(valueRow({
      key: field.key,
      value,
      count: counts.get(value),
      whole: whole.get(value),
      scaleMax,
      picked: picked.includes(value),
      onClick: () => onChange(toggleValue(filter, field.key, value)),
    }));
  }
  const noMatch = make("p", "facet-note", "No values match.");
  noMatch.hidden = true;

  // ── the search box: hides rows locally, no redraw, no URL change ─
  //    Picked rows always stay visible, so you can still untick them.
  if (values.length > SEARCH_THRESHOLD) {
    const search = make("input", "facet-search");
    search.type = "search";
    search.placeholder = `Search ${field.label} values…`;
    search.setAttribute("aria-label", `Search ${field.label} values`);
    search.value = cardSettings.search[field.key] ?? "";
    search.dataset.focusKey = `${field.key}|search`;

    const applySearch = () => {
      const text = search.value.trim().toLowerCase();
      let shown = 0;
      for (const row of list.children) {
        const keep = !text || row.dataset.value.includes(text)
          || row.getAttribute("aria-pressed") === "true";
        row.hidden = !keep;
        if (keep) shown += 1;
      }
      noMatch.hidden = shown > 0;
    };
    search.addEventListener("input", () => {
      cardSettings.search[field.key] = search.value;
      saveCardSettings(cardSettings);
      applySearch();
    });
    body.append(search);
    applySearch();
  }

  body.append(list, noMatch);
  return body;
}


// ─────────────────────────────────────────────────────────────────
//  6. An open NUMERIC card's body: histogram + two-handle slider
// ─────────────────────────────────────────────────────────────────
//
//  Two native <input type="range"> sit on top of each other, one per
//  handle, so each is keyboard-operable on its own (arrow keys move
//  one step). Their tracks are see-through; only the handles catch
//  the mouse (see index.html §5).
//
//  While you DRAG, only this card changes (the shading and the count).
//  When you LET GO ("change"), the range goes to the URL and the whole
//  page redraws: one Back-button entry per drag, not one per pixel.
// ─────────────────────────────────────────────────────────────────
const HIST_W = 240;     // the histogram's drawing units (it scales to the card)
const HIST_H = 48;

function numericBody(cohort, filter, field, onChange) {
  const body = make("div", "facet-body");
  const key = field.key;
  const extent = numericExtent(cohort, key);
  if (!extent) {
    body.append(make("p", "facet-note", "No sample has a value."));
    return body;
  }
  const step = numericStep(cohort, key);
  const fmt = (x) => formatNumber(x, step);
  const keep = isRange(filter[key]) ? filter[key] : extent;
  const missing = countMissing(cohort, key);

  // ── which samples each layer counts ────────────────────────────
  //    whole    every sample in the study with a value
  //    choices  samples passing every OTHER part of the filter: what
  //             the slider is choosing among (like facetCounts)
  //    cohort   samples passing the WHOLE filter, range included
  const wholeBins = histogram(numericValues(cohort, key), extent, step);
  const choiceRows = rowsMatchingExcept(cohort, filter, key);
  const choiceValues = numericValues(cohort, key, choiceRows);
  const cohortBins = histogram(numericValues(cohort, key, rowsMatching(cohort, filter)), extent, step);
  const yMax = Math.max(1, ...wholeBins.map((b) => b.count));

  // ── the histogram: one column per bin, two layers ──────────────
  //    x runs from the first bin's left edge to the last bin's right
  //    edge, which for 0.35–0.90 is exactly the slider's range
  const x0 = wholeBins[0].x0;
  const x1 = wholeBins[wholeBins.length - 1].x1;
  const x = (v) => (x1 === x0 ? 0 : (v - x0) / (x1 - x0)) * HIST_W;
  const y = (n) => HIST_H * (1 - n / yMax);

  const svg = makeSvg("svg", {
    class: "facet-hist", viewBox: `0 0 ${HIST_W} ${HIST_H}`,
    preserveAspectRatio: "none", "aria-hidden": "true",
  });
  const columns = wholeBins.map((bin, b) => {
    const left = x(bin.x0) + 0.5;                       // 1-unit gap between bars
    const width = Math.max(0.5, x(bin.x1) - x(bin.x0) - 1);
    const g = makeSvg("g", {});
    g.append(
      makeSvg("rect", { class: "hist-whole", x: left, width, y: y(bin.count), height: HIST_H - y(bin.count) }),
      makeSvg("rect", { class: "hist-fill", x: left, width, y: y(cohortBins[b].count), height: HIST_H - y(cohortBins[b].count) }),
    );
    svg.append(g);
    return { g, bin };
  });

  // ── the slider: a track, the picked stretch, two handles ───────
  const slider = make("div", "range");
  const track = make("div", "range-track");
  const fill = make("div", "range-fill");
  track.append(fill);

  const handle = (value, label) => {
    const input = make("input", "range-input");
    input.type = "range";
    input.min = String(extent.min);
    input.max = String(extent.max);
    input.step = String(step);
    input.value = String(value);
    input.setAttribute("aria-label", label);
    return input;
  };
  const low = handle(keep.min, `Lowest ${field.label}`);
  const high = handle(keep.max, `Highest ${field.label}`);
  low.dataset.focusKey = `${key}|low`;
  high.dataset.focusKey = `${key}|high`;
  slider.append(track, low, high);

  //  For one-bar-per-number histograms (stage 1–4) the bars reach half
  //  a bar past the lowest and highest values, so inset the slider by
  //  that much: each handle then stops at the CENTRE of its bar.
  //  (Equal bins start and end exactly at the extent: no inset.)
  const insetLeft = (100 * (extent.min - x0) / (x1 - x0 || 1)).toFixed(2);
  const insetRight = (100 * (x1 - extent.max) / (x1 - x0 || 1)).toFixed(2);
  slider.style.marginLeft = `calc(${insetLeft}% - 7px)`;
  slider.style.marginRight = `calc(${insetRight}% - 7px)`;

  // ── the readout under the slider ───────────────────────────────
  const ends = make("p", "range-ends");
  const count = make("p", "range-count");

  // ── draw the card for a (lo, hi) pair: on load, and while dragging ─
  const show = (lo, hi) => {
    const span = extent.max - extent.min || 1;
    fill.style.left = `${(100 * (lo - extent.min) / span).toFixed(2)}%`;
    fill.style.right = `${(100 * (extent.max - hi) / span).toFixed(2)}%`;

    // bins outside the range fade, so you see what you're cutting
    for (const { g, bin } of columns) {
      g.classList.toggle("out", bin.x1 <= lo || bin.x0 > hi);
    }

    // when both handles sit at the top, the low one must be on top,
    // or it could never be dragged back down
    low.style.zIndex = lo >= extent.max ? "3" : "2";

    const full = lo <= extent.min && hi >= extent.max;
    ends.textContent = full ? `All values: ${fmt(lo)} – ${fmt(hi)}` : `${fmt(lo)} – ${fmt(hi)}`;
    const inRange = choiceValues.filter((v) => v >= lo && v <= hi).length;
    count.textContent = full
      ? `${formatCount(choiceValues.length)} samples with a value` + (missing ? ` · ${formatCount(missing)} have none` : "")
      : `${formatCount(inRange)} samples in range` + (missing ? ` · ${formatCount(missing)} with no ${field.label} left out` : "");
  };

  // ── moving a handle: keep low ≤ high, redraw this card only ────
  const onInput = (moved) => {
    let lo = Number(low.value);
    let hi = Number(high.value);
    if (lo > hi) {                         // don't let the handles cross
      if (moved === low) { lo = hi; low.value = String(lo); }
      else { hi = lo; high.value = String(hi); }
    }
    show(lo, hi);
  };
  low.addEventListener("input", () => onInput(low));
  high.addEventListener("input", () => onInput(high));

  // ── letting go: the range goes to the URL ──────────────────────
  const commit = () => onChange(setRange(filter, key, { min: Number(low.value), max: Number(high.value) }, cohort));
  low.addEventListener("change", commit);
  high.addEventListener("change", commit);

  show(keep.min, keep.max);
  const wrap = make("div", "hist-wrap");
  wrap.append(svg, slider);
  body.append(wrap, ends, count);
  return body;
}


// ─────────────────────────────────────────────────────────────────
//  7. One field: a card that opens and closes
// ─────────────────────────────────────────────────────────────────
//
//  The name is a disclosure button (aria-expanded), inside the card's
//  heading, the usual accessible pattern for "click to show more".
//  Opening or closing redraws THIS card only; the URL doesn't change.
// ─────────────────────────────────────────────────────────────────
function fieldCard(cohort, filter, field, onChange) {
  const open = cardSettings.open.has(field.key);
  const lines = cardLines(cohort, filter, field);
  const picked = lines.pickedLine !== null;
  const bodyId = `facet-body-${idFor(field.key)}`;

  const card = make("section", "facet");
  card.classList.toggle("open", open);
  card.classList.toggle("picked", picked);
  card.setAttribute("role", "group");

  // ── header: ▸ name (the toggle), and "clear" when something's picked ─
  const header = make("div", "facet-header");
  const title = make("h3", "facet-name");
  title.id = `facet-${idFor(field.key)}`;
  card.setAttribute("aria-labelledby", title.id);

  const toggle = make("button", "facet-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-controls", bodyId);
  toggle.dataset.focusKey = `${field.key}|toggle`;
  const caret = make("span", "facet-caret", open ? "▾" : "▸");
  caret.setAttribute("aria-hidden", "true");                 // aria-expanded already says it
  toggle.append(caret, make("span", null, field.label));
  toggle.addEventListener("click", () => {
    if (open) cardSettings.open.delete(field.key);
    else cardSettings.open.add(field.key);
    saveCardSettings(cardSettings);
    const next = fieldCard(cohort, filter, field, onChange);
    card.replaceWith(next);
    next.querySelector(".facet-toggle").focus();           // keep the keyboard where it was
  });
  title.append(toggle);
  header.append(title);

  if (picked) {
    const clear = make("button", "facet-clear", "clear");
    clear.type = "button";
    clear.setAttribute("aria-label", `Clear the ${field.label} filter`);
    clear.dataset.focusKey = `${field.key}|clear`;
    clear.addEventListener("click", () => onChange(clearField(filter, field.key)));
    header.append(clear);
  }
  card.append(header);

  // ── the summary: always shown ───────────────────────────────────
  card.append(make("p", "facet-summary", lines.summaryLine));
  if (lines.missingLine) card.append(make("p", "facet-summary", lines.missingLine));

  // ── closed: say what's picked. Open: the values or the slider ───
  if (!open) {
    if (picked) card.append(make("p", "facet-picked", lines.pickedLine));
    return card;
  }
  const body = field.type === "numeric"
    ? numericBody(cohort, filter, field, onChange)
    : categoryBody(cohort, filter, field, onChange);
  body.id = bodyId;
  card.append(body);
  return card;
}


// ─────────────────────────────────────────────────────────────────
//  8. Draw every card, grouped: attributes, then each module's data
// ─────────────────────────────────────────────────────────────────
//
//  KEEPING THE KEYBOARD IN PLACE
//    Every filter change redraws all the cards (new elements), which
//    would throw away keyboard focus: press → on a slider handle and
//    the next press would go nowhere. So every control carries a
//    data-focus-key ("purity|low", "site|value|Site 03", …), and after
//    redrawing we focus the control with the same key again. A "clear"
//    button disappears once used, so focus falls back to its card's
//    name.
// ─────────────────────────────────────────────────────────────────
function focusedKey(container) {
  const active = document.activeElement;
  return active && container.contains(active) ? active.dataset.focusKey ?? null : null;
}

function restoreFocus(container, key) {
  if (!key) return;
  const byKey = (k) => [...container.querySelectorAll("[data-focus-key]")].find((n) => n.dataset.focusKey === k);
  const fieldKey = key.split("|")[0];
  (byKey(key) ?? byKey(`${fieldKey}|toggle`))?.focus();
}

export function renderFilterBar(container, cohort, filter, onChange) {
  const fields = filterFields(cohort);
  const wasFocused = focusedKey(container);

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
  restoreFocus(container, wasFocused);
}

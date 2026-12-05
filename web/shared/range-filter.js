// ═════════════════════════════════════════════════════════════════
//  range-filter.js · A numeric field's filter: histogram + two-handle slider
// ═════════════════════════════════════════════════════════════════
//
//      ▁▂▄▇█▇▅▃▂▁     faint: whole study
//      ▁▂▄▇█▇▅        solid: samples in the cohort
//    ○━━━━━━━━━━━━○   0.40 – 0.90
//    312 samples in range · 19 have no purity
//
//  Used in two places, so it lives in shared/:
//    • the home page's filter cards   (home/filter-bar.js)
//    • the filter strip on module pages (shared/filter-strip.js)
//
//  Two native <input type="range"> sit on top of each other, one per
//  handle, so each is keyboard-operable on its own (arrow keys move
//  one step). Their tracks are see-through; only the handles catch
//  the mouse (styles: shared/app.css §7).
//
//  While you DRAG, only this control changes (the shading and the
//  count). When you LET GO ("change"), onChange(newFilter) is called:
//  one Back-button entry per drag, not one per pixel.
//
//  Controls carry data-focus-key ("purity|low"), so a page that
//  redraws can put keyboard focus back where it was.
// ═════════════════════════════════════════════════════════════════

import {
  countMissingValues, formatNumber, histogram, isRange, numericExtent, numericStep,
  numericValues, rowsMatching, rowsMatchingExcept, setRange,
} from "./cohort.js";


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


// ─────────────────────────────────────────────────────────────────
//  2. The control
// ─────────────────────────────────────────────────────────────────
const HIST_W = 240;     // the histogram's drawing units (it scales to the card)
const HIST_H = 48;

export function rangeFilterBody(cohort, filter, field, onChange) {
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
  const missing = countMissingValues(cohort, key);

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

// ═════════════════════════════════════════════════════════════════
//  tiles.js · The row of headline numbers at the top of the home page
// ═════════════════════════════════════════════════════════════════
//
//   ┌───────────┐ ┌───────────┐ ┌──────────────────────────────────┐
//   │ Subjects  │ │ Samples   │ │ Copy number               Open → │
//   │ 427       │ │ 500       │ │ 497 samples with data            │
//   │ 73 gave   │ │ 4 attri-  │ │ CNVkit  ████████████░  494 · 6 ✗ │
//   │ 2+ samples│ │ butes     │ │ DRAGEN  ███████████░░  479 · 21 ✗│
//   └───────────┘ └───────────┘ └──────────────────────────────────┘
//
//  Two plain tiles, then one wider tile per module. A module tile has a
//  small METER per caller: the filled part is the share of samples that
//  caller profiled, the track is all samples in view. The numbers sit
//  beside each bar, so the bar is never the only way to read them.
//
//  Plain DOM (no D3): these are boxes of text, not a chart.
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Small helpers
// ─────────────────────────────────────────────────────────────────

// Make an element with a class and (optionally) text, like htmltools::tags in R
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// 1284 → "1,284"
const formatCount = (n) => n.toLocaleString("en-US");

// "1 subject" / "2 subjects"
const plural = (n, word) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;


// ─────────────────────────────────────────────────────────────────
//  2. One plain tile: label, big value, a note under it
//     When a filter is on, the value reads "112 of 500".
// ─────────────────────────────────────────────────────────────────
function statTile(label, value, total, note) {
  const tile = make("section", "tile");
  const big = make("p", "tile-value", formatCount(value));
  if (value !== total) big.append(make("span", "tile-unit", ` of ${formatCount(total)}`));
  tile.append(make("h2", "tile-label", label), big, make("p", "tile-note", note));
  return tile;
}


// ─────────────────────────────────────────────────────────────────
//  3. One module tile: samples with data, then a meter per caller
// ─────────────────────────────────────────────────────────────────
//
//  total   how many samples are in view (the meter's full width)
//  module  from summarise(): { label, href, samples, subjects, callers: [...] }
//  href    already resolved against the app's root
// ─────────────────────────────────────────────────────────────────
function moduleTile(module, total, href) {
  const tile = make("section", "tile tile-module");

  // ── a. header: the module's name and a link to open it ──────
  const header = make("div", "tile-header");
  const open = make("a", "tile-open", "Open →");
  open.href = href;
  open.setAttribute("aria-label", `Open ${module.label}`);
  header.append(make("h2", "tile-label", module.label), open);

  // ── b. the headline: samples with data from ANY caller ──────
  const value = make("p", "tile-value");
  value.append(
    formatCount(module.samples),
    make("span", "tile-unit", ` of ${formatCount(total)} samples have data`),
  );
  const note = make("p", "tile-note",
    `from ${plural(module.subjects, "subject")}; profiled by at least one caller`);

  // ── c. one meter row per caller ─────────────────────────────
  //    name | bar | "494 profiled · 6 failed · 0 not run"
  const meters = make("div", "meters");
  for (const caller of module.callers) {
    const share = total ? caller.profiled / total : 0;

    const track = make("div", "meter-track");
    track.setAttribute("aria-hidden", "true");       // the text beside it says it all
    const fill = make("div", "meter-fill");
    fill.style.width = `${(share * 100).toFixed(1)}%`;
    track.append(fill);

    const parts = [`${formatCount(caller.profiled)} profiled`];
    if (caller.failed) parts.push(`${formatCount(caller.failed)} failed`);
    if (caller.notRun) parts.push(`${formatCount(caller.notRun)} not run`);

    meters.append(
      make("span", "meter-name", caller.label),
      track,
      make("span", "meter-figures", parts.join(" · ")),
    );
  }

  tile.append(header, value, note, meters);
  return tile;
}


// ─────────────────────────────────────────────────────────────────
//  4. Draw the whole row
// ─────────────────────────────────────────────────────────────────
//
//  summary     from summarise() for the samples in the cohort (filtered)
//  whole       from summarise() for EVERY sample, for "112 of 500"
//  attributes  cohort.attributes, e.g. ["classification", "tissue", …]
//  resolve     turns a module's href into a full link (with the filter)
// ─────────────────────────────────────────────────────────────────
export function renderTiles(container, summary, whole, attributes, resolve) {
  const tiles = [
    statTile("Subjects", summary.subjects, whole.subjects,
      summary.subjectsWithSeveral
        ? `${formatCount(summary.subjectsWithSeveral)} gave more than one sample`
        : "one sample each"),

    statTile("Samples", summary.samples, whole.samples,
      `described by ${attributes.length} attributes: ${attributes.join(", ")}`),

    ...summary.modules.map((m) => moduleTile(m, summary.samples, resolve(m.href))),
  ];
  container.replaceChildren(...tiles);
}

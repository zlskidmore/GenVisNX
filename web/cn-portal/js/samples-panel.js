// ═════════════════════════════════════════════════════════════════
//  samples-panel.js · The samples with calls in the visible window
// ═════════════════════════════════════════════════════════════════
//
//  WHAT IT SHOWS
//    One row per sample with at least one COUNTED gain or loss inside
//    the window you're looking at. Each row draws that sample's calls on
//    the SAME x-axis as the plot above, so you see where each sample's
//    segments start and end:
//
//        ──■■■■■■■■■■■■■■■■■■■■■■────────   S017   broad loss
//        ──────────■■■■■■■■──────────────   S203   focal loss
//        ───────────■■■■■■■■■■■■■■■■■■■■■   S118   different breakpoint
//        ─────────────────■■■■■■──────────   S044   a gain (red)
//
//      blue / red bar   a counted loss / gain
//      outlined bar     a FILTERED call (shown, never counted)
//
//    Losses are listed above gains; within each, rows are sorted by where
//    the sample's first call in the window starts, then ends. Shared
//    breakpoints line up as a column; broad events form a staircase.
//
//    ZOOM IN AND THE LIST NARROWS: only samples with calls in the new
//    window stay (main.js recomputes the list once the window settles).
//
//  LINKED TO THE PLOT
//    • x-axis: the plot calls drawWindow({ x }) on EVERY frame it draws
//      (zooming, panning, animating), so the two can never drift apart.
//    • zoom: done on the chromosome track (chrom-track.js); this panel
//      just follows.
//
//  HOVER A ROW
//    → that sample's calls are listed in a fixed table to the RIGHT of
//    the panel (the readout), like the cohort plot's. Nothing pops up
//    over the rows.
//
//  CLICK A ROW
//    → that sample's log2 evidence opens below (log2-panel.js). The
//    chosen row gets a highlight band that slides with it.
//
//  D3 TRANSITIONS
//    When the list changes, rows are joined BY SAMPLE ID. A sample
//    that's in both the old and new list slides to its new row; new
//    samples fade in; samples that dropped out fade away.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { WORD } from "./kinds.js";
import { enableDragPan } from "./drag-pan.js";
import { createGuideLine, guidePx } from "./hover-guide.js";
import { mb } from "./format.js";


// ─────────────────────────────────────────────────────────────────
//  Settings: the left/right margins MUST match recurrence-plot.js,
//  so a base pair sits at the same pixel in both panels.
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 8, right: 16, bottom: 8, left: 52 };
const MAX_HEIGHT = 420;      // rows shrink to fit, rather than scroll
const ROW_MAX = 14;          // px per row, at most…
const ROW_MIN = 2;           // …and at least (a whole chromosome can list 200+ samples)
const LABEL_MIN_ROW = 11;    // only label rows tall enough to read
const DURATION = 500;

// A length in the unit that reads best: 850 kb, 20.2 Mb
const length = (bp) => (bp >= 1e6 ? `${mb(bp, 1)} Mb` : `${d3.format(",")(Math.round(bp / 1e3))} kb`);


// Build the panel once; main.js then calls setData() with the samples
// that have calls in the window, and setChosen() for the clicked one
export function createSamplesPanel(container, readout, { onPick, onPan, onHover } = {}) {

  // ── 1. SVG layers (created once) ─────────────────────────────────
  const svg = d3.select(container).append("svg").attr("class", "samples");
  const clipId = "samples-clip";
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");
  // the chosen sample: a faint band across the row + a mark in the margin
  const chosenRow = svg.append("g").attr("class", "chosen-row").style("opacity", 0);
  const chosenBand = chosenRow.append("rect").attr("class", "band");
  const chosenMark = chosenRow.append("rect").attr("class", "mark");
  const gRows = svg.append("g").attr("class", "rows");
  const hoverRow = svg.append("rect").attr("class", "hover-row").style("display", "none");
  const guide = createGuideLine(svg);             // the shared dashed line
  const overlay = svg.append("rect").attr("class", "overlay pickable");

  let data = null;        // { chromInfo, calls, members }
  let x = null;           // the plot's current x-scale (genome bp → px)
  let layout = null;      // { width, rowH, height }
  let chosen = null;      // sample id whose evidence is open, or null
  let guideBp = null;     // the hovered genome position (any panel), or null

  // Grab the rows and drag sideways to move along the chromosome
  // (a short press is still a click on a row: see drag-pan.js)
  if (onPan) enableDragPan(overlay, { getView: () => data && { x, chromInfo: data.chromInfo }, onPan });


  // ═══════════════════════════════════════════════════════════════
  //  2. setData: a new list (or null to hide)
  // ═══════════════════════════════════════════════════════════════
  function setData(next) {
    data = next;
    container.hidden = !data || data.members.length === 0;
    readout.hidden = container.hidden;              // no rows → no readout either
    if (container.hidden) return hideHover();

    // ── 2a. Size: rows shrink to fit, so every sample is on screen ─
    const width = container.clientWidth;
    const count = data.members.length;
    const rowH = Math.max(ROW_MIN, Math.min(ROW_MAX, Math.floor(MAX_HEIGHT / count)));
    const height = MARGIN.top + count * rowH + MARGIN.bottom;
    layout = { width, rowH, height };

    svg.attr("width", width).attr("height", height).attr("viewBox", [0, 0, width, height]);
    clipRect.attr("x", MARGIN.left).attr("y", 0)
      .attr("width", width - MARGIN.left - MARGIN.right).attr("height", height);
    overlay
      .attr("x", MARGIN.left).attr("y", 0)
      .attr("width", width - MARGIN.left - MARGIN.right).attr("height", height)
      .on("pointermove", onPointerMove)
      .on("pointerleave", () => { hideHover(); onHover?.(null); })
      .on("click", onClick);

    // ── 2b. One <g class="row"> per sample, keyed by sample id ─────
    const rowY = (i) => MARGIN.top + i * rowH;
    const t = svg.transition("rows").duration(DURATION).ease(d3.easeCubicInOut);

    const rows = gRows.selectAll("g.row")
      .data(data.members, (m) => m.sample_id)
      .join(
        // new samples: appear at their row, fading in
        (enter) => enter.append("g")
          .attr("class", "row")
          .attr("transform", (_, i) => `translate(0,${rowY(i)})`)
          .style("opacity", 0)
          .call((g) => g.append("g").attr("class", "bars").attr("clip-path", `url(#${clipId})`))
          .call((g) => g.append("text").attr("class", "row-label")),
        // samples still selected: stay, and slide below
        (update) => update,
        // samples no longer selected: fade out, then remove
        (exit) => exit.transition(t).style("opacity", 0).remove()
      );

    rows.transition(t)
      .attr("transform", (_, i) => `translate(0,${rowY(i)})`)
      .style("opacity", 1);

    // ── 2c. Row labels (sample id), only when rows are tall enough ─
    rows.select("text.row-label")
      .attr("x", MARGIN.left - 6)
      .attr("y", rowH / 2)
      .attr("dy", "0.35em")
      .style("display", rowH >= LABEL_MIN_ROW ? null : "none")
      .text((m) => m.sample_id);

    // ── 2d. The bars: one per call of this sample (listed directions) ─
    //    Each bar keeps its OWN start/end/direction. (Looking them up by
    //    index in data.calls breaks for rows still fading out after a
    //    caller switch: they'd read the NEW caller's calls → NaN.)
    const { calls } = data;
    rows.select("g.bars")
      .selectAll("rect")
      .data((m) => m.calls.map((i) => ({
        i,
        start: calls.start[i],
        end: calls.end[i],
        direction: calls.direction[i],
        filtered: !(calls.filter[i] === null || calls.filter[i] === "PASS"),
      })), (d) => d.i)
      .join("rect")
      .attr("class", (d) => `call ${d.direction}${d.filtered ? " filtered" : ""}`)
      .attr("y", rowH > 4 ? 1 : 0)
      .attr("height", rowH > 4 ? rowH - 2 : rowH - 0.5);

    if (x) positionBars();
    placeChosen(t);
  }


  // ═══════════════════════════════════════════════════════════════
  //  2e. setChosen: which sample's evidence is open (highlighted row)
  // ═══════════════════════════════════════════════════════════════
  function setChosen(sampleId) {
    if (sampleId === chosen) return;          // called on every render; only act on a change
    chosen = sampleId;
    if (data && !container.hidden) {
      placeChosen(svg.transition("chosen").duration(DURATION / 2).ease(d3.easeCubicOut));
    }
  }

  function placeChosen(t) {
    const index = data.members.findIndex((m) => m.sample_id === chosen);
    gRows.selectAll("g.row").classed("chosen", (m) => m.sample_id === chosen);
    if (index === -1) {
      chosenRow.transition(t).style("opacity", 0);
      return;
    }
    // slide (not jump) to the row, so ↑/↓ reads as movement
    chosenBand.attr("x", 0).attr("width", layout.width).attr("height", layout.rowH);
    chosenMark.attr("x", MARGIN.left - 5).attr("width", 3).attr("height", layout.rowH);
    chosenRow
      .transition(t)
      .attr("transform", `translate(0,${MARGIN.top + index * layout.rowH})`)
      .style("opacity", 1);
  }


  // ═══════════════════════════════════════════════════════════════
  //  3. drawWindow: the plot moved; put everything at the new x
  //     Called on every frame, so: no transitions, only attributes.
  // ═══════════════════════════════════════════════════════════════
  function drawWindow(frame) {
    x = frame.x;
    if (data && !container.hidden) { positionBars(); placeGuide(); }
  }

  // ── The shared dashed line, top to bottom of the rows ───────────
  function showGuide(bp) {
    guideBp = bp;
    placeGuide();
  }
  function placeGuide() {
    const px = layout && guidePx(x, guideBp, MARGIN.left, layout.width - MARGIN.right);
    if (px === null || !data || container.hidden) return guide.hide();
    guide.show(px, MARGIN.top, layout.height - MARGIN.bottom);
  }

  function positionBars() {
    const toPx = (bp) => x(data.chromInfo.offset + bp);
    gRows.selectAll("rect.call")
      .attr("x", (d) => toPx(d.start))
      .attr("width", (d) => Math.max(1, toPx(d.end) - toPx(d.start)));
  }


  // ═══════════════════════════════════════════════════════════════
  //  4. Hover: which row, and what did that sample call?
  // ═══════════════════════════════════════════════════════════════
  function onPointerMove(event) {
    const [px, py] = d3.pointer(event, svg.node());
    if (x) onHover?.(x.invert(px));                // dashed line in every panel
    const index = Math.floor((py - MARGIN.top) / layout.rowH);
    const member = data.members[index];
    if (!member) return hideHover();

    // Highlight the row
    hoverRow
      .style("display", null)
      .attr("x", 0).attr("width", layout.width)
      .attr("y", MARGIN.top + index * layout.rowH).attr("height", layout.rowH);

    // ── The readout: this sample's calls on the chromosome ───────
    //
    //      S075  ·  calls on chr7
    //               where (Mb)        length
    //      ■ loss   120.56–140.78     20.2 Mb   in view
    //      □ loss    10.10–10.40      300 kb    lowQual: not counted
    //
    const { calls, chromInfo } = data;
    const rows = member.calls.map((i) => {
      const filtered = !(calls.filter[i] === null || calls.filter[i] === "PASS");
      const note = filtered
        ? `${calls.filter[i]}: not counted`
        : member.inWindow.includes(i) ? "in view" : "";
      return `<tr class="${filtered ? "muted" : ""}">
        <th scope="row"><span class="swatch ${calls.direction[i]}${filtered ? " hollow" : ""}"></span>${WORD[calls.direction[i]]}</th>
        <td class="where">${mb(calls.start[i])}–${mb(calls.end[i])}</td>
        <td class="num">${length(calls.end[i] - calls.start[i])}</td>
        <td class="note">${note}</td></tr>`;
    });

    readout.innerHTML = `
      <div class="readout-title">${member.sample_id} <span class="muted">· calls on ${chromInfo.chrom}</span></div>
      <table>
        <thead><tr><th></th><th>where (Mb)</th><th class="num">length</th><th></th></tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
      <p class="readout-note">Click the row to see this sample's log2 evidence.</p>`;
    readout.classList.add("active");
  }

  // When the pointer isn't over a row: say what the readout is for
  function showIdleReadout() {
    readout.classList.remove("active");
    readout.innerHTML = `
      <div class="readout-title muted">Hover a sample</div>
      <p class="readout-note">Its calls on this chromosome appear here.</p>`;
  }
  showIdleReadout();

  // Clicking a row asks main.js to open that sample (it doesn't open it
  // itself: the choice goes through the store, so it's in the URL)
  function onClick(event) {
    const [, py] = d3.pointer(event, svg.node());
    const member = data.members[Math.floor((py - MARGIN.top) / layout.rowH)];
    if (member) onPick?.(member.sample_id);
  }

  function hideHover() {
    hoverRow.style("display", "none");
    showIdleReadout();
  }

  return { setData, setChosen, drawWindow, overlay, showGuide };
}

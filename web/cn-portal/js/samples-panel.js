// ═════════════════════════════════════════════════════════════════
//  samples-panel.js · The samples behind the selected peak
// ═════════════════════════════════════════════════════════════════
//
//  WHAT IT SHOWS
//    One row per sample that reported a gain (or loss) at the selected
//    position. Each row draws that sample's calls in that direction along
//    the SAME x-axis as the plot above:
//
//        ────■■■■■■■■■■■■■■■■■■────────   S017   broad loss
//        ──────────■■■■■│■■──────────────   S203   focal loss
//        ───────────■■■■│■■■■■■■■■■■■■■■   S118   different breakpoint
//                       ↑ selected position
//
//      solid bar      the call that covers the selected position
//      lighter bar    the same sample's other calls in this direction
//      outlined bar   a FILTERED call (shown, never counted)
//
//    Rows are sorted by where the covering call starts, then ends, so
//    a shared focal event lines up as a column and broad events with
//    different breakpoints form a staircase.
//
//  LINKED TO THE PLOT
//    • x-axis: the plot calls drawWindow({ x }) on EVERY frame it draws
//      (zooming, panning, animating), so the two can never drift apart.
//    • zoom: main.js registers this panel's overlay with the plot
//      (plot.addZoomTarget), so scrolling or dragging here zooms both.
//
//  CLICK A ROW
//    → that sample's log2 evidence opens below (log2-panel.js). The
//    chosen row gets a highlight band that slides with it.
//
//  D3 TRANSITIONS
//    When the selection changes, rows are joined BY SAMPLE ID. A sample
//    that's in both the old and new list slides to its new row; new
//    samples fade in; samples that dropped out fade away.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";


// ─────────────────────────────────────────────────────────────────
//  Settings: the left/right margins MUST match recurrence-plot.js,
//  so a base pair sits at the same pixel in both panels.
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 8, right: 16, bottom: 8, left: 52 };
const MAX_HEIGHT = 420;      // rows shrink to fit, rather than scroll
const ROW_MAX = 14;          // px per row, at most…
const ROW_MIN = 3;           // …and at least
const LABEL_MIN_ROW = 11;    // only label rows tall enough to read
const DURATION = 500;

const mb = (bp) => d3.format(",.2f")(bp / 1e6);


export function createSamplesPanel(container, tooltip, { onPick } = {}) {

  // ── 1. SVG layers (created once) ─────────────────────────────────
  const svg = d3.select(container).append("svg").attr("class", "samples");
  const clipId = "samples-clip";
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");
  // the chosen sample: a faint band across the row + a mark in the margin
  const chosenRow = svg.append("g").attr("class", "chosen-row").style("opacity", 0);
  const chosenBand = chosenRow.append("rect").attr("class", "band");
  const chosenMark = chosenRow.append("rect").attr("class", "mark");
  const gRows = svg.append("g").attr("class", "rows");
  const pin = svg.append("line").attr("class", "pin");
  const hoverRow = svg.append("rect").attr("class", "hover-row").style("display", "none");
  const overlay = svg.append("rect").attr("class", "overlay pannable pickable");

  let data = null;        // { chromInfo, calls, members, direction, pos }
  let x = null;           // the plot's current x-scale (genome bp → px)
  let layout = null;      // { width, rowH, height }
  let chosen = null;      // sample id whose evidence is open, or null


  // ═══════════════════════════════════════════════════════════════
  //  2. setData: a new selection (or null to clear)
  // ═══════════════════════════════════════════════════════════════
  function setData(next) {
    data = next;
    container.hidden = !data || data.members.length === 0;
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
      .on("pointerleave", hideHover)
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

    // ── 2d. The bars: one per call of this sample in this direction ─
    //    Each bar keeps its OWN start/end. (It used to look them up by
    //    index in data.calls, but rows that are still fading out after a
    //    caller switch would then read the NEW caller's calls → NaN.)
    const { calls, direction } = data;
    rows.select("g.bars")
      .selectAll("rect")
      .data((m) => m.calls.map((i) => ({
        i,
        start: calls.start[i],
        end: calls.end[i],
        covering: m.covering.includes(i),
        filtered: !(calls.filter[i] === null || calls.filter[i] === "PASS"),
      })), (d) => d.i)
      .join("rect")
      .attr("class", (d) => `call ${direction}${d.covering ? " covering" : ""}${d.filtered ? " filtered" : ""}`)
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
    if (data && !container.hidden) positionBars();
  }

  function positionBars() {
    const { chromInfo, pos } = data;
    const toPx = (bp) => x(chromInfo.offset + bp);

    gRows.selectAll("rect.call")
      .attr("x", (d) => toPx(d.start))
      .attr("width", (d) => Math.max(1, toPx(d.end) - toPx(d.start)));

    const px = toPx(pos);
    pin
      .attr("x1", px).attr("x2", px)
      .attr("y1", 0).attr("y2", layout.height)
      .style("display", px < MARGIN.left || px > layout.width - MARGIN.right ? "none" : null);
  }


  // ═══════════════════════════════════════════════════════════════
  //  4. Hover: which row, and what did that sample call?
  // ═══════════════════════════════════════════════════════════════
  function onPointerMove(event) {
    const [px, py] = d3.pointer(event, svg.node());
    const index = Math.floor((py - MARGIN.top) / layout.rowH);
    const member = data.members[index];
    if (!member) return hideHover();

    // Highlight the row
    hoverRow
      .style("display", null)
      .attr("x", 0).attr("width", layout.width)
      .attr("y", MARGIN.top + index * layout.rowH).attr("height", layout.rowH);

    // List this sample's calls in this direction
    const { calls, chromInfo, direction } = data;
    const lines = member.calls.map((i) => {
      const filtered = !(calls.filter[i] === null || calls.filter[i] === "PASS");
      const note = member.covering.includes(i)
        ? "covers the selection"
        : filtered ? `${calls.filter[i]}: filtered, not counted` : "";
      return `<div class="row${filtered ? " muted" : ""}">
        <span class="swatch ${direction}${filtered ? " hollow" : ""}"></span>
        ${chromInfo.chrom}:${mb(calls.start[i])}–${mb(calls.end[i])} Mb
        <span class="muted">${note ? "· " + note : ""}</span></div>`;
    });

    tooltip.innerHTML = `
      <div class="title">${member.sample_id}</div>
      <div class="muted">${direction} calls on ${chromInfo.chrom}</div>
      ${lines.join("")}
      <div class="hint">Click to see this sample's log2 evidence.</div>`;
    tooltip.hidden = false;

    const tipWidth = tooltip.offsetWidth;
    const flip = px + 16 + tipWidth > layout.width;
    tooltip.style.left = `${flip ? px - 16 - tipWidth : px + 16}px`;
    tooltip.style.top = `${Math.max(0, py - 10)}px`;
  }

  // Clicking a row asks main.js to open that sample (it doesn't open it
  // itself: the choice goes through the store, so it's in the URL)
  function onClick(event) {
    const [, py] = d3.pointer(event, svg.node());
    const member = data.members[Math.floor((py - MARGIN.top) / layout.rowH)];
    if (member) onPick?.(member.sample_id);
  }

  function hideHover() {
    hoverRow.style("display", "none");
    tooltip.hidden = true;
  }

  return { setData, setChosen, drawWindow, overlay };
}

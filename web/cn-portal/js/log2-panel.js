// ═════════════════════════════════════════════════════════════════
//  log2-panel.js · One sample's evidence: log2 bins and segments
// ═════════════════════════════════════════════════════════════════
//
//  WHAT IT SHOWS
//    The raw measurements behind ONE sample's calls, on the SAME x-axis
//    as the plot and the sample rows above it:
//
//       +2 ┤                                              ▲ clipped bin
//       +1 ┤
//        0 ┼·.·:·.·:·.·:·.·━━━━━━━━━━━━·:·.·:·.·:·.·:·.·:·   ← segment ≈ 0
//       −1 ┤             ·:·.·:·.·:·.·
//          └─────────────[  loss call  ]─────────────────
//                        ━━━━━━━━━━━━━━  segment
//
//      dots       bins: read depth vs. a reference, as log2 (0 = normal)
//      lines      segments: the caller's level for each stretch
//      shading    the caller's own gain / loss calls for this sample
//                 (dashed outline = a filtered call, not counted)
//
//    The y-axis is FIXED at −2…+2 for every sample, so flicking through
//    samples with ↑/↓ compares like with like. Bins beyond it are drawn
//    as small triangles at the edge, so you know they're there.
//
//  WHY A <canvas> FOR THE DOTS
//    A chromosome has thousands of bins (and real data can have far
//    more). An SVG element per dot would be slow to move on every zoom
//    frame. A canvas is one image we repaint: cheap, at any count.
//    Everything with few elements (segments, axes, shading) stays SVG,
//    so D3 can animate it.
//
//  DRAG TO MOVE
//    Grab the plot and drag sideways: the whole page moves along the
//    chromosome with you, like sliding the track's overview box.
//
//  HOVER
//    The nearest bin gets a ring, and its value, its segment and the
//    caller's call there go in a fixed table to the RIGHT of the panel.
//
//  LINKED LIKE THE SAMPLES PANEL
//    drawWindow({ x }) on every plot frame (zoom on the chromosome track).
//
//  D3 TRANSITIONS (moving to another sample)
//    • each new segment line starts at the OLD sample's level at that
//      spot and glides to its own, so you see what changed;
//    • the dots cross-fade (old out, new in) on the canvas, driven by
//      d3.timer, the same clock D3 transitions use.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { lastStartAtOrBefore, levelAt, nearestBin } from "./data.js";
import { enableDragPan } from "./drag-pan.js";
import { WORD } from "./kinds.js";
import { createGuideLine, guidePx } from "./hover-guide.js";
import { reducedMotion } from "../../shared/dom.js";
import { mb } from "./format.js";


// ─────────────────────────────────────────────────────────────────
//  Settings. Left/right margins MUST match recurrence-plot.js.
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 12, right: 16, bottom: 26, left: 52 };
const HEIGHT = 240;
const Y_LIMIT = 2;               // y-axis is −2 … +2 for every sample
const DOT_RADIUS = 1.6;
const DURATION = 450;

const signed = d3.format("+.2f");


// Build the panel once; it returns { setData, … } and redraws itself
// whenever main.js hands it a new sample or window
// The call directions shaded behind the dots (neutral calls are not)
const SHADED = new Set(["gain", "loss", "loh"]);

export function createLog2Panel(container, readout, { onPan, onHover } = {}) {

  // ── 1. Layers, back to front ─────────────────────────────────────
  //    canvas (dots) sits UNDER the svg; the svg background is empty,
  //    so the dots show through.
  const canvas = d3.select(container).append("canvas").attr("class", "bins").node();
  const ctx = canvas.getContext("2d");

  const svg = d3.select(container).append("svg").attr("class", "log2");
  const clipId = "log2-clip";
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");
  const gCalls = svg.append("g").attr("class", "called").attr("clip-path", `url(#${clipId})`);
  const gGrid = svg.append("g").attr("class", "grid");
  const zeroLine = svg.append("line").attr("class", "zero");
  const gSegments = svg.append("g").attr("class", "segments").attr("clip-path", `url(#${clipId})`);
  const gYAxis = svg.append("g").attr("class", "axis y");
  const gXAxis = svg.append("g").attr("class", "axis x");
  const hoverDot = svg.append("circle").attr("class", "hover-dot").attr("r", 4).style("display", "none");
  const guide = createGuideLine(svg);             // the shared dashed line
  const overlay = svg.append("rect").attr("class", "overlay");

  let data = null;         // { chromInfo, evidence, sampleId, calls }
  let previous = null;     // the sample shown before, for the cross-fade
  let fade = 1;            // 0 → 1 while cross-fading
  let x = null;            // the plot's x-scale (genome bp → px)
  let size = null;         // { width, left, right, top, bottom }
  let y = null;
  let timer = null;
  let guideBp = null;      // the hovered genome position (any panel), or null

  // Grab the plot and drag sideways to move along the chromosome
  if (onPan) enableDragPan(overlay, { getView: () => data && { x, chromInfo: data.chromInfo }, onPan });


  // ═══════════════════════════════════════════════════════════════
  //  2. setData: a new sample (or null to hide)
  // ═══════════════════════════════════════════════════════════════
  function setData(next) {
    const sameSample = data && next && data.sampleId === next.sampleId &&
      data.chromInfo.chrom === next.chromInfo.chrom;
    const changedSample = data?.evidence && next?.evidence && !sameSample;

    previous = changedSample ? data : null;
    data = next;
    container.hidden = !data || !data.evidence;
    readout.hidden = container.hidden;              // no plot → no readout either
    if (container.hidden) { hideHover(); return; }

    // ── 2a. Size ───────────────────────────────────────────────────
    const width = container.clientWidth;
    size = {
      width,
      left: MARGIN.left, right: width - MARGIN.right,
      top: MARGIN.top, bottom: HEIGHT - MARGIN.bottom,
    };
    const ratio = window.devicePixelRatio || 1;       // sharp dots on retina screens
    canvas.width = width * ratio;
    canvas.height = HEIGHT * ratio;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${HEIGHT}px`;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    svg.attr("width", width).attr("height", HEIGHT).attr("viewBox", [0, 0, width, HEIGHT]);
    clipRect.attr("x", size.left).attr("y", size.top)
      .attr("width", size.right - size.left).attr("height", size.bottom - size.top);
    overlay
      .attr("x", size.left).attr("y", 0)
      .attr("width", size.right - size.left).attr("height", HEIGHT)
      .on("pointermove", onPointerMove)
      .on("pointerleave", () => { hideHover(); onHover?.(null); });

    // ── 2b. y: fixed, the same for every sample ─────────────────────
    y = d3.scaleLinear([-Y_LIMIT, Y_LIMIT], [size.bottom, size.top]);
    drawYAxis();

    // ── 2c. Segments: keyed by sample, so a new sample = all new lines
    const { evidence, sampleId } = data;
    const segs = evidence.segments.start.map((start, i) => ({
      key: `${sampleId}/${i}`,
      start,
      end: evidence.segments.end[i],
      level: evidence.segments.log2[i],
    }));
    const oldSegments = previous?.evidence.segments ?? null;
    const animate = Boolean(previous) && !reducedMotion();
    const t = svg.transition("segments").duration(animate ? DURATION : 0).ease(d3.easeCubicInOut);
    const yOf = (level) => y(clampLevel(level));

    gSegments.selectAll("line")
      .data(segs, (d) => d.key)
      .join(
        // a new sample's segment starts at the OLD sample's level there
        (enter) => enter.append("line")
          .attr("y1", (d) => yOf(levelAt(oldSegments, (d.start + d.end) / 2)))
          .attr("y2", (d) => yOf(levelAt(oldSegments, (d.start + d.end) / 2))),
        (update) => update,
        (exit) => exit.transition(t).style("opacity", 0).remove()
      )
      .transition(t)
      .attr("y1", (d) => yOf(d.level))
      .attr("y2", (d) => yOf(d.level));

    // ── 2d. Dots: cross-fade on the canvas ─────────────────────────
    timer?.stop();
    if (animate) {
      fade = 0;
      timer = d3.timer((elapsed) => {
        fade = d3.easeCubicInOut(Math.min(1, elapsed / DURATION));
        drawBins();
        if (fade >= 1) { timer.stop(); previous = null; }
      });
    } else {
      fade = 1;
      previous = null;
    }

    if (x) draw();
  }


  // ═══════════════════════════════════════════════════════════════
  //  3. drawWindow: the plot moved. Repaint at the new x.
  //     Called on every frame, so no transitions here.
  // ═══════════════════════════════════════════════════════════════
  function drawWindow(frame) {
    x = frame.x;
    if (data && !container.hidden) { draw(); placeGuide(); }
  }

  // ── The shared dashed line, top to bottom of the plot ───────────
  function showGuide(bp) {
    guideBp = bp;
    placeGuide();
  }
  function placeGuide() {
    const px = size && guidePx(x, guideBp, size.left, size.right);
    if (px === null || !data || container.hidden) return guide.hide();
    guide.show(px, size.top, size.bottom);
  }

  function draw() {
    drawCalls();
    drawSegmentsX();
    drawXAxis();
    drawBins();
  }

  // chromosome position → pixel (the plot's x is in GENOME coordinates)
  const toPx = (bp) => x(data.chromInfo.offset + bp);

  // keep a level inside the y-axis, so lines and triangles sit at the edge
  const clampLevel = (v) => Math.max(-Y_LIMIT, Math.min(Y_LIMIT, v));


  // ─────────────────────────────────────────────────────────────
  //  3a. The caller's own calls for this sample, as shading
  //      gain → shaded above 0, loss → below 0, filtered → dashed outline
  //      CN-LOH → a light band over the whole height: the copy number
  //      (log2 ≈ 0) didn't change, only which parent the copies came from
  // ─────────────────────────────────────────────────────────────
  function sampleCalls(sample = data) {
    const { calls, sampleId } = sample;
    const out = [];
    for (let i = 0; i < calls.start.length; i++) {
      if (calls.sample_id[i] !== sampleId) continue;
      if (!SHADED.has(calls.direction[i])) continue;
      out.push({
        i,
        start: calls.start[i],
        end: calls.end[i],
        direction: calls.direction[i],
        filtered: !(calls.filter[i] === null || calls.filter[i] === "PASS"),
        filter: calls.filter[i],
      });
    }
    return out;
  }

  function drawCalls() {
    gCalls.selectAll("rect")
      .data(sampleCalls(), (d) => `${data.sampleId}/${d.i}`)
      .join("rect")
      .attr("class", (d) => `${d.direction}${d.filtered ? " filtered" : ""}`)
      .attr("x", (d) => toPx(d.start))
      .attr("width", (d) => Math.max(1, toPx(d.end) - toPx(d.start)))
      .attr("y", (d) => (d.direction === "loss" ? y(0) : size.top))
      .attr("height", (d) => (
        d.direction === "gain" ? y(0) - size.top
        : d.direction === "loss" ? size.bottom - y(0)
        : size.bottom - size.top));                     // loh: the whole height
  }


  // ─────────────────────────────────────────────────────────────
  //  3b. Segment lines: only x moves with the zoom (y is animated in setData)
  // ─────────────────────────────────────────────────────────────
  function drawSegmentsX() {
    gSegments.selectAll("line")
      .attr("x1", (d) => toPx(d.start))
      .attr("x2", (d) => toPx(d.end));
  }


  // ─────────────────────────────────────────────────────────────
  //  3c. The dots, on the canvas
  // ─────────────────────────────────────────────────────────────
  function drawBins() {
    if (!x) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.width, HEIGHT);

    // only paint inside the plot area
    ctx.beginPath();
    ctx.rect(size.left, size.top - 6, size.right - size.left, size.bottom - size.top + 12);
    ctx.clip();

    // colours come from the CSS tokens, read now; when the theme
    // changes, the "themechange" listener below paints again
    const css = getComputedStyle(container);
    const colours = {
      gain: css.getPropertyValue("--gain").trim(),
      loss: css.getPropertyValue("--loss").trim(),
      none: css.getPropertyValue("--ink-3").trim(),
    };

    if (previous) paintSample(previous, 1 - fade, colours);
    paintSample(data, fade, colours);
    ctx.restore();
  }

  // A canvas keeps the colours it was painted with, so repaint when
  // the light / dark theme changes (shared/theme.js fires this)
  document.addEventListener("themechange", () => {
    if (data) drawBins();
  });

  function paintSample(sample, alpha, colours) {
    if (alpha <= 0) return;
    const { bins } = sample.evidence;
    const offset = sample.chromInfo.offset;

    // which counted call (if any) covers a position → its colour
    const counted = sampleCalls(sample).filter((c) => !c.filtered);
    const colourAt = (pos) => {
      const c = counted.find((call) => call.start <= pos && pos < call.end);
      return c ? colours[c.direction] : colours.none;
    };

    // first and last bin on screen (bins are sorted by start)
    const [g0, g1] = x.domain();
    let i = Math.max(0, lastStartAtOrBefore(bins.start, g0 - offset));

    for (; i < bins.start.length && bins.start[i] + offset < g1; i++) {
      const mid = (bins.start[i] + bins.end[i]) / 2;
      const px = x(offset + mid);
      const value = bins.log2[i];
      ctx.fillStyle = colourAt(mid);

      if (Math.abs(value) <= Y_LIMIT) {
        // a normal dot
        ctx.globalAlpha = 0.55 * alpha;
        ctx.beginPath();
        ctx.arc(px, y(value), DOT_RADIUS, 0, 2 * Math.PI);
        ctx.fill();
      } else {
        // off the scale: a small triangle at the edge, pointing outwards
        const edge = value > 0 ? size.top : size.bottom;
        const dir = value > 0 ? -1 : 1;
        ctx.globalAlpha = 0.9 * alpha;
        ctx.beginPath();
        ctx.moveTo(px, edge + dir * 4);
        ctx.lineTo(px - 3.5, edge - dir * 2);
        ctx.lineTo(px + 3.5, edge - dir * 2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }


  // ─────────────────────────────────────────────────────────────
  //  3d. Axes and gridlines
  // ─────────────────────────────────────────────────────────────
  function drawYAxis() {
    const ticks = [-2, -1, 0, 1, 2];
    gGrid.selectAll("line")
      .data(ticks.filter((t) => t !== 0))
      .join("line")
      .attr("x1", size.left).attr("x2", size.right)
      .attr("y1", (t) => y(t)).attr("y2", (t) => y(t));
    zeroLine.attr("x1", size.left).attr("x2", size.right).attr("y1", y(0)).attr("y2", y(0));

    gYAxis
      .attr("transform", `translate(${size.left},0)`)
      .call(d3.axisLeft(y).tickValues(ticks).tickFormat((t) => (t === 0 ? "0" : d3.format("+~d")(t))).tickSizeOuter(0));
  }

  function drawXAxis() {
    // ticks in CHROMOSOME Mb, from the same pixels as the plot
    const [g0, g1] = x.domain();
    const offset = data.chromInfo.offset;
    const local = d3.scaleLinear([g0 - offset, g1 - offset], x.range());
    const ticks = local.ticks(8);
    const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1e6;
    const digits = Math.max(0, Math.ceil(-Math.log10(step / 1e6)));

    gXAxis
      .attr("transform", `translate(0,${size.bottom})`)
      .call(d3.axisBottom(local).tickValues(ticks).tickFormat((v) => mb(v, digits)).tickSizeOuter(0));
  }

  // ═══════════════════════════════════════════════════════════════
  //  4. Hover: the nearest bin, its segment, and the call there
  // ═══════════════════════════════════════════════════════════════
  function onPointerMove(event) {
    if (!x) return;
    const [px] = d3.pointer(event, svg.node());
    onHover?.(x.invert(px));                       // dashed line in every panel
    const { evidence, chromInfo, sampleId } = data;
    const pos = x.invert(px) - chromInfo.offset;

    const i = nearestBin(evidence.bins, pos);
    const hasBin = i >= 0;                         // call.cns alone has segments but no bins
    const binMid = hasBin ? (evidence.bins.start[i] + evidence.bins.end[i]) / 2 : pos;
    const value = hasBin ? evidence.bins.log2[i] : null;

    hoverDot.style("display", hasBin ? null : "none");
    if (hasBin) hoverDot.attr("cx", toPx(binMid)).attr("cy", y(clampLevel(value)));

    // the segment under the pointer
    const s = lastStartAtOrBefore(evidence.segments.start, pos);
    const inSegment = s >= 0 && pos < evidence.segments.end[s];
    const segLevel = inSegment ? signed(evidence.segments.log2[s]) : "–";
    const segWhere = inSegment
      ? `${mb(evidence.segments.start[s], 1)}–${mb(evidence.segments.end[s], 1)} Mb`
      : "";

    // the caller's calls here
    const here = sampleCalls().filter((c) => c.start <= pos && pos < c.end);
    const callText = here.length === 0
      ? `<span class="muted">none here</span>`
      : here.map((c) => `<span class="swatch ${c.direction}${c.filtered ? " hollow" : ""}"></span>${WORD[c.direction]}` +
          (c.filtered ? ` <span class="muted">(${c.filter}: not counted)</span>` : "")).join("<br>");

    // ── The readout: a fixed table to the right of the panel ─────
    //
    //      S075 · chr7:138.25 Mb
    //      Bin log2       −0.72
    //      Segment        −0.80   120.6–140.8 Mb
    //      Call           ■ loss
    //
    readout.innerHTML = `
      <div class="readout-title">${sampleId} <span class="muted">· ${chromInfo.chrom}:${mb(binMid)} Mb</span></div>
      <table>
        <tbody>
          <tr><th scope="row">Bin log2</th>
              <td class="num"><b>${hasBin ? signed(value) : "–"}</b></td>
              <td class="note">${!hasBin ? "no bin data" : Math.abs(value) > Y_LIMIT ? "off the scale" : ""}</td></tr>
          <tr><th scope="row">Segment</th>
              <td class="num"><b>${segLevel}</b></td>
              <td class="where">${segWhere}</td></tr>
          <tr><th scope="row">Call</th>
              <td colspan="2">${callText}</td></tr>
        </tbody>
      </table>`;
    readout.classList.add("active");
  }

  // When the pointer isn't over the panel: say what the readout is for
  function showIdleReadout() {
    readout.classList.remove("active");
    readout.innerHTML = `
      <div class="readout-title muted">Hover the log2 plot</div>
      <p class="readout-note">The nearest bin, its segment and the caller's call there appear here.</p>`;
  }
  showIdleReadout();

  function hideHover() {
    hoverDot.style("display", "none");
    showIdleReadout();
  }

  return { setData, drawWindow, overlay, showGuide };
}

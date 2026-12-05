// ═════════════════════════════════════════════════════════════════
//  recurrence-plot.js · The gain / loss frequency plot, drawn with D3
// ═════════════════════════════════════════════════════════════════
//
//  ONE PLOT, TWO VIEWS
//    Genome view      chromosomes 1–22, X, Y laid end to end, each as wide
//                     as it is long. Click one to open it.
//    Chromosome view  one chromosome. Scroll to zoom, drag to pan.
//
//    Both are drawn by the same code. The only difference is the list of
//    chromosomes on screen and where each one starts on the x-axis:
//
//      genome view:      x-axis = genome position   (chr2 starts at its offset)
//      chromosome view:  x-axis = chromosome position (offset 0)
//
//  WHAT'S DRAWN (back to front)
//      1. alternating chromosome bands   (genome view)
//      2. horizontal gridlines
//      3. gain area, above zero           red
//      4. loss area, below zero           blue
//      5. zero line
//      6. axes
//      7. hover line + an invisible rectangle that catches the mouse
//
//  THE Y-AXIS NEVER RESCALES WHEN YOU ZOOM
//    Its limit is the cohort-wide maximum for the current caller, fixed in
//    advance. A 5% peak looks like 5% at every zoom level, so zooming in
//    can't make a rare event look common.
//
//  D3 PATTERN USED THROUGHOUT:  selection.data(rows).join("tag")
//    "Make one <tag> per row: add missing ones, remove extra ones,
//    update the rest." It's the D3 equivalent of mapping rows to geoms.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { chromAt, peakInRange } from "./data.js";
import { reduceToPixels } from "./profile.js";


// ─────────────────────────────────────────────────────────────────
//  Settings
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 20, right: 16, bottom: 40, left: 52 };
const HEIGHT = 360;
const MIN_WINDOW_BP = 20_000;     // the furthest you can zoom in
const LABEL_GAP_PX = 18;          // spacing between chromosome labels

// Number formatting
const pct = d3.format(".0%");                   // 0.183 → "18%"
const mb = (bp) => d3.format(",.2f")(bp / 1e6);  // 140123456 → "140.12"
const shortName = (chrom) => chrom.replace(/^chr/, "");


// ═════════════════════════════════════════════════════════════════
//  createRecurrencePlot: build the SVG once, return an update function
// ═════════════════════════════════════════════════════════════════
//
//  container  the <div> to draw into
//  tooltip    the <div> used for the hover tooltip
//  callbacks  { onChooseChrom(chrom), onZoom(domain) }: how the plot
//             asks the page to change the state (it never changes it itself)
// ─────────────────────────────────────────────────────────────────
export function createRecurrencePlot(container, tooltip, callbacks) {

  // ── 1. The SVG and its layers (created once, reused every draw) ─
  const svg = d3.select(container).append("svg").attr("class", "recurrence");

  // A clip path stops areas spilling over the margins while panning
  const clipId = "plot-clip";
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");

  const gBands = svg.append("g").attr("class", "bands");
  const gGrid = svg.append("g").attr("class", "grid");
  const gData = svg.append("g").attr("clip-path", `url(#${clipId})`);
  const gGain = gData.append("g").attr("class", "gain");
  const gLoss = gData.append("g").attr("class", "loss");
  const zeroLine = svg.append("line").attr("class", "zero");
  const gXAxis = svg.append("g").attr("class", "axis x");
  const gYAxis = svg.append("g").attr("class", "axis y");
  const gDirLabels = svg.append("g").attr("class", "dir-labels");
  const hoverLine = svg.append("line").attr("class", "hover-line").style("display", "none");
  const overlay = svg.append("rect").attr("class", "overlay");

  // ── 2. Zoom behaviour (only switched on in chromosome view) ────
  //   d3.zoom tracks a "transform" (scale k, shift x) from mouse wheel
  //   and drag. We turn that into a new visible window [start, end).
  const zoom = d3.zoom().on("zoom", onZoomEvent);
  let baseX = null;                 // x-scale for the whole chromosome (zoom level 1)

  // Remembered between draws, used by hover and zoom
  let current = null;               // { state, data, x, y, chroms }


  // ═══════════════════════════════════════════════════════════════
  //  update(state, data): redraw for a new state
  //    data = { manifest, recurrence, nProfiled, yMax }
  // ═══════════════════════════════════════════════════════════════
  function update(state, data) {
    const width = container.clientWidth;
    const left = MARGIN.left;
    const right = width - MARGIN.right;
    const top = MARGIN.top;
    const bottom = HEIGHT - MARGIN.bottom;

    svg.attr("width", width).attr("height", HEIGHT).attr("viewBox", [0, 0, width, HEIGHT]);
    clipRect.attr("x", left).attr("y", 0).attr("width", right - left).attr("height", HEIGHT);

    // ── 2a. Which chromosomes are on screen, and the x-scale ─────
    const { manifest } = data;
    let chroms;          // [{ chrom, length, offset }] with offset in AXIS coordinates
    let x;

    if (state.chrom === null) {
      chroms = manifest.chromosomes;
      const total = d3.sum(chroms, (c) => c.length);
      x = d3.scaleLinear([0, total], [left, right]);
    } else {
      const info = manifest.chromosomes.find((c) => c.chrom === state.chrom);
      chroms = [{ ...info, offset: 0 }];
      x = d3.scaleLinear(state.domain, [left, right]);
      baseX = d3.scaleLinear([0, info.length], [left, right]);
    }

    // ── 2b. The y-scale: gains up, losses down, fixed limit ──────
    const y = d3.scaleLinear([-data.yMax, data.yMax], [bottom, top]);

    current = { state, data, x, y, chroms };

    drawBands(chroms, x, top, bottom, state.chrom === null);
    drawGrid(y, left, right);
    drawProfiles(chroms, data, x, y, left, right);
    zeroLine.attr("x1", left).attr("x2", right).attr("y1", y(0)).attr("y2", y(0));
    drawXAxis(state, chroms, x, bottom);
    drawYAxis(y, left, top, bottom);

    // ── 2c. Interaction layer ────────────────────────────────────
    overlay
      .attr("x", left).attr("y", top)
      .attr("width", right - left).attr("height", bottom - top)
      .classed("clickable", state.chrom === null)
      .classed("pannable", state.chrom !== null)
      .on("pointermove", onPointerMove)
      .on("pointerleave", hideHover)
      .on("click", onClick);

    setUpZoom(state, left, right, top, bottom);

    // If the pointer is still over the plot (e.g. while zooming),
    // refresh the tooltip so it matches the new picture
    if (lastPointer) showHoverAt(lastPointer);
  }


  // ─────────────────────────────────────────────────────────────
  //  3. Drawing helpers
  // ─────────────────────────────────────────────────────────────

  // 3a. Alternating shaded bands, one per chromosome (genome view only)
  function drawBands(chroms, x, top, bottom, isGenome) {
    const rows = isGenome ? chroms.filter((_, i) => i % 2 === 0) : [];
    gBands.selectAll("rect")
      .data(rows, (d) => d.chrom)
      .join("rect")
      .attr("x", (d) => x(d.offset))
      .attr("width", (d) => x(d.offset + d.length) - x(d.offset))
      .attr("y", top)
      .attr("height", bottom - top);
  }

  // 3b. Light horizontal gridlines at each y tick
  function drawGrid(y, left, right) {
    gGrid.selectAll("line")
      .data(y.ticks(6).filter((t) => t !== 0))
      .join("line")
      .attr("x1", left).attr("x2", right)
      .attr("y1", (t) => y(t)).attr("y2", (t) => y(t));
  }

  // 3c. The gain and loss areas: one path per chromosome per direction,
  //     so a step never joins the end of one chromosome to the next.
  function drawProfiles(chroms, data, x, y, left, right) {
    const n = data.nProfiled;
    const shapes = [];

    for (const c of chroms) {
      // Only the part of this chromosome that's on screen
      const pxMin = Math.max(left, x(c.offset));
      const pxMax = Math.min(right, x(c.offset + c.length));
      if (pxMax <= pxMin) continue;

      // One value per pixel column: the highest count in that column
      const cols = data.recurrence.chromosomes[c.chrom];
      const px = reduceToPixels(cols, (pos) => x(c.offset + pos), pxMin, pxMax);

      shapes.push({
        chrom: c.chrom,
        gain: stepPath(px.x0, px.gain, (v) => y(v / n), y(0)),
        loss: stepPath(px.x0, px.loss, (v) => y(-v / n), y(0)),
      });
    }

    gGain.selectAll("path").data(shapes, (d) => d.chrom).join("path").attr("d", (d) => d.gain);
    gLoss.selectAll("path").data(shapes, (d) => d.chrom).join("path").attr("d", (d) => d.loss);
  }

  // Build an SVG path string for a "staircase" area from per-pixel values.
  //   Each column i is a flat step from x0+i to x0+i+1 at height values[i].
  //   d3.area + curveStepAfter does the stair-stepping for us.
  function stepPath(x0, values, toY, baselineY) {
    const points = Array.from(values, (v, i) => [x0 + i, v]);
    points.push([x0 + values.length, values[values.length - 1] ?? 0]);   // close the last step

    return d3.area()
      .curve(d3.curveStepAfter)
      .x((p) => p[0])
      .y0(baselineY)
      .y1((p) => toY(p[1]))(points);
  }

  // 3d. X-axis: chromosome names (genome view) or Mb ticks (chromosome view)
  function drawXAxis(state, chroms, x, bottom) {
    gXAxis.attr("transform", `translate(0,${bottom})`);

    if (state.chrom === null) {
      // Label each chromosome at its middle, skipping labels that would
      // collide (small chromosomes on a narrow screen)
      let lastRight = -Infinity;
      const labels = [];
      for (const c of chroms) {
        const cx = x(c.offset + c.length / 2);
        if (cx - lastRight >= LABEL_GAP_PX) {
          labels.push({ chrom: c.chrom, cx });
          lastRight = cx;
        }
      }
      gXAxis.selectAll("*").remove();
      gXAxis.selectAll("text.chrom-label")
        .data(labels)
        .join("text")
        .attr("class", "chrom-label")
        .attr("x", (d) => d.cx)
        .attr("y", 18)
        .text((d) => shortName(d.chrom));
    } else {
      gXAxis.selectAll("text.chrom-label").remove();

      // Just enough decimals for the tick spacing:
      //   ticks 20 Mb apart → "140"    0.5 Mb apart → "140.5"    10 kb → "140.12"
      const nTicks = Math.max(3, Math.floor((x.range()[1] - x.range()[0]) / 90));
      const ticks = x.ticks(nTicks);
      const stepMb = ticks.length > 1 ? (ticks[1] - ticks[0]) / 1e6 : 1;
      const decimals = Math.max(0, Math.ceil(-Math.log10(stepMb)));

      gXAxis.call(
        d3.axisBottom(x)
          .ticks(nTicks)
          .tickFormat((bp) => d3.format(`,.${decimals}f`)(bp / 1e6))
          .tickSizeOuter(0)
      );
      gXAxis.selectAll("text.axis-title").data([state.chrom]).join("text")
        .attr("class", "axis-title")
        .attr("x", x.range()[1])
        .attr("y", 34)
        .text((chrom) => `${chrom} position (Mb)`);
    }
  }

  // 3e. Y-axis: percentages, both directions shown as POSITIVE numbers
  function drawYAxis(y, left, top, bottom) {
    gYAxis
      .attr("transform", `translate(${left},0)`)
      .call(
        d3.axisLeft(y)
          .ticks(6)
          .tickFormat((t) => pct(Math.abs(t)))
          .tickSizeOuter(0)
      );

    // "Gain" above zero, "Loss" below, so the direction is never a guess
    gDirLabels.selectAll("text")
      .data([
        { text: "Gain ↑", y: top + 12, cls: "gain-label" },
        { text: "Loss ↓", y: bottom - 6, cls: "loss-label" },
      ])
      .join("text")
      .attr("class", (d) => d.cls)
      .attr("x", left + 8)
      .attr("y", (d) => d.y)
      .text((d) => d.text);
  }


  // ─────────────────────────────────────────────────────────────
  //  4. Hover: pixel → position → the exact interval(s) underneath
  // ─────────────────────────────────────────────────────────────
  let lastPointer = null;

  function onPointerMove(event) {
    lastPointer = d3.pointer(event, svg.node());
    showHoverAt(lastPointer);
  }

  function hideHover() {
    lastPointer = null;
    hoverLine.style("display", "none");
    tooltip.hidden = true;
  }

  // Which chromosome + which stretch of it does this pixel column cover?
  function locate(px) {
    const { state, data, x, chroms } = current;
    const col = Math.floor(px);
    const a = x.invert(col);           // left edge of the pixel, axis coordinates
    const b = x.invert(col + 1);       // right edge

    const c = state.chrom === null
      ? chromAt(data.manifest.chromosomes, (a + b) / 2)
      : chroms[0];
    if (!c) return null;

    // Back to chromosome coordinates, clipped to the chromosome
    const lo = Math.max(0, Math.floor(a - c.offset));
    const hi = Math.min(c.length, Math.ceil(b - c.offset));
    if (hi <= lo) return null;
    return { chrom: c.chrom, lo, hi, mid: Math.floor((lo + hi) / 2) };
  }

  function showHoverAt([px, py]) {
    const where = locate(px);
    if (!where) return hideHover();

    const { data } = current;
    const cols = data.recurrence.chromosomes[where.chrom];
    const n = data.nProfiled;

    // The same rows the plot drew for this pixel: highest gain, highest loss
    const gain = peakInRange(cols, "gain", where.lo, where.hi);
    const loss = peakInRange(cols, "loss", where.lo, where.hi);
    const pixelBp = where.hi - where.lo;

    // ── Tooltip text ─────────────────────────────────────────────
    const line = (dir, peak) => {
      if (peak.n === 0) return `<div class="row muted">No ${dir}s reported here</div>`;
      return `
        <div class="row"><span class="swatch ${dir}"></span>
          <b>${pct(peak.n / n)} ${dir}</b>
          <span class="muted">· ${peak.n}/${n} samples reported a ${dir}</span></div>
        <div class="row muted extent">${where.chrom}:${mb(peak.start)}–${mb(peak.end)} Mb</div>`;
    };

    tooltip.innerHTML = `
      <div class="title">${where.chrom}:${mb(where.mid)} Mb</div>
      ${line("gain", gain)}
      ${line("loss", loss)}
      ${pixelBp > 50_000
        ? `<div class="hint">This pixel spans ${mb(pixelBp)} Mb; showing its highest values.
           ${current.state.chrom === null ? "Click to open the chromosome." : "Scroll to zoom in."}</div>`
        : ""}`;
    tooltip.hidden = false;

    // ── Position: beside the cursor, flipped near the right edge ──
    const box = container.getBoundingClientRect();
    const tipWidth = tooltip.offsetWidth;
    const flip = px + 16 + tipWidth > box.width;
    tooltip.style.left = `${flip ? px - 16 - tipWidth : px + 16}px`;
    tooltip.style.top = `${Math.max(0, py - 20)}px`;

    hoverLine
      .style("display", null)
      .attr("x1", px).attr("x2", px)
      .attr("y1", MARGIN.top).attr("y2", HEIGHT - MARGIN.bottom);
  }


  // ─────────────────────────────────────────────────────────────
  //  5. Click: in genome view, open the chromosome under the cursor
  //     (In chromosome view a click will select a position in the
  //      next branch; for now it does nothing, so dragging to pan is
  //      never mistaken for a click.)
  // ─────────────────────────────────────────────────────────────
  function onClick(event) {
    if (current.state.chrom !== null) return;
    const [px] = d3.pointer(event, svg.node());
    const where = locate(px);
    if (where) {
      hideHover();
      callbacks.onChooseChrom(where.chrom);
    }
  }


  // ─────────────────────────────────────────────────────────────
  //  6. Zoom and pan (chromosome view)
  // ─────────────────────────────────────────────────────────────
  let applyingState = false;     // true while WE move the zoom (not the user)

  function setUpZoom(state, left, right, top, bottom) {
    if (state.chrom === null) {
      overlay.on(".zoom", null);                 // switch zoom off
      return;
    }

    const length = baseX.domain()[1];
    zoom
      .scaleExtent([1, length / MIN_WINDOW_BP])  // from whole chromosome to 20 kb
      .extent([[left, top], [right, bottom]])
      .translateExtent([[left, top], [right, bottom]])   // can't pan off the ends
      .filter((event) => !event.button && event.type !== "dblclick");
    overlay.call(zoom);

    // Make d3.zoom's idea of the transform match state.domain. This
    // matters when the window changed some OTHER way (the URL, the reset
    // button), so the next scroll continues from the right place.
    //   A transform maps x → x·k + tx. For our window [d0, d1):
    //     k  = whole chromosome / window
    //     tx = left − k · baseX(d0)
    const [d0, d1] = state.domain;
    const k = length / (d1 - d0);
    const transform = d3.zoomIdentity.translate(left - k * baseX(d0), 0).scale(k);

    applyingState = true;
    overlay.call(zoom.transform, transform);
    applyingState = false;
  }

  function onZoomEvent(event) {
    if (applyingState || !current || current.state.chrom === null) return;

    // New window = the base scale, stretched and shifted by the transform
    const [d0, d1] = event.transform.rescaleX(baseX).domain();
    const length = baseX.domain()[1];
    callbacks.onZoom([Math.max(0, Math.round(d0)), Math.min(length, Math.round(d1))]);
  }

  return { update };
}

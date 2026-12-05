// ═════════════════════════════════════════════════════════════════
//  recurrence-plot.js · The gain / loss frequency plot, drawn with D3
// ═════════════════════════════════════════════════════════════════
//
//  ONE PLOT, ONE COORDINATE SYSTEM
//    Everything is placed in GENOME coordinates: chr1 starts at 0, chr2
//    starts where chr1 ends, and so on. A "view" is just the visible window
//    of that long axis:
//
//      whole genome    [0, 3.1 Gb)
//      chr7            [offset(chr7), offset(chr7) + 159 Mb)
//      zoomed on 7q    [offset(chr7) + 138 Mb, offset(chr7) + 142 Mb)
//
//    That's what makes smooth transitions easy: moving from the genome to
//    chr7 just means sliding the window from one range to another, and
//    redrawing at every step in between. The other chromosomes slide off
//    the edges on their own.
//
//  HOW A TRANSITION WORKS (section 4)
//    d3.transition() calls a function ~60 times a second with t going
//    0 → 1. At each t we work out the in-between window, y-limit and
//    caller mix, and redraw. Three D3 helpers do the maths:
//      d3.interpolateZoom    a smooth path between two windows: zooms out a
//                            little, pans, then zooms in, the way a map does
//      d3.interpolateNumber  y-limit, and the blend between two callers
//      d3.easeCubicInOut     starts slow, speeds up, settles gently
//
//    Direct manipulation (scroll-zoom, drag-pan) is NOT animated. It
//    follows your hand immediately. Only jumps animate: opening a
//    chromosome, Back, Reset zoom, switching caller.
//
//  WHAT'S DRAWN (back to front)
//      1. alternating chromosome bands    (fade out inside one chromosome)
//      2. horizontal gridlines
//      3. gain area above zero, loss area below
//      4. zero line
//      5. axes: chromosome names ⇄ Mb ticks (cross-fade with zoom level)
//      6. the selection: outline of the chosen step + a marker line
//      7. hover line + an invisible rectangle that catches the mouse
//
//  CLICK vs DRAG (chromosome view)
//    A click (pointer moves < 3 px) SELECTS: "who has a gain/loss exactly
//    here?" Above zero asks about gains, below about losses. A drag PANS.
//    They never get confused, because d3.zoom swallows the click that
//    ends a drag.
//
//  THE Y-AXIS NEVER RESCALES WHEN YOU ZOOM
//    Its limit is the cohort-wide maximum for the current caller. A 5% peak
//    looks like 5% at every zoom level. (It does change, smoothly, when you
//    switch caller, because each caller has its own maximum.)
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { chromAt, findRow, peakInRange } from "./data.js";
import { reduceToPixels } from "./profile.js";


// ─────────────────────────────────────────────────────────────────
//  Settings
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 20, right: 16, bottom: 40, left: 52 };
const HEIGHT = 360;
const MIN_WINDOW_BP = 20_000;     // the furthest you can zoom in
const LABEL_GAP_PX = 18;          // spacing between chromosome labels

// Animation timing (milliseconds)
const DURATION_MIN = 450;
const DURATION_MAX = 1300;
const DURATION_CALLER = 600;

// People can ask their OS for less motion; respect that
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Number formatting
const pct = d3.format(".0%");                   // 0.183 → "18%"
const mb = (bp) => d3.format(",.2f")(bp / 1e6);  // 140123456 → "140.12"
const shortName = (chrom) => chrom.replace(/^chr/, "");
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const PLURAL = { gain: "gains", loss: "losses" };


// ═════════════════════════════════════════════════════════════════
//  createRecurrencePlot: build the SVG once, return an update function
// ═════════════════════════════════════════════════════════════════
//
//  container  the <div> to draw into
//  tooltip    the <div> used for the hover tooltip
//  callbacks  how the plot asks the page to change the state (it never
//             changes it itself):
//               onChooseChrom(chrom)        a chromosome was clicked (genome view)
//               onZoom(domain)              the window was zoomed / panned
//               onSelect({pos, direction})  a gain or loss was clicked (null = clear)
//               onFrame({ x })              every redraw, so linked panels can
//                                           follow the same x-axis frame by frame
// ─────────────────────────────────────────────────────────────────
export function createRecurrencePlot(container, tooltip, callbacks) {

  // ── 1. The SVG and its layers (created once, reused every frame) ─
  const svg = d3.select(container).append("svg").attr("class", "recurrence");

  // A clip path stops areas spilling over the margins while moving
  const clipId = "plot-clip";
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");

  const gBands = svg.append("g").attr("class", "bands").attr("clip-path", `url(#${clipId})`);
  const gGrid = svg.append("g").attr("class", "grid");
  const gData = svg.append("g").attr("clip-path", `url(#${clipId})`);
  const gGain = gData.append("g").attr("class", "gain");
  const gLoss = gData.append("g").attr("class", "loss");
  const zeroLine = svg.append("line").attr("class", "zero");
  const gChromLabels = svg.append("g").attr("class", "chrom-labels");
  const gMbAxis = svg.append("g").attr("class", "axis x");
  const mbTitle = svg.append("text").attr("class", "axis-title");
  const gYAxis = svg.append("g").attr("class", "axis y");
  const gDirLabels = svg.append("g").attr("class", "dir-labels");
  const gSelection = svg.append("g").attr("class", "selection");
  const hoverLine = svg.append("line").attr("class", "hover-line").style("display", "none");
  const overlay = svg.append("rect").attr("class", "overlay");

  // ── 2. What's on screen right now ────────────────────────────────
  //   A "frame" is everything needed to draw one picture:
  //     { domain: [a, b] in genome bp, yMax, rec, n, prev: {rec, n} | null, blend }
  //   `prev` + `blend` are only used while morphing between two callers.
  let shown = null;              // the frame currently drawn
  let target = null;             // where we're heading (= shown when idle)
  let page = null;               // { state, data } from the last update()
  let size = null;               // { width, left, right, top, bottom }
  let animating = false;

  // clickDistance(3): moving less than 3 px still counts as a click
  const zoom = d3.zoom().clickDistance(3).on("zoom", onZoomEvent);

  // Other panels (e.g. the samples panel) whose scroll/drag should zoom
  // and pan THIS axis too. See addZoomTarget() at the bottom.
  const zoomTargets = [];


  // ═══════════════════════════════════════════════════════════════
  //  3. update(state, data, { animate }): the page asks for a new view
  //       data = { manifest, recurrence, nProfiled, yMax }
  // ═══════════════════════════════════════════════════════════════
  function update(state, data, { animate = false } = {}) {
    page = { state, data };
    measure();

    // The frame we want to end up at
    const next = {
      domain: genomeWindow(state, data.manifest),
      yMax: data.yMax,
      rec: data.recurrence,
      n: data.nProfiled,
      prev: null,
      blend: 1,
    };

    // Only animate if the picture actually moves. (A new selection, for
    // example, changes the marker but not the window or the profile.)
    const changed = shown && (
      shown.domain[0] !== next.domain[0] || shown.domain[1] !== next.domain[1] ||
      shown.rec !== next.rec || shown.yMax !== next.yMax
    );
    let canAnimate = animate && shown !== null && !reduceMotion.matches;
    if (!changed && !animating) canAnimate = false;   // nothing moves: just redraw
    // (if we're mid-flight, a new target re-aims the animation smoothly)
    if (!canAnimate) {
      svg.interrupt("view");     // stop any running animation
      animating = false;
      target = shown = next;
      drawFrame(shown);
      afterSettle();
      return;
    }

    transitionTo(next);
  }

  // The visible window, in genome coordinates, for a state
  function genomeWindow(state, manifest) {
    if (state.chrom === null) {
      const last = manifest.chromosomes.at(-1);
      return [0, last.offset + last.length];
    }
    const info = manifest.chromosomes.find((c) => c.chrom === state.chrom);
    return [info.offset + state.domain[0], info.offset + state.domain[1]];
  }

  function measure() {
    const width = container.clientWidth;
    size = {
      width,
      left: MARGIN.left,
      right: width - MARGIN.right,
      top: MARGIN.top,
      bottom: HEIGHT - MARGIN.bottom,
    };
    svg.attr("width", width).attr("height", HEIGHT).attr("viewBox", [0, 0, width, HEIGHT]);
    clipRect.attr("x", size.left).attr("y", 0)
      .attr("width", size.right - size.left).attr("height", HEIGHT);
  }


  // ═══════════════════════════════════════════════════════════════
  //  4. Transitions
  // ═══════════════════════════════════════════════════════════════
  function transitionTo(next) {
    const from = shown;
    const callerChanged = from.rec !== next.rec;
    target = next;
    animating = true;
    hideHover();
    for (const target of [overlay, ...zoomTargets]) target.on(".zoom", null);   // no zooming mid-flight

    // ── 4a. The path between the two windows ─────────────────────
    //   interpolateZoom works on [centre x, centre y, width]. We only
    //   move in x, so y is 0. It also suggests a duration that suits
    //   how far we're travelling.
    const view = (d) => [(d[0] + d[1]) / 2, 0, d[1] - d[0]];
    const path = d3.interpolateZoom(view(from.domain), view(next.domain));
    const sameWindow = from.domain[0] === next.domain[0] && from.domain[1] === next.domain[1];

    const duration = sameWindow
      ? DURATION_CALLER
      : Math.max(DURATION_MIN, Math.min(DURATION_MAX, path.duration * 0.5));

    // ── 4b. The other things that change ─────────────────────────
    const yMax = d3.interpolateNumber(from.yMax, next.yMax);

    // ── 4c. Run it. Naming the transition ("view") means a new one
    //        cancels the old one and starts from wherever we are.
    svg.transition("view")
      .duration(duration)
      .ease(d3.easeCubicInOut)
      .tween("view", () => (t) => {
        const [cx, , w] = path(t);
        shown = {
          domain: [cx - w / 2, cx + w / 2],
          yMax: yMax(t),
          rec: next.rec,
          n: next.n,
          prev: callerChanged ? { rec: from.rec, n: from.n } : null,
          blend: t,
        };
        drawFrame(shown);
      })
      .on("end", () => {
        animating = false;
        shown = next;
        drawFrame(shown);
        afterSettle();
      });
  }

  // Once the picture is still: switch the right interactions on
  function afterSettle() {
    setUpInteraction();
    if (lastPointer) showHoverAt(lastPointer);
  }


  // ═══════════════════════════════════════════════════════════════
  //  5. drawFrame: draw one complete picture
  // ═══════════════════════════════════════════════════════════════
  function drawFrame(frame) {
    const { left, right, top, bottom } = size;
    const chromosomes = page.data.manifest.chromosomes;

    const x = d3.scaleLinear(frame.domain, [left, right]);
    const y = d3.scaleLinear([-frame.yMax, frame.yMax], [bottom, top]);

    // ── How "zoomed into one chromosome" are we? ─────────────────
    //   genomeness = 1 when the window holds several chromosomes,
    //   fading to 0 as it narrows to a single one. Bands and chromosome
    //   names fade out with it; the Mb axis fades in.
    const centre = (frame.domain[0] + frame.domain[1]) / 2;
    const focus = chromAt(chromosomes, centre) ?? chromosomes[0];
    const span = frame.domain[1] - frame.domain[0];
    const genomeness = clamp01(span / focus.length - 1);

    // Chromosomes at least partly on screen
    const visible = chromosomes.filter(
      (c) => c.offset + c.length > frame.domain[0] && c.offset < frame.domain[1]
    );

    drawBands(chromosomes, x, top, bottom, genomeness);
    drawGrid(y, left, right);
    drawProfiles(visible, frame, x, y, left, right);
    zeroLine.attr("x1", left).attr("x2", right).attr("y1", y(0)).attr("y2", y(0));
    drawChromLabels(visible, x, bottom, genomeness);
    drawMbAxis(focus, frame.domain, bottom, 1 - genomeness);
    drawYAxis(y, left, top, bottom);
    drawSelection(frame, x, y);

    // Tell linked panels where everything is on this frame
    callbacks.onFrame?.({ x, left, right });
  }


  // ─────────────────────────────────────────────────────────────
  //  6. Drawing helpers
  // ─────────────────────────────────────────────────────────────

  // 6a. Alternating shaded bands, one per chromosome
  function drawBands(chromosomes, x, top, bottom, opacity) {
    gBands.style("opacity", opacity);
    gBands.selectAll("rect")
      .data(chromosomes.filter((_, i) => i % 2 === 0), (d) => d.chrom)
      .join("rect")
      .attr("x", (d) => x(d.offset))
      .attr("width", (d) => Math.max(0, x(d.offset + d.length) - x(d.offset)))
      .attr("y", top)
      .attr("height", bottom - top);
  }

  // 6b. Light horizontal gridlines at each y tick
  function drawGrid(y, left, right) {
    gGrid.selectAll("line")
      .data(y.ticks(6).filter((t) => t !== 0))
      .join("line")
      .attr("x1", left).attr("x2", right)
      .attr("y1", (t) => y(t)).attr("y2", (t) => y(t));
  }

  // 6c. The gain and loss areas: one path per chromosome per direction,
  //     so a step never joins the end of one chromosome to the next.
  function drawProfiles(visible, frame, x, y, left, right) {
    const shapes = [];

    for (const c of visible) {
      const pxMin = Math.max(left, x(c.offset));
      const pxMax = Math.min(right, x(c.offset + c.length));
      if (pxMax <= pxMin) continue;

      // Fractions of the cohort per pixel column
      const toPx = (pos) => x(c.offset + pos);
      const now = fractions(frame.rec, frame.n, c.chrom, toPx, pxMin, pxMax);

      // While switching caller: blend old → new, column by column
      //   value = before + (after − before) · blend      (blend goes 0 → 1)
      if (frame.prev) {
        const before = fractions(frame.prev.rec, frame.prev.n, c.chrom, toPx, pxMin, pxMax);
        for (let i = 0; i < now.gain.length; i++) {
          now.gain[i] = before.gain[i] + (now.gain[i] - before.gain[i]) * frame.blend;
          now.loss[i] = before.loss[i] + (now.loss[i] - before.loss[i]) * frame.blend;
        }
      }

      shapes.push({
        chrom: c.chrom,
        gain: stepPath(now.x0, now.gain, (v) => y(v), y(0)),
        loss: stepPath(now.x0, now.loss, (v) => y(-v), y(0)),
      });
    }

    gGain.selectAll("path").data(shapes, (d) => d.chrom).join("path").attr("d", (d) => d.gain);
    gLoss.selectAll("path").data(shapes, (d) => d.chrom).join("path").attr("d", (d) => d.loss);
  }

  // Per-pixel counts → per-pixel FRACTIONS (so two callers with different
  // N can be blended fairly)
  function fractions(rec, n, chrom, toPx, pxMin, pxMax) {
    const px = reduceToPixels(rec.chromosomes[chrom], toPx, pxMin, pxMax);
    for (let i = 0; i < px.gain.length; i++) {
      px.gain[i] /= n;
      px.loss[i] /= n;
    }
    return px;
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

  // 6d. Chromosome names under the middle of each visible chromosome,
  //     skipping any that would collide. They slide with the window.
  function drawChromLabels(visible, x, bottom, opacity) {
    let lastRight = -Infinity;
    const labels = [];
    for (const c of visible) {
      // middle of the part that's on screen
      const a = Math.max(size.left, x(c.offset));
      const b = Math.min(size.right, x(c.offset + c.length));
      const cx = (a + b) / 2;
      if (cx - lastRight >= LABEL_GAP_PX) {
        labels.push({ chrom: c.chrom, cx });
        lastRight = cx;
      }
    }
    gChromLabels
      .attr("transform", `translate(0,${bottom})`)
      .style("opacity", opacity)
      .style("display", opacity < 0.01 ? "none" : null)
      .selectAll("text")
      .data(labels, (d) => d.chrom)
      .join("text")
      .attr("class", "chrom-label")
      .attr("x", (d) => d.cx)
      .attr("y", 18)
      .text((d) => shortName(d.chrom));
  }

  // 6e. Mb ticks for the chromosome in focus (fades in as you zoom to it)
  function drawMbAxis(focus, domain, bottom, opacity) {
    gMbAxis.style("opacity", opacity).style("display", opacity < 0.01 ? "none" : null);
    mbTitle.style("opacity", opacity).style("display", opacity < 0.01 ? "none" : null);
    if (opacity < 0.01) return;

    // Positions along THIS chromosome, not the genome
    const xc = d3.scaleLinear(
      [domain[0] - focus.offset, domain[1] - focus.offset],
      [size.left, size.right]
    );

    // Just enough decimals for the tick spacing:
    //   ticks 20 Mb apart → "140"    0.5 Mb apart → "140.5"    10 kb → "140.12"
    const nTicks = Math.max(3, Math.floor((size.right - size.left) / 90));
    const ticks = xc.ticks(nTicks).filter((t) => t >= 0 && t <= focus.length);
    const step = ticks.length > 1 ? (ticks[1] - ticks[0]) / 1e6 : 1;
    const decimals = Math.max(0, Math.ceil(-Math.log10(step)));

    gMbAxis
      .attr("transform", `translate(0,${bottom})`)
      .call(
        d3.axisBottom(xc)
          .tickValues(ticks)
          .tickFormat((bp) => d3.format(`,.${decimals}f`)(bp / 1e6))
          .tickSizeOuter(0)
      );
    mbTitle
      .attr("x", size.right)
      .attr("y", bottom + 34)
      .text(`${focus.chrom} position (Mb)`);
  }

  // 6f. Y-axis: percentages, both directions shown as POSITIVE numbers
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


  // 6g. The selection: outline the selected step, mark the exact position
  //     The step is the recurrence row containing the position; every
  //     sample in the list below covers that whole step.
  function drawSelection(frame, x, y) {
    const state = page.state;
    const sel = state.chrom !== null ? state.selection : null;
    const info = sel && page.data.manifest.chromosomes.find((c) => c.chrom === state.chrom);
    const cols = info && frame.rec.chromosomes[info.chrom];
    const row = cols ? findRow(cols, sel.pos) : -1;

    const marks = [];
    if (sel) {
      const n = row >= 0 ? cols[sel.direction][row] : 0;
      const sign = sel.direction === "gain" ? 1 : -1;
      marks.push({
        direction: sel.direction,
        px: x(info.offset + sel.pos),
        x0: row >= 0 ? x(info.offset + cols.start[row]) : 0,
        x1: row >= 0 ? x(info.offset + cols.end[row]) : 0,
        yTop: y(sign * n / frame.n),
        y0: y(0),
      });
    }

    // One <g> per selection (0 or 1), with a step outline, line and dot
    const g = gSelection.selectAll("g.mark").data(marks).join((enter) => {
      const m = enter.append("g").attr("class", "mark");
      m.append("rect").attr("class", "step");
      m.append("line").attr("class", "pin");
      m.append("circle").attr("r", 4);
      return m;
    });
    g.attr("class", (d) => `mark ${d.direction}`);
    g.select("rect.step")
      .attr("x", (d) => Math.max(size.left, d.x0))
      .attr("width", (d) => Math.max(1, Math.min(size.right, d.x1) - Math.max(size.left, d.x0)))
      .attr("y", (d) => Math.min(d.yTop, d.y0))
      .attr("height", (d) => Math.abs(d.y0 - d.yTop));
    g.select("line.pin")
      .attr("x1", (d) => d.px).attr("x2", (d) => d.px)
      .attr("y1", size.top).attr("y2", size.bottom);
    g.select("circle")
      .attr("cx", (d) => d.px).attr("cy", (d) => d.yTop);
    g.style("display", (d) => (d.px < size.left || d.px > size.right ? "none" : null));
  }


  // ─────────────────────────────────────────────────────────────
  //  7. Hover: pixel → position → the exact interval(s) underneath
  // ─────────────────────────────────────────────────────────────
  let lastPointer = null;

  function onPointerMove(event) {
    lastPointer = d3.pointer(event, svg.node());
    if (!animating) showHoverAt(lastPointer);
  }

  function hideHover() {
    hoverLine.style("display", "none");
    tooltip.hidden = true;
  }

  function onPointerLeave() {
    lastPointer = null;
    hideHover();
  }

  // Which chromosome + which stretch of it does this pixel column cover?
  function locate(px) {
    const x = d3.scaleLinear(shown.domain, [size.left, size.right]);
    const col = Math.floor(px);
    const a = x.invert(col);           // left edge of the pixel, genome bp
    const b = x.invert(col + 1);       // right edge

    const c = chromAt(page.data.manifest.chromosomes, (a + b) / 2);
    if (!c) return null;

    // Back to chromosome coordinates, clipped to the chromosome
    const lo = Math.max(0, Math.floor(a - c.offset));
    const hi = Math.min(c.length, Math.ceil(b - c.offset));
    if (hi <= lo) return null;
    return { chrom: c.chrom, lo, hi, mid: Math.floor((lo + hi) / 2) };
  }

  function showHoverAt([px, py]) {
    if (px < size.left || px > size.right) return hideHover();
    const where = locate(px);
    if (!where) return hideHover();

    const cols = shown.rec.chromosomes[where.chrom];
    const n = shown.n;

    // The same rows the plot drew for this pixel: highest gain, highest loss
    const gain = peakInRange(cols, "gain", where.lo, where.hi);
    const loss = peakInRange(cols, "loss", where.lo, where.hi);
    const pixelBp = where.hi - where.lo;

    // ── Tooltip text ─────────────────────────────────────────────
    const line = (dir, peak) => {
      if (peak.n === 0) return `<div class="row muted">No ${PLURAL[dir]} reported here</div>`;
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
           ${page.state.chrom === null ? "Click to open the chromosome." : "Scroll to zoom in."}</div>`
        : ""}
      ${page.state.chrom !== null
        ? `<div class="hint">Click above the line for gains, below for losses, to list the samples.</div>`
        : ""}`;
    tooltip.hidden = false;

    // ── Position: beside the cursor, flipped near the right edge ──
    const tipWidth = tooltip.offsetWidth;
    const flip = px + 16 + tipWidth > size.width;
    tooltip.style.left = `${flip ? px - 16 - tipWidth : px + 16}px`;
    tooltip.style.top = `${Math.max(0, py - 20)}px`;

    hoverLine
      .style("display", null)
      .attr("x1", px).attr("x2", px)
      .attr("y1", size.top).attr("y2", size.bottom);
  }


  // ─────────────────────────────────────────────────────────────
  //  8. Click
  //       genome view      open the chromosome under the cursor
  //       chromosome view  select a position + direction
  // ─────────────────────────────────────────────────────────────
  function onClick(event) {
    if (animating) return;
    const [px, py] = d3.pointer(event, svg.node());
    const where = locate(px);
    if (!where) return;

    if (page.state.chrom === null) {
      callbacks.onChooseChrom(where.chrom);
      return;
    }

    // ── Which question? Above the zero line → gains, below → losses ─
    const y = d3.scaleLinear([-shown.yMax, shown.yMax], [size.bottom, size.top]);
    const direction = py < y(0) ? "gain" : "loss";

    // ── Snap to what's DRAWN in this pixel ───────────────────────
    //   One pixel can span ~200 kb. The plot shows the highest step in
    //   it, so a click selects inside that step: what you see is what
    //   you get, even for a narrow peak.
    const cols = shown.rec.chromosomes[where.chrom];
    const peak = peakInRange(cols, direction, where.lo, where.hi);
    if (peak.n === 0) {
      callbacks.onSelect(null);                  // clicked on nothing: clear
      return;
    }
    const exact = Math.floor(d3.scaleLinear(shown.domain, [size.left, size.right]).invert(px))
      - page.data.manifest.chromosomes.find((c) => c.chrom === where.chrom).offset;
    const pos = Math.max(peak.start, Math.min(peak.end - 1, exact));
    callbacks.onSelect({ pos, direction });
  }


  // ─────────────────────────────────────────────────────────────
  //  9. Interaction layer + zoom/pan (chromosome view only)
  // ─────────────────────────────────────────────────────────────
  let applyingState = false;     // true while WE move the zoom (not the user)
  let baseX = null;              // x-scale for the whole focus chromosome
  let focusInfo = null;

  function setUpInteraction() {
    const { left, right, top, bottom } = size;
    const inGenome = page.state.chrom === null;

    overlay
      .attr("x", left).attr("y", top)
      .attr("width", right - left).attr("height", bottom - top)
      .classed("clickable", inGenome)
      .classed("pannable", !inGenome)
      .on("pointermove", onPointerMove)
      .on("pointerleave", onPointerLeave)
      .on("click", onClick);

    const targets = [overlay, ...zoomTargets];
    if (inGenome) {
      for (const target of targets) target.on(".zoom", null);   // switch zoom off
      return;
    }

    // Zoom level 1 = the whole chromosome, in genome coordinates
    focusInfo = page.data.manifest.chromosomes.find((c) => c.chrom === page.state.chrom);
    baseX = d3.scaleLinear([focusInfo.offset, focusInfo.offset + focusInfo.length], [left, right]);

    zoom
      .scaleExtent([1, focusInfo.length / MIN_WINDOW_BP])   // whole chromosome → 20 kb
      // x-range of every target is the same; y doesn't matter (we only use x)
      .extent([[left, 0], [right, HEIGHT]])
      .translateExtent([[left, -Infinity], [right, Infinity]])   // can't pan off the ends
      .filter((event) => !event.button && event.type !== "dblclick");
    for (const target of targets) target.call(zoom);

    // Make d3.zoom's idea of the transform match the window on screen,
    // so the next scroll continues from the right place.
    //   A transform maps x → x·k + tx. For the window [d0, d1):
    //     k  = whole chromosome / window
    //     tx = left − k · baseX(d0)
    const [d0, d1] = shown.domain;
    const k = focusInfo.length / (d1 - d0);
    const transform = d3.zoomIdentity.translate(left - k * baseX(d0), 0).scale(k);

    applyingState = true;
    for (const target of targets) target.call(zoom.transform, transform);
    applyingState = false;
  }

  function onZoomEvent(event) {
    if (applyingState || animating || page.state.chrom === null) return;

    // New window = the base scale, stretched and shifted by the transform,
    // then back to chromosome coordinates for the state
    const [g0, g1] = event.transform.rescaleX(baseX).domain();
    const d0 = Math.max(0, Math.round(g0 - focusInfo.offset));
    const d1 = Math.min(focusInfo.length, Math.round(g1 - focusInfo.offset));
    callbacks.onZoom([d0, d1]);
  }

  // ─────────────────────────────────────────────────────────────
  //  10. Linked panels
  //      addZoomTarget(selection): scrolling / dragging on that element
  //      zooms and pans this plot's axis (and so every linked panel).
  // ─────────────────────────────────────────────────────────────
  function addZoomTarget(selection) {
    zoomTargets.push(selection);
    if (page) setUpInteraction();
  }

  return { update, addZoomTarget };
}

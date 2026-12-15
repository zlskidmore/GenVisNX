// ═════════════════════════════════════════════════════════════════
//  recurrence-plot.js · The gain / loss (or CN-LOH) frequency plot, drawn with D3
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
//    Dragging the window box on the track's overview is NOT animated: it
//    follows your hand. Jumps animate: opening a chromosome, dragging a
//    range on the track (zoom in), Back, Reset zoom, switching caller.
//
//  WHAT'S DRAWN (back to front)
//      1. alternating chromosome bands    (fade out inside one chromosome)
//      2. horizontal gridlines
//      3. gain area above zero, loss area below; or, in the CN-LOH
//         view (kinds.js), the CN-LOH area above zero and nothing below
//
//  THE TWO VIEWS
//    Switching morphs one into the other, like switching caller: the
//    area above zero blends from gains to CN-LOH, losses fold away, and
//    the y-axis's lower half (`below`, 1 → 0) closes so CN-LOH gets the
//    whole height.
//      4. zero line
//      5. axes: chromosome names ⇄ Mb ticks (cross-fade with zoom level)
//      7. hover line + an invisible rectangle that catches the mouse
//
//  CLICKING
//    Genome view: click a chromosome's NAME on the x-axis to open it
//    (the plot itself is for hovering only).
//    Chromosome view: no click action. Zoom on the chromosome track below
//    (chrom-track.js); the samples panel lists the samples with calls in
//    whatever window you're looking at.
//
//  THE Y-AXIS NEVER RESCALES WHEN YOU ZOOM
//    Its limit is the cohort-wide maximum for the current caller. A 5% peak
//    looks like 5% at every zoom level. (It does change, smoothly, when you
//    switch caller, because each caller has its own maximum.)
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { chromAt, peakInRange } from "./data.js";
import { KINDS, TITLE } from "./kinds.js";
import { reduceToPixels } from "./profile.js";
import { mb, pct } from "./format.js";
import { capital, reducedMotion } from "../../shared/dom.js";
import { shortName } from "../../shared/genome-names.js";
import { clamp01 } from "../../shared/stats.js";


// ─────────────────────────────────────────────────────────────────
//  Settings
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 20, right: 16, bottom: 40, left: 52 };
const AXIS_HIT_HEIGHT = 28;     // px under the plot that click through to a chromosome
const HEIGHT = 360;
const LABEL_GAP_PX = 18;          // spacing between chromosome labels

// Animation timing (milliseconds)
const DURATION_MIN = 450;
const DURATION_MAX = 1300;
const DURATION_CALLER = 600;


// Small helpers: mb and pct (format.js), shortName and clamp01 (shared/)


// ═════════════════════════════════════════════════════════════════
//  createRecurrencePlot: build the SVG once, return an update function
// ═════════════════════════════════════════════════════════════════
//
//  container  the <div> to draw into
//  readout    the <aside> beside the plot that shows the hover values
//             (a fixed mini table, so nothing pops up over the data)
//  callbacks  how the plot asks the page to change the state (it never
//             changes it itself):
//               onChooseChrom(chrom)        a chromosome NAME was clicked (genome view)
//               onHover(bp | null)          the pointer is at genome bp (see hover-guide.js)
//               onFrame({ x })              every redraw, so linked panels can
//                                           follow the same x-axis frame by frame
// ─────────────────────────────────────────────────────────────────
export function createRecurrencePlot(container, readout, callbacks) {

  // ── 1. The SVG and its layers (created once, reused every frame) ─
  const svg = d3.select(container).append("svg").attr("class", "recurrence");

  // A clip path stops areas spilling over the margins while moving
  const clipId = "plot-clip";
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");

  const gBands = svg.append("g").attr("class", "bands").attr("clip-path", `url(#${clipId})`);
  const gGrid = svg.append("g").attr("class", "grid");
  const gData = svg.append("g").attr("clip-path", `url(#${clipId})`);
  // above zero: gains (or CN-LOH); below: losses. The class sets the colour.
  const gUp = gData.append("g").attr("class", "gain");
  const gDown = gData.append("g").attr("class", "loss");
  const zeroLine = svg.append("line").attr("class", "zero");
  const gChromLabels = svg.append("g").attr("class", "chrom-labels");
  const gMbAxis = svg.append("g").attr("class", "axis x");
  const mbTitle = svg.append("text").attr("class", "axis-title");
  const gYAxis = svg.append("g").attr("class", "axis y");
  const gDirLabels = svg.append("g").attr("class", "dir-labels");
  const hoverLine = svg.append("line").attr("class", "hover-line").style("display", "none");
  const overlay = svg.append("rect").attr("class", "overlay");
  // An invisible strip over the chromosome names: click a name to open it.
  // It's a strip, not the <text> itself, so the small chromosomes whose
  // names were skipped (to avoid overlaps) can still be clicked.
  const axisHit = svg.append("rect").attr("class", "axis-hit");

  // ── 2. What's on screen right now ────────────────────────────────
  //   A "frame" is everything needed to draw one picture:
  //     { domain: [a, b] in genome bp, yMax, kind, below, rec, n,
  //       prev: {rec, n, kind} | null, blend }
  //   kind    "cn" or "loh" (kinds.js)
  //   below   how much of the y-axis is below zero: 1 = as much as above
  //           (gains & losses), 0 = none (CN-LOH); in between while morphing
  //   `prev` + `blend` are only used while morphing between two callers
  //   (or the two views).
  let shown = null;              // the frame currently drawn
  let target = null;             // where we're heading (= shown when idle)
  let page = null;               // { state, data } from the last update()
  let size = null;               // { width, left, right, top, bottom }
  let animating = false;



  // ═══════════════════════════════════════════════════════════════
  //  3. update(state, data, { animate }): the page asks for a new view
  //       data = { manifest, recurrence, nProfiled, yMax }
  // ═══════════════════════════════════════════════════════════════
  function update(state, data, { animate = false } = {}) {
    page = { state, data };
    measure();
    // Nothing hovered: refresh the resting text (it differs per view)
    if (!readout.classList.contains("active")) showIdleReadout();

    // The frame we want to end up at
    const next = {
      domain: genomeWindow(state, data.manifest),
      yMax: data.yMax,
      kind: state.kind,
      below: KINDS[state.kind].down ? 1 : 0,
      rec: data.recurrence,
      n: data.nProfiled,
      prev: null,
      blend: 1,
    };

    // Only animate if the picture actually moves (not, e.g., when only
    // the sample panel's direction filter changed).
    const changed = shown && (
      shown.domain[0] !== next.domain[0] || shown.domain[1] !== next.domain[1] ||
      shown.rec !== next.rec || shown.yMax !== next.yMax || shown.kind !== next.kind
    );
    let canAnimate = animate && shown !== null && !reducedMotion();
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
    const callerChanged = from.rec !== next.rec || from.kind !== next.kind;   // the data blends
    target = next;
    animating = true;
    hideHover();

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
    const below = d3.interpolateNumber(from.below, next.below);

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
          kind: next.kind,
          below: below(t),
          rec: next.rec,
          n: next.n,
          prev: callerChanged ? { rec: from.rec, n: from.n, kind: from.kind } : null,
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
    const y = d3.scaleLinear([-frame.yMax * frame.below, frame.yMax], [bottom, top]);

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
    drawYAxis(y, left, top, bottom, frame);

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

  // 6c. The areas: one path per chromosome per direction, so a step
  //     never joins the end of one chromosome to the next.
  //     Above zero: gains, or CN-LOH. Below: losses, or nothing.
  function drawProfiles(visible, frame, x, y, left, right) {
    const shapes = [];
    gUp.attr("class", KINDS[frame.kind].up);           // the colour follows what's drawn

    // A kind's two series, from one pixel reduction
    const series = (px, kind) => ({
      up: px[KINDS[kind].up],
      down: KINDS[kind].down ? px[KINDS[kind].down] : new Float64Array(px.gain.length),
    });

    for (const c of visible) {
      const pxMin = Math.max(left, x(c.offset));
      const pxMax = Math.min(right, x(c.offset + c.length));
      if (pxMax <= pxMin) continue;

      // Fractions of the cohort per pixel column
      const toPx = (pos) => x(c.offset + pos);
      const px = fractions(frame.rec, frame.n, c.chrom, toPx, pxMin, pxMax);
      const now = series(px, frame.kind);

      // While switching caller or view: blend old → new, column by column
      //   value = before + (after − before) · blend      (blend goes 0 → 1)
      if (frame.prev) {
        const old = fractions(frame.prev.rec, frame.prev.n, c.chrom, toPx, pxMin, pxMax);
        const before = series(old, frame.prev.kind);
        for (let i = 0; i < now.up.length; i++) {
          now.up[i] = before.up[i] + (now.up[i] - before.up[i]) * frame.blend;
          now.down[i] = before.down[i] + (now.down[i] - before.down[i]) * frame.blend;
        }
      }

      shapes.push({
        chrom: c.chrom,
        up: stepPath(px.x0, now.up, (v) => y(v), y(0)),
        down: stepPath(px.x0, now.down, (v) => y(-v), y(0)),
      });
    }

    gUp.selectAll("path").data(shapes, (d) => d.chrom).join("path").attr("d", (d) => d.up);
    gDown.selectAll("path").data(shapes, (d) => d.chrom).join("path").attr("d", (d) => d.down);
  }

  // Per-pixel counts → per-pixel FRACTIONS (so two callers with different
  // N can be blended fairly)
  function fractions(rec, n, chrom, toPx, pxMin, pxMax) {
    const px = reduceToPixels(rec.chromosomes[chrom], toPx, pxMin, pxMax);
    for (let i = 0; i < px.gain.length; i++) {
      // n = 0 happens when a cohort has no samples this caller profiled.
      // There are no counts then either, so draw 0 (0 / 0 would be NaN).
      px.gain[i] = n ? px.gain[i] / n : 0;
      px.loss[i] = n ? px.loss[i] / n : 0;
      px.loh[i] = n ? px.loh[i] / n : 0;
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
  function drawYAxis(y, left, top, bottom, frame) {
    gYAxis
      .attr("transform", `translate(${left},0)`)
      .call(
        d3.axisLeft(y)
          .ticks(6)
          .tickFormat((t) => pct(Math.abs(t)))
          .tickSizeOuter(0)
      );

    // "Gain" above zero, "Loss" below (or "CN-LOH" above, alone), so
    // the direction is never a guess
    const { up, down } = KINDS[frame.kind];
    const labels = [{ text: `${TITLE[up]} ↑`, y: top + 12, cls: `${up}-label` }];
    if (down && frame.below > 0.5) labels.push({ text: `${TITLE[down]} ↓`, y: bottom - 6, cls: `${down}-label` });
    gDirLabels.selectAll("text")
      .data(labels)
      .join("text")
      .attr("class", (d) => d.cls)
      .attr("x", left + 8)
      .attr("y", (d) => d.y)
      .text((d) => d.text);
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
    showIdleReadout();
  }

  function onPointerLeave() {
    lastPointer = null;
    hideHover();
    callbacks.onHover?.(null);                     // the other panels drop their line too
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

  function showHoverAt([px]) {
    if (px < size.left || px > size.right) return hideHover();
    const where = locate(px);
    if (!where) return hideHover();

    const cols = shown.rec.chromosomes[where.chrom];
    const n = shown.n;

    // The same rows the plot drew for this pixel: the highest of each
    // direction on screen (gain and loss, or CN-LOH)
    const { up, down } = KINDS[shown.kind];
    const shownDirs = down ? [up, down] : [up];
    const pixelBp = where.hi - where.lo;

    // ── The readout: a small fixed table beside the plot ─────────
    //
    //      chr7:140.25 Mb
    //              %     samples    where
    //      ■ Gain  17%   84/494     69.00–70.80 Mb
    //      ■ Loss  18%   89/494     140.19–140.62 Mb
    //
    //   Same numbers the tooltip used to show; it just doesn't move
    //   or cover the data.
    const row = (dir, peak) => peak.n === 0
      ? `<tr class="muted"><th scope="row"><span class="swatch ${dir}"></span>${TITLE[dir]}</th>
           <td class="num">–</td><td class="num">0/${n}</td><td></td></tr>`
      : `<tr><th scope="row"><span class="swatch ${dir}"></span>${TITLE[dir]}</th>
           <td class="num"><b>${pct(peak.n / n)}</b></td>
           <td class="num">${peak.n}/${n}</td>
           <td class="where">${mb(peak.start)}–${mb(peak.end)}</td></tr>`;

    readout.innerHTML = `
      <div class="readout-title">${where.chrom}:${mb(where.mid)} Mb</div>
      <table>
        <thead><tr><th></th><th class="num">%</th><th class="num">samples</th><th>where (Mb)</th></tr></thead>
        <tbody>${shownDirs.map((dir) => row(dir, peakInRange(cols, dir, where.lo, where.hi))).join("")}</tbody>
      </table>
      <p class="readout-note">
        ${pixelBp > 50_000 ? `One pixel here spans ${mb(pixelBp)} Mb; its highest values are shown. ` : ""}
        ${page.state.chrom === null
          ? `Click "${shortName(where.chrom)}" on the x-axis to open this chromosome.`
          : "Drag across the chromosome below to zoom in."}
      </p>`;
    readout.classList.add("active");

    hoverLine
      .style("display", null)
      .attr("x1", px).attr("x2", px)
      .attr("y1", size.top).attr("y2", size.bottom);

    // tell the other panels where we are (genome bp)
    const x = d3.scaleLinear(shown.domain, [size.left, size.right]);
    callbacks.onHover?.(x.invert(px));
  }

  // When the pointer isn't over the plot: say what the readout is for
  function showIdleReadout() {
    readout.classList.remove("active");
    const what = page?.state.kind === "loh" ? "CN-LOH" : "gain and loss";
    readout.innerHTML = `
      <div class="readout-title muted">${page?.state.chrom ? "Hover the plot or the track" : "Hover the plot"}</div>
      <p class="readout-note">${page?.state.chrom
        ? `${capital(what)} values under the line, or the gene or band under the pointer, show here.`
        : `Exact ${what} values under the line show here.`}</p>`;
  }

  // ── Another panel is hovered: draw the same dashed line here ────
  //    (just the line: the readout stays for THIS plot's own hover)
  function showGuide(bp) {
    if (lastPointer) return;                       // we're the one being hovered
    if (bp === null || animating || !shown) return hoverLine.style("display", "none");
    const x = d3.scaleLinear(shown.domain, [size.left, size.right]);
    const px = x(bp);
    if (px < size.left || px > size.right) return hoverLine.style("display", "none");
    hoverLine
      .style("display", null)
      .attr("x1", px).attr("x2", px)
      .attr("y1", size.top).attr("y2", size.bottom);
  }
  showIdleReadout();


  // ─────────────────────────────────────────────────────────────
  //  8. Click (genome view only): open the chromosome under the cursor
  //     Only the chromosome NAMES on the x-axis are clickable (8b); the
  //     plot itself is for hovering.
  // ─────────────────────────────────────────────────────────────
  function onClick(event) {
    if (animating || page.state.chrom !== null) return;
    const [px] = d3.pointer(event, svg.node());
    const where = locate(px);
    if (where) callbacks.onChooseChrom(where.chrom);
  }


  // ── 8b. The chromosome names on the x-axis are buttons too ──────
  //    Hovering the strip lights up the name under the pointer; a click
  //    opens that chromosome.
  function onAxisMove(event) {
    if (animating || page.state.chrom !== null) return;
    const [px] = d3.pointer(event, svg.node());
    const hot = locate(px)?.chrom ?? null;
    gChromLabels.selectAll("text").classed("hot", (d) => d.chrom === hot);
  }

  function onAxisLeave() {
    gChromLabels.selectAll("text").classed("hot", false);
  }


  // ─────────────────────────────────────────────────────────────
  //  9. Interaction layer: hover + click (no zoom here; see chrom-track.js)
  // ─────────────────────────────────────────────────────────────
  function setUpInteraction() {
    const { left, right, top, bottom } = size;

    // the strip under the plot, where the chromosome names are (genome view only)
    axisHit
      .attr("x", left).attr("y", bottom)
      .attr("width", right - left).attr("height", AXIS_HIT_HEIGHT)
      .style("display", page.state.chrom === null ? null : "none")
      .on("pointermove", onAxisMove)
      .on("pointerleave", onAxisLeave)
      .on("click", (event) => { onAxisLeave(); onClick(event); });

    overlay
      .attr("x", left).attr("y", top)
      .attr("width", right - left).attr("height", bottom - top)
      .on("pointermove", onPointerMove)
      .on("pointerleave", onPointerLeave);
  }

  return { update, showGuide, showIdleReadout };
}

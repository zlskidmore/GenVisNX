// ═════════════════════════════════════════════════════════════════
//  landscape-plot.js · The mutation landscape, drawn with D3
// ═════════════════════════════════════════════════════════════════
//
//  The sister of the Copy number page's recurrence-plot.js, and built
//  the same way: ONE long x-axis (chr1, then chr2, …), of which we see
//  a part, the "domain". Opening a chromosome slides the domain there.
//  That file explains the idea at length; this one only goes up.
//
//       4 ┤          █
//         │    ▄     █         ▂
//       2 ┤▂▄▆▇█▅▃▂▃▅█▄▃▂▁▃▄▅▆▇█▅▃     a step per window
//         ┼╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌     the genome's average
//       0 ┴───────┬──────┬──────┬──
//             1       2      3
//
//  THE TOP OF THE Y-AXIS is the highest peak in the genome, or, once you
//  open a chromosome, in THAT chromosome: otherwise one sharp peak on
//  chr6 would flatten chr8. It stays put as you zoom and pan along it.
//
//  The plot never changes the page's state; it calls back:
//      onChooseChrom(chrom)    a chromosome's name was clicked
//      onHover(where | null)   { bp, chrom, lo, hi }: the pointer's pixel
//      onFrame({ x })          every redraw, for the chromosome track
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { pixelHeights } from "./landscape-data.js";
import { chromAt } from "../../cn-portal/js/data.js";
import { reducedMotion } from "../../shared/dom.js";
import { shortName } from "../../shared/genome-names.js";
import { clamp01 } from "../../shared/stats.js";


// ─────────────────────────────────────────────────────────────────
//  Settings. Left and right margins MUST match cn-portal/js/chrom-track.js
// ─────────────────────────────────────────────────────────────────
const MARGIN = { top: 26, right: 16, bottom: 40, left: 52 };
const HEIGHT = 320;
const AXIS_HIT_HEIGHT = 28;      // px under the plot where a click opens a chromosome
const LABEL_GAP = 18;            // px between chromosome names
const DURATION = { min: 450, max: 1300, sameView: 600 };   // ms



export function createLandscape(container, { onChooseChrom, onHover, onFrame }) {

  // ── 1. The layers, back to front (made once) ─────────────────────
  const svg = d3.select(container).append("svg").attr("class", "recurrence landscape");
  const clip = svg.append("clipPath").attr("id", "landscape-clip").append("rect");
  const layer = (className) => svg.append("g").attr("class", className);
  const gBands = layer("bands").attr("clip-path", "url(#landscape-clip)");
  const gGrid = layer("grid");
  const gPeaks = layer("peaks").attr("clip-path", "url(#landscape-clip)");
  const average = svg.append("line").attr("class", "average");
  const averageLabel = svg.append("text").attr("class", "average-label").text("genome average");
  const zero = svg.append("line").attr("class", "zero");
  const gChroms = layer("chrom-labels");
  const gMb = layer("axis x");
  const mbTitle = svg.append("text").attr("class", "axis-title");
  const gY = layer("axis y");
  const yTitle = svg.append("text").attr("class", "y-title");
  const hoverLine = svg.append("line").attr("class", "hover-line").style("display", "none");
  const overlay = svg.append("rect").attr("class", "overlay");
  const axisHit = svg.append("rect").attr("class", "axis-hit");

  let size = null;               // { left, right, top, bottom }
  let chromosomes = [];
  let shown = null;              // what's drawn: { domain, yMax, average, result, morph }
  let target = null;             // what it's on its way to (the same, once there)
  let drawn = new Map();         // chrom → the heights on screen, one per pixel
  let wholeGenome = true;
  let animating = false;


  // ═══════════════════════════════════════════════════════════════
  //  2. update: the page asks for a new picture
  //       result   landscape-data.js: countWindows()
  //       view     null = the genome, or { chrom, domain: [bp, bp] }
  // ═══════════════════════════════════════════════════════════════
  function update({ result, chromosomes: list, view }, { animate = false } = {}) {
    chromosomes = list;
    wholeGenome = view === null;
    measure();
    const next = {
      domain: genomeDomain(view), result,
      yMax: ((view ? result.maxIn.get(view.chrom) : result.max) || 1) * 1.05,
      average: result.average, morph: null,
    };
    const same = (a) => a.result === result && String(a.domain) === String(next.domain);
    if (animate && animating && same(target)) return;        // already on its way there
    const moved = shown && !same(shown);
    if (animate && shown && (moved || animating) && !reducedMotion()) return transitionTo(next);

    svg.interrupt("view");
    animating = false;
    shown = target = next;
    drawFrame();
  }

  function genomeDomain(view) {
    if (!view) {
      const last = chromosomes.at(-1);
      return [0, last.offset + last.length];
    }
    const { offset } = chromosomes.find((c) => c.chrom === view.chrom);
    return view.domain.map((bp) => offset + bp);
  }

  function measure() {
    const width = container.clientWidth;
    size = { left: MARGIN.left, right: width - MARGIN.right, top: MARGIN.top, bottom: HEIGHT - MARGIN.bottom };
    const { left, right, top, bottom } = size;
    svg.attr("width", width).attr("height", HEIGHT).attr("viewBox", [0, 0, width, HEIGHT]);
    for (const rect of [clip, overlay]) {
      rect.attr("x", left).attr("y", top).attr("width", right - left).attr("height", bottom - top);
    }
    axisHit.attr("x", left).attr("y", bottom).attr("width", right - left).attr("height", AXIS_HIT_HEIGHT)
      .style("display", wholeGenome ? null : "none");
  }


  // ═══════════════════════════════════════════════════════════════
  //  3. Moving: t goes 0 → 1 and we redraw at each step
  //
  //  Going somewhere else:  d3.interpolateZoom: out a little, across,
  //                         then in, like a map
  //  Staying (new windows,  MORPH: each pixel's height slides from what's
  //  types or samples):     on screen NOW to its new value. Because it's
  //                         from "now", dragging the slider on mid-morph
  //                         carries on smoothly instead of jumping.
  // ═══════════════════════════════════════════════════════════════
  function transitionTo(next) {
    const from = shown;
    target = next;
    const centreAndWidth = ([a, b]) => [(a + b) / 2, 0, b - a];
    const path = d3.interpolateZoom(centreAndWidth(from.domain), centreAndWidth(next.domain));
    const sameView = String(from.domain) === String(next.domain);
    const before = drawn;                                // frames make new Maps, so this one stays as it is
    const after = new Map();                             // the new heights, worked out on the first frame
    const yMax = d3.interpolateNumber(from.yMax, next.yMax);
    const mean = d3.interpolateNumber(from.average, next.average);
    animating = true;
    hoverLine.style("display", "none");

    svg.transition("view")
      .duration(sameView ? DURATION.sameView
        : Math.max(DURATION.min, Math.min(DURATION.max, path.duration * 0.5)))
      .ease(sameView ? d3.easeCubicOut : d3.easeCubicInOut)     // Out: answers your hand at once
      .tween("view", () => (t) => {
        const [centre, , width] = path(t);
        shown = {
          ...next,
          domain: sameView ? next.domain : [centre - width / 2, centre + width / 2],
          yMax: yMax(t), average: mean(t),
          morph: sameView ? { before, after, t } : null,
        };
        drawFrame();
      })
      .on("end", () => {
        animating = false;
        shown = next;
        drawFrame();
      });
  }


  // ═══════════════════════════════════════════════════════════════
  //  4. One complete picture
  // ═══════════════════════════════════════════════════════════════
  function drawFrame() {
    const { left, right, top, bottom } = size;
    const { domain } = shown;
    const x = d3.scaleLinear(domain, [left, right]);
    const y = d3.scaleLinear([0, shown.yMax], [bottom, top]);

    // 1 = several chromosomes on screen … 0 = inside one
    const focus = chromAt(chromosomes, (domain[0] + domain[1]) / 2) ?? chromosomes[0];
    const genomeness = clamp01((domain[1] - domain[0]) / focus.length - 1);
    const visible = chromosomes.filter((c) => c.offset + c.length > domain[0] && c.offset < domain[1]);

    // ── a. behind the data ───────────────────────────────────────
    gBands.style("opacity", genomeness).selectAll("rect")
      .data(chromosomes.filter((_, i) => i % 2 === 0), (c) => c.chrom)
      .join("rect")
      .attr("x", (c) => x(c.offset)).attr("width", (c) => x(c.offset + c.length) - x(c.offset))
      .attr("y", top).attr("height", bottom - top);
    gGrid.selectAll("line").data(y.ticks(5).filter((t) => t > 0)).join("line")
      .attr("x1", left).attr("x2", right).attr("y1", y).attr("y2", y);

    // ── b. the peaks: one shape per chromosome ───────────────────
    drawn = new Map();
    gPeaks.selectAll("path").data(visible, (c) => c.chrom).join("path")
      .attr("d", (c) => peaksPath(c, x, y));

    // ── c. reference lines ───────────────────────────────────────
    const my = y(shown.average);
    average.attr("x1", left).attr("x2", right).attr("y1", my).attr("y2", my);
    averageLabel.attr("x", right).attr("y", my - 4);
    zero.attr("x1", left).attr("x2", right).attr("y1", bottom).attr("y2", bottom);

    // ── d. axes ──────────────────────────────────────────────────
    drawChromNames(visible, x, genomeness);
    drawMbAxis(focus, 1 - genomeness);
    gY.attr("transform", `translate(${left},0)`).call(d3.axisLeft(y).ticks(5).tickSizeOuter(0));
    yTitle.attr("x", 4).attr("y", 12).text("Mutations per Mb per sample");

    onFrame({ x, left, right });
  }

  function peaksPath(c, x, y) {
    const toPx = (bp) => x(c.offset + bp);
    const pxMin = Math.max(size.left, toPx(0));
    const pxMax = Math.min(size.right, toPx(c.length));
    if (pxMax <= pxMin) return "";
    const lo = x.invert(pxMin) - c.offset;
    const hi = x.invert(pxMax) - c.offset;

    const heights = heightsNow(c.chrom, () => pixelHeights(shown.result, c.chrom, toPx, pxMin, pxMax, lo, hi));
    drawn.set(c.chrom, heights);

    const points = Array.from(heights, (h, i) => [pxMin + i, h]);
    points.push([pxMax, heights.at(-1)]);              // the last step's right edge
    return d3.area().curve(d3.curveStepAfter)
      .x((p) => p[0]).y0(size.bottom).y1((p) => y(p[1]))(points);
  }

  // One chromosome's heights in this frame: its real ones, or, mid-morph,
  // somewhere between the old and the new. work() computes the real ones;
  // a morph does that once, since the view holds still.
  function heightsNow(chrom, work) {
    if (!shown.morph) return work();
    const { before, after, t } = shown.morph;
    if (!after.has(chrom)) after.set(chrom, work());
    const [a, b] = [before.get(chrom), after.get(chrom)];
    if (a?.length !== b.length) return b;                // the page changed width: no old to match
    return b.map((height, i) => a[i] + (height - a[i]) * t);
  }

  // Chromosome names, skipping any that would collide
  function drawChromNames(visible, x, opacity) {
    let last = -Infinity;
    const labels = [];
    for (const c of visible) {
      const cx = (Math.max(size.left, x(c.offset)) + Math.min(size.right, x(c.offset + c.length))) / 2;
      if (cx - last < LABEL_GAP) continue;
      labels.push({ chrom: c.chrom, cx });
      last = cx;
    }
    gChroms.attr("transform", `translate(0,${size.bottom})`)
      .style("opacity", opacity).style("display", opacity < 0.01 ? "none" : null)
      .selectAll("text").data(labels, (d) => d.chrom).join("text")
      .attr("class", "chrom-label").attr("x", (d) => d.cx).attr("y", 18).text((d) => shortName(d.chrom));
  }

  // Mb along the chromosome in the middle (fades in as you zoom to it)
  function drawMbAxis(focus, opacity) {
    for (const part of [gMb, mbTitle]) {
      part.style("opacity", opacity).style("display", opacity < 0.01 ? "none" : null);
    }
    if (opacity < 0.01) return;
    const along = d3.scaleLinear(shown.domain.map((bp) => bp - focus.offset), [size.left, size.right]);
    const ticks = along.ticks(Math.max(3, Math.floor((size.right - size.left) / 90)))
      .filter((t) => t >= 0 && t <= focus.length);
    const step = ticks.length > 1 ? (ticks[1] - ticks[0]) / 1e6 : 1;
    const decimals = Math.max(0, Math.ceil(-Math.log10(step)));       // only as many as the ticks need
    gMb.attr("transform", `translate(0,${size.bottom})`)
      .call(d3.axisBottom(along).tickValues(ticks).tickSizeOuter(0)
        .tickFormat((bp) => d3.format(`,.${decimals}f`)(bp / 1e6)));
    mbTitle.attr("x", size.right).attr("y", size.bottom + 34).text(`${focus.chrom} position (Mb)`);
  }


  // ═══════════════════════════════════════════════════════════════
  //  5. The pointer
  // ═══════════════════════════════════════════════════════════════

  // Which stretch of which chromosome does this pixel column cover?
  function locate(px) {
    const x = d3.scaleLinear(shown.domain, [size.left, size.right]);
    const [a, b] = [x.invert(Math.floor(px)), x.invert(Math.floor(px) + 1)];
    const c = chromAt(chromosomes, (a + b) / 2);
    if (!c) return null;
    return { bp: x.invert(px), chrom: c.chrom, lo: Math.max(0, a - c.offset), hi: Math.min(c.length, b - c.offset) };
  }
  const chromUnder = (event) => (animating ? null : locate(d3.pointer(event, svg.node())[0])?.chrom ?? null);

  overlay
    .on("pointermove", (event) => {
      const where = animating || !shown ? null : locate(d3.pointer(event, svg.node())[0]);
      if (where) onHover(where);
    })
    .on("pointerleave", () => onHover(null));

  axisHit
    .on("pointermove", (event) => {
      const hot = chromUnder(event);
      gChroms.selectAll("text").classed("hot", (d) => d.chrom === hot);
    })
    .on("pointerleave", () => gChroms.selectAll("text").classed("hot", false))
    .on("click", (event) => {
      const chrom = chromUnder(event);
      if (chrom) onChooseChrom(chrom);
    });

  // The dashed line, at a genome position (null hides it)
  function showGuide(bp) {
    const px = bp === null || animating || !shown ? NaN : d3.scaleLinear(shown.domain, [size.left, size.right])(bp);
    const inside = px >= size?.left && px <= size?.right;
    hoverLine.style("display", inside ? null : "none");
    if (inside) hoverLine.attr("x1", px).attr("x2", px).attr("y1", size.top).attr("y2", size.bottom);
  }

  return { update, showGuide };
}

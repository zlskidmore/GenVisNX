// ═════════════════════════════════════════════════════════════════
//  ccf-scatter.js · Every mutation's CCF: one sample against another
// ═════════════════════════════════════════════════════════════════
//
//        1.0 ┤        · ·:·:            · = a mutation, its clone's colour
//   CCF in   │       ·:·:·  TET2        ● = one with a gene (labelled)
//   sample y │                          ○ = an outlier (PhyClone's −1)
//        0.5 ┤   ·:     ╱
//            │  ·:·   ╱  SF3B1          ╱ = the same in both samples
//        0.0 ┼─·:───╱──────────:·──
//            0     0.5        1.0   CCF in sample x
//
//  A TRUE SCATTER: both axes are continuous (d3.scaleLinear), and each
//  dot sits at its own CCF, to 0.01% (ccf-data.js, format 2). The plot
//  is SQUARE, so the dashed diagonal is at 45° and a distance across
//  means the same as a distance up.
//
//  ZOOM: drag a box across the plot to zoom into it; double-click, or
//  press "Reset zoom", to see all of it again. Zooming only changes the
//  two scales' domains, then everything is laid out again (layout()).
//  With one sample (a strip per clone) the drag zooms CCF only.
//
//  THE ZOOM GLIDES: over ZOOM_MS the domains slide from where they were
//  to where they're going, and each animation frame lays the plot out
//  for the in-between domains. Only the last frame builds the hover
//  index, so the frames stay quick even at 20,000 dots.
//
//  THE DOTS MORPH when you pick another sample (Across or Up): each dot
//  slides from its CCFs in the old pair to its CCFs in the new one, so
//  you can watch a clone move as a group, split, or collapse to zero.
//  Same machinery: each frame lays the plot out with in-between CCFs.
//
//  TWO LAYERS, so 50,000 dots stay smooth:
//    a <canvas>  all the small dots, painted as one picture (fast to
//                repaint when a clone is picked out)
//    an <svg>    on top: axes, the diagonal, gene dots and their labels,
//                the ring round the hovered dot, and the zoom box
//
//  HOVER: d3.Delaunay finds the dot nearest the pointer in microseconds
//  (a "which dot is closest" index, built once per layout).
//
//  USE IT
//      const scatter = createCcfScatter(element, { onHover(k | null) {} });
//      scatter.update({ data, x, y, order, dots })   data: parseCcf(…); order: clone → colour index
//      scatter.focus(clone | null)                   fade the other clones (null: back to the lock)
//      scatter.lock(clone | null)                    keep one clone picked out; hover then
//                                                    finds only its dots
//
//  LOCKED: a clone clicked in the tree or fish stays picked out, through
//  zooms and new samples, until the page unlocks it (or a new subject).
//  Hovering only finds ITS dots, so the faint others can't get in the way.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { hasCcf, jitter } from "./ccf-data.js";
import { N_COLOURS } from "./subject-view.js";
import { reducedMotion } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  Settings
// ─────────────────────────────────────────────────────────────────
const SIZE = {
  maxWidth: 680,                         // px: the widest the plot gets
  minWidth: 280,
  stripHeight: 360,                      // px: the one-sample strip plot's height
  margin: { top: 14, right: 18, bottom: 44, left: 58 },
};
const NEAR = 10;                         // px: a hover this close to a dot picks it
const DOT = 3;                           // px: the side of a small dot
const MIN_DRAG = 6;                      // px: a smaller drag is a click, not a zoom
const MIN_SPAN = 0.002;                  // the narrowest zoom: 0.2% of CCF
const ZOOM_MS = 450;                     // how long a zoom glides for
const MORPH_MS = 900;                    // how long dots take to move to a new pair of samples
const FADE_MS = 220;                     // how long clones take to fade when one is picked out
                                         //   (the tree and fish use the same, in CSS: --fade)
const APPEAR_MS = 300;                   // a new subject's plot fades in over this


export function createCcfScatter(container, { onHover = () => {} } = {}) {
  const root = d3.select(container).classed("ccf-scatter", true);
  const canvas = root.append("canvas").node();
  const svg = root.append("svg");
  const resetButton = root.append("button")
    .attr("type", "button").attr("class", "small-button zoom-reset")
    .text("Reset zoom").property("hidden", true)
    .on("click", () => zoomTo(null));

  let input = null;                      // what update() was given: { data, x, y, order, dots }
  let zoom = null;                       // null = all of it; else { x: [lo, hi], y: [lo, hi] | null }
  let state = null;                      // what's laid out: scales, positions, the hover index…
  let focused = null;
  let locked = null;                     // a clone kept picked out (clicked in the tree / fish)
  let glide = null;                      // the running animation (a d3.timer), if any
  let fade = null;                       // a clone fade: { from: Map clone → strength, start, timer }

  // ───────────────────────────────────────────────────────────────
  //  Colours: read from the page's CSS, so light / dark both work
  // ───────────────────────────────────────────────────────────────
  function cloneColours() {
    const probe = document.createElement("span");
    container.append(probe);
    const colours = [];
    for (let i = 0; i < N_COLOURS; i++) {
      probe.className = `clone-${i}`;
      colours.push(getComputedStyle(probe).getPropertyValue("--clone").trim() || "#888");
    }
    probe.className = "muted";
    const outlier = getComputedStyle(probe).color;
    probe.remove();
    return { colours, outlier };
  }

  // ───────────────────────────────────────────────────────────────
  //  A new subject or pair: start zoomed out, no clone picked out
  // ───────────────────────────────────────────────────────────────
  //
  //  Three cases:
  //    the same subject and samples   nothing to do (the zoom stays),
  //                                   unless the page changed width
  //    the same subject, new samples  the dots MORPH to their new places
  //    anything else                  drawn afresh
  // ───────────────────────────────────────────────────────────────
  function update(next) {
    const prev = input;
    if (prev && next && prev.data === next.data && prev.x === next.x && prev.y === next.y) {
      if (!glide && state && plotWidth() !== state.width) layout();     // resized: same view, new size
      return;
    }

    const morph = canMorph(prev, next) && state !== null;
    const fromView = morph ? currentView() : null;
    if (prev?.data !== next?.data) locked = null;        // a new subject: its clones are new too
    input = next;
    zoom = null;
    focused = locked;
    svg.classed("has-focus", focused !== null);
    stopFade();
    if (!morph) {
      animate(0, null, () => layout());   // stops any glide still running, then draws
      if (next) appear();                 // a new subject (or one sample): fade the plot in
      return;
    }

    // ── the morph: CCFs and domains slide together, old → new ─────
    //    (if you were zoomed in, the view also widens back to all of it)
    const from = { cx: prev.data.ccf(prev.x), cy: prev.data.ccf(prev.y) };
    const to = { cx: next.data.ccf(next.x), cy: next.data.ccf(next.y) };
    const ix = d3.interpolate(fromView.x, [0, 1]);
    const iy = d3.interpolate(fromView.y, [0, 1]);
    animate(MORPH_MS,
      (t) => layout({ x: ix(t), y: iy(t) }, { frame: true, values: blendCcfs(from, to, next.dots, t) }),
      () => layout());
  }

  // Can the dots slide from one pair to the other? Only for the same
  // subject's dots, and only scatter to scatter (a strip has no y).
  function canMorph(prev, next) {
    return Boolean(prev && next && prev.data === next.data && prev.dots.length === next.dots.length && prev.y && next.y);
  }

  // ───────────────────────────────────────────────────────────────
  //  In-between CCFs for one frame of a morph
  // ───────────────────────────────────────────────────────────────
  //
  //  t = 0 → the old samples' CCFs; t = 1 → the new ones'. Like R's
  //  old + (new − old) * t, dot by dot. A dot with no CCF in the old pair
  //  waits at its new place; one with no CCF in the new pair has none
  //  (NaN), so it isn't drawn: it has nowhere to go.
  //
  //  Only the drawn dots are blended (the rest of the array stays 0).
  // ───────────────────────────────────────────────────────────────
  function blendCcfs(from, to, dots, t) {
    const n = from.cx.length;
    const cx = new Float32Array(n);
    const cy = new Float32Array(n);
    const blend = (a, b) => (!hasCcf(b) ? NaN : !hasCcf(a) ? b : a + (b - a) * t);
    for (const k of dots) {
      cx[k] = blend(from.cx[k], to.cx[k]);
      cy[k] = blend(from.cy[k], to.cy[k]);
    }
    return { cx, cy };
  }

  // Zoom to a box (or null for all of it), keeping the picked-out clone
  function zoomTo(box) {
    const from = currentView();
    zoom = box;
    const to = viewOf(box);
    const ix = d3.interpolate(from.x, to.x);
    const iy = to.y ? d3.interpolate(from.y, to.y) : () => null;
    animate(ZOOM_MS, (t) => layout({ x: ix(t), y: iy(t) }, { frame: true }), () => {
      layout();
      if (focused !== null) svg.selectAll(".gene-dots g").classed("focused", (i) => state.data.clone[state.dots[i]] === focused);
      svg.classed("has-focus", focused !== null);
    });
  }

  // The domains in view now, and the ones a zoom box means (null = all)
  const currentView = () => ({ x: state.sx.domain(), y: state.y ? state.sy.domain() : null });
  const viewOf = (box) => ({ x: box?.x ?? [0, 1], y: input.y ? (box?.y ?? [0, 1]) : null });

  // ───────────────────────────────────────────────────────────────
  //  An animation: a zoom's glide, or a morph to new samples
  // ───────────────────────────────────────────────────────────────
  //
  //  duration  ms; 0 = no animation, just `done`
  //  frame(t)  draws one in-between frame; t runs 0 → 1, already eased
  //  done()    draws the final, full layout (with the hover index)
  //
  //  d3.interpolate([0, 1], [0.05, 0.37]) gives a function of t: at
  //  t = 0 the old domain, at t = 1 the new one, in between a mix.
  //  d3.easeCubicInOut makes it start and end gently. d3.timer calls
  //  us once per screen refresh with the time elapsed.
  //
  //  Starting an animation stops the one before, so a second click
  //  mid-glide never leaves two fighting over the plot.
  //
  //  Someone who has asked their computer for less motion
  //  (prefers-reduced-motion) gets the jump, not the animation; so
  //  does a page in a hidden tab, where the browser pauses animation
  //  frames (it would wait until you came back).
  // ───────────────────────────────────────────────────────────────
  function animate(duration, frame, done) {
    glide?.stop();
    glide = null;
    const still = reducedMotion() || document.hidden;
    if (!duration || still) {
      done();
      return;
    }
    resetButton.property("hidden", !zoom);
    glide = d3.timer((elapsed) => {
      const t = Math.min(1, elapsed / duration);
      if (t < 1) {
        frame(d3.easeCubicInOut(t));
        return;
      }
      glide.stop();
      glide = null;
      done();                                            // the last frame: the full layout
    });
  }

  // The plot's width: the column's, within SIZE's limits
  const plotWidth = () => Math.min(SIZE.maxWidth, Math.max(SIZE.minWidth, container.clientWidth));

  // ───────────────────────────────────────────────────────────────
  //  Lay everything out for the current input and a view
  // ───────────────────────────────────────────────────────────────
  //
  //  view    the domains to show: { x: [lo, hi], y: [lo, hi] | null };
  //          left out = the zoom (or all of it)
  //  frame   true for an in-between frame of an animation: no hover
  //          index and no pointer layer (nobody can hover mid-glide)
  //  values  in-between CCFs { cx, cy } during a morph; left out = the
  //          samples' own (data.ccf(x), data.ccf(y))
  // ───────────────────────────────────────────────────────────────
  function layout(view = null, { frame = false, values = null } = {}) {
    state = null;
    svg.selectAll("*").remove();
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    resetButton.property("hidden", !zoom);
    if (!input) {
      root.style("height", null);
      return;
    }

    const { data, x, y, order, dots } = input;
    const { margin } = SIZE;

    // ── a. the size: square for two samples, so the axes match ─────
    const width = plotWidth();
    const side = width - margin.left - margin.right;                 // the plot area's width…
    const height = y ? side + margin.top + margin.bottom : SIZE.stripHeight;   // …and height
    root.style("height", `${height}px`);

    // ── b. the scales: CCF across; up is the other sample, or a strip per clone ─
    const xDomain = view?.x ?? zoom?.x ?? [0, 1];
    const yDomain = view?.y ?? zoom?.y ?? [0, 1];
    const sx = d3.scaleLinear().domain(xDomain).range([margin.left, width - margin.right]);
    const clones = [...new Set(Array.from(dots, (k) => data.clone[k]))]
      .sort((a, b) => (order[a] ?? 99) - (order[b] ?? 99));
    const sy = y
      ? d3.scaleLinear().domain(yDomain).range([height - margin.bottom, margin.top])
      : d3.scaleBand().domain(clones).range([margin.top, height - margin.bottom]).padding(0.25);

    // ── c. every dot's position (px); only those inside the zoom ───
    //    `shown` holds positions in `dots` that have the CCFs and fit
    const cx = values?.cx ?? data.ccf(x);
    const cy = y ? (values?.cy ?? data.ccf(y)) : null;
    const inside = (value, [lo, hi]) => value >= lo && value <= hi;
    const px = new Float32Array(dots.length);
    const py = new Float32Array(dots.length);
    const shown = [];
    dots.forEach((k, i) => {
      if (!hasCcf(cx[k]) || (cy && !hasCcf(cy[k]))) return;          // no reads in a sample
      if (!inside(cx[k], xDomain) || (cy && !inside(cy[k], yDomain))) return;   // zoomed out of view
      px[i] = sx(cx[k]);
      py[i] = y
        ? sy(cy[k])
        : sy(data.clone[k]) + sy.bandwidth() * (0.5 + 0.9 * jitter(k));
      shown.push(i);
    });

    // ── d. the canvas: sized for sharp dots on high-resolution screens ─
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

    state = {
      data, x, y, order, dots, px, py, shown, sx, sy, width, height, ratio,
      hoverable: [], delaunay: null,                    // set by buildHoverIndex
    };
    if (!frame) buildHoverIndex();
    drawAxes();
    paint();
    drawGenes();
    if (!frame) drawHoverLayer();
  }

  // ───────────────────────────────────────────────────────────────
  //  The canvas: every dot, faint; the focused clone (if any) strong
  // ───────────────────────────────────────────────────────────────
  function paint() {
    const { data, dots, px, py, shown, order, ratio, width, height } = state;
    const context = canvas.getContext("2d");
    const { colours, outlier } = cloneColours();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    // each clone's strength this frame (mid-fade, a mix): worked out
    // once per clone, not once per dot
    const alpha = new Map(cloneIds().map((clone) => [clone, strengthNow(clone)]));
    const half = DOT / 2;
    for (const i of shown) {
      const k = dots[i];
      const clone = data.clone[k];
      context.globalAlpha = alpha.get(clone) ?? 0.5;
      if (clone === "-1") {                                // outliers: hollow
        context.strokeStyle = outlier;
        context.strokeRect(px[i] - half - 0.25, py[i] - half - 0.25, DOT + 0.5, DOT + 0.5);
      } else {
        context.fillStyle = colours[(order[clone] ?? 0) % N_COLOURS];
        context.fillRect(px[i] - half, py[i] - half, DOT, DOT);
      }
    }
    context.globalAlpha = 1;
  }

  // ───────────────────────────────────────────────────────────────
  //  How strongly each clone's dots are painted, and fading between
  // ───────────────────────────────────────────────────────────────
  //
  //  The canvas is one picture, so CSS can't fade its dots the way it
  //  fades the tree and fish. Instead every clone has a STRENGTH (the
  //  canvas's globalAlpha, 0 = invisible, 1 = solid):
  //
  //      nothing picked out   every clone at `base` (fainter for crowds)
  //      clone 2 picked out   clone 2 at 0.8, every other at 0.04
  //
  //  When the pick changes, each clone slides from the strength it has
  //  NOW (perhaps mid-fade) to its new one over FADE_MS: like the
  //  morph, `from + (to − from) × t`, repainted each frame. Starting
  //  from "now" means sweeping fast across the tree never jumps.
  // ───────────────────────────────────────────────────────────────
  function cloneIds() {
    return [...Object.keys(state.order), "-1"];          // every clone, and the outliers
  }

  function strengthTarget(clone) {
    // many dots → fainter, so a crowd reads as darker, not a solid blob
    const n = state.shown.length;
    const base = n > 20_000 ? 0.18 : n > 2_000 ? 0.3 : 0.55;
    if (focused === null) return base;
    return clone === focused ? 0.8 : 0.04;
  }

  function strengthNow(clone) {
    const target = strengthTarget(clone);
    if (!fade) return target;
    const t = d3.easeCubicOut(Math.min(1, (performance.now() - fade.start) / FADE_MS));
    const from = fade.from.get(clone) ?? target;
    return from + (target - from) * t;
  }

  // Called just BEFORE `focused` changes: remember where every clone is
  // now, then repaint each frame until the fade is done
  function startFade() {
    const still = reducedMotion() || document.hidden;
    if (!state || still) {
      stopFade();
      return;
    }
    const from = new Map(cloneIds().map((clone) => [clone, strengthNow(clone)]));
    fade?.timer.stop();
    fade = { from, start: performance.now(), timer: null };
    fade.timer = d3.timer(() => {
      // a zoom or morph is repainting every frame anyway: let it
      if (!glide) paint();
      if (performance.now() - fade.start >= FADE_MS) stopFade();
    });
  }

  function stopFade() {
    fade?.timer.stop();
    const was = fade;
    fade = null;
    if (was && state && !glide) paint();                  // the final strengths, exactly
  }

  // A new subject's plot fades in (rather than appearing at once)
  function appear() {
    if (reducedMotion()) return;
    container.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: APPEAR_MS, easing: "ease-out" });
  }

  // ───────────────────────────────────────────────────────────────
  //  The SVG layers
  // ───────────────────────────────────────────────────────────────

  // Tick labels with enough decimals for the zoom: "40%", "42.5%", "42.25%"
  function percentFormat(scale) {
    const span = scale.domain()[1] - scale.domain()[0];
    return d3.format(span > 0.2 ? ".0%" : span > 0.02 ? ".1%" : ".2%");
  }

  function drawAxes() {
    const { x, y, sx, sy, width, height } = state;
    const { margin } = SIZE;

    svg.append("g").attr("class", "axis")
      .attr("transform", `translate(0, ${height - margin.bottom})`)
      .call(d3.axisBottom(sx).ticks(6).tickFormat(percentFormat(sx)));
    svg.append("text").attr("class", "axis-label")
      .attr("x", (margin.left + width - margin.right) / 2).attr("y", height - 6)
      .attr("text-anchor", "middle").text(`CCF in ${x}`);

    if (y) {
      svg.append("g").attr("class", "axis")
        .attr("transform", `translate(${margin.left}, 0)`)
        .call(d3.axisLeft(sy).ticks(6).tickFormat(percentFormat(sy)));
      svg.append("text").attr("class", "axis-label")
        .attr("transform", `translate(14, ${(margin.top + height - margin.bottom) / 2}) rotate(-90)`)
        .attr("text-anchor", "middle").text(`CCF in ${y}`);

      // the diagonal (the same CCF in both samples), only the part in view:
      // from the larger of the two lower ends to the smaller upper end
      const [x0, x1] = sx.domain();
      const [y0, y1] = sy.domain();
      const from = Math.max(x0, y0);
      const to = Math.min(x1, y1);
      if (from < to) {
        svg.append("line").attr("class", "diagonal")
          .attr("x1", sx(from)).attr("y1", sy(from)).attr("x2", sx(to)).attr("y2", sy(to));
      }
    } else {
      svg.append("g").attr("class", "axis")
        .attr("transform", `translate(${margin.left}, 0)`)
        .call(d3.axisLeft(sy).tickFormat((c) => (c === "-1" ? "outlier" : `clone ${c}`)));
    }
  }

  // Gene mutations: bigger, outlined, and named (on top of the canvas)
  function drawGenes() {
    const { data, dots, px, py, shown, order } = state;
    const genes = shown.filter((i) => data.gene[dots[i]]);
    const g = svg.append("g").attr("class", "gene-dots").selectAll("g")
      .data(genes)
      .join("g")
      .attr("data-clone", (i) => data.clone[dots[i]])
      .attr("transform", (i) => `translate(${px[i]}, ${py[i]})`);
    g.append("circle").attr("r", 4.5)
      .attr("class", (i) => {
        const clone = data.clone[dots[i]];
        return clone === "-1" ? "outlier" : `clone-${(order[clone] ?? 0) % N_COLOURS}`;
      });
    // the name to the right, or to the left near the right edge (so it isn't cut off)
    const nearEdge = (i) => px[i] > state.width - 70;
    g.append("text")
      .attr("x", (i) => (nearEdge(i) ? -7 : 7))
      .attr("text-anchor", (i) => (nearEdge(i) ? "end" : "start"))
      .attr("dy", "0.32em")
      .text((i) => data.gene[dots[i]]);
  }

  // ───────────────────────────────────────────────────────────────
  //  The pointer: hover a dot, or drag a box to zoom
  // ───────────────────────────────────────────────────────────────
  //
  //  One clear rectangle over the plot catches the pointer:
  //    move (button up)     the nearest dot gets a ring (hover)
  //    press, drag, let go  a box is drawn; letting go zooms into it
  //    double-click         back to all of it
  //
  //  setPointerCapture keeps the drag going if the pointer leaves the
  //  plot mid-drag, so letting go outside still finishes it.
  // ───────────────────────────────────────────────────────────────
  function drawHoverLayer() {
    const { width, height } = state;
    const { margin } = SIZE;
    const ring = svg.append("circle").attr("class", "hover-ring").attr("r", 6).style("display", "none");
    const box = svg.append("rect").attr("class", "zoom-box").style("display", "none");
    let start = null;                                      // [x, y] where a drag began

    // keep a point within the plot area (not the axes)
    const clampX = (v) => Math.max(margin.left, Math.min(width - margin.right, v));
    const clampY = (v) => Math.max(margin.top, Math.min(height - margin.bottom, v));

    const hideHover = () => {
      ring.style("display", "none");
      onHover(null);
    };

    svg.append("rect").attr("class", "hover-catcher").attr("width", width).attr("height", height)
      .on("pointerdown", (event) => {
        if (event.button !== 0) return;                    // left button only
        event.currentTarget.setPointerCapture(event.pointerId);
        start = d3.pointer(event);
        hideHover();
      })
      .on("pointermove", (event) => {
        const [mx, my] = d3.pointer(event);

        // ── dragging: draw the box (full height for a strip plot) ──
        if (start) {
          const [x0, x1] = [clampX(start[0]), clampX(mx)].sort((a, b) => a - b);
          const [y0, y1] = state.y
            ? [clampY(start[1]), clampY(my)].sort((a, b) => a - b)
            : [margin.top, height - margin.bottom];
          box.style("display", null).attr("x", x0).attr("y", y0).attr("width", x1 - x0).attr("height", y1 - y0);
          return;
        }

        // ── hovering: the nearest dot, if it's close enough ────────
        if (!state.delaunay) { hideHover(); return; }      // mid-glide, or a locked clone with no dots in view
        const found = state.delaunay.find(mx, my);
        const i = state.hoverable[found];
        if (i === undefined || Math.hypot(state.px[i] - mx, state.py[i] - my) > NEAR) {
          hideHover();
          return;
        }
        ring.style("display", null).attr("cx", state.px[i]).attr("cy", state.py[i]);
        onHover(state.dots[i]);
      })
      .on("pointerup", (event) => {
        if (!start) return;
        const end = d3.pointer(event);
        const from = start;
        start = null;
        box.style("display", "none");
        const wide = Math.abs(end[0] - from[0]) >= MIN_DRAG;
        const tall = Math.abs(end[1] - from[1]) >= MIN_DRAG;
        if (!wide || (state.y && !tall)) return;           // a click, not a drag
        zoomTo(boxToDomains(from, end));
      })
      .on("pointerleave", () => {
        if (!start) hideHover();
      })
      .on("dblclick", () => {
        if (zoom) zoomTo(null);
      });

    // Two corners in px → the CCF ranges they cover (never narrower than MIN_SPAN)
    function boxToDomains(a, b) {
      const range = (scale, p, q, clamp) => {
        const [lo, hi] = [scale.invert(clamp(p)), scale.invert(clamp(q))].sort((u, v) => u - v);
        if (hi - lo >= MIN_SPAN) return [lo, hi];
        const middle = (lo + hi) / 2;
        return [middle - MIN_SPAN / 2, middle + MIN_SPAN / 2];
      };
      return {
        x: range(state.sx, a[0], b[0], clampX),
        y: state.y ? range(state.sy, a[1], b[1], clampY) : null,
      };
    }
  }

  // ───────────────────────────────────────────────────────────────
  //  Pick out one clone (from a hover here, in the tree, or the fish)
  // ───────────────────────────────────────────────────────────────
  //  null means "nothing hovered": back to the locked clone, if any
  function focus(clone) {
    const shown = clone ?? locked;
    if (shown === focused) return;
    startFade();                                         // from the strengths as they are now…
    focused = shown;                                     // …to the new pick's
    if (!state) return;
    if (!fade && !glide) paint();                        // no fade (less motion asked for): at once
    svg.classed("has-focus", shown !== null);
    svg.selectAll(".gene-dots g").classed("focused", (i) => state.data.clone[state.dots[i]] === shown);
  }

  // ───────────────────────────────────────────────────────────────
  //  Lock one clone (a click in the tree or fish), or unlock (null)
  // ───────────────────────────────────────────────────────────────
  function lock(clone) {
    if (clone === locked) return;
    locked = clone;
    focus(null);                                         // shows the lock (or every clone)
    //  hover: only the locked clone's dots (mid-glide, the last frame builds it)
    if (state && !glide) buildHoverIndex();
  }

  // ───────────────────────────────────────────────────────────────
  //  The hover index: every shown dot, or only the locked clone's
  // ───────────────────────────────────────────────────────────────
  //  `hoverable` holds positions in `dots`, like `shown`; the Delaunay
  //  index is built over them, so find() returns a place in hoverable.
  function buildHoverIndex() {
    const { shown, px, py, data, dots } = state;
    const hoverable = locked === null ? shown : shown.filter((i) => data.clone[dots[i]] === locked);
    state.hoverable = hoverable;
    state.delaunay = hoverable.length ? d3.Delaunay.from(hoverable, (i) => px[i], (i) => py[i]) : null;
  }

  return { update, focus, lock };
}

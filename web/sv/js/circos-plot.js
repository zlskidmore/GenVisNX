// ═════════════════════════════════════════════════════════════════
//  circos-plot.js · The genome as a circle, events as curves across it
// ═════════════════════════════════════════════════════════════════
//
//                    1
//               X  ╭───╮  2             each chromosome an arc, with its
//             22 ╭╯ ╲ ╱ ╰╮ 3            cytobands (the ideogram)
//            21 │ ───╳─── │ 4          a translocation: a curve through
//            20 │  ╱   ╲  │ 5          the middle; an event within one
//               ╰╮     ╭╯              chromosome: a shallow loop near
//                 ╰───╯                 the rim
//
//      click a chromosome: its arc UNROLLS into a straight line
//
//        22   14                       ← translocations: DOTTED stems up,
//          ┊    ┊                          named by the partner chromosome
//      ▮▮▯▯▮▮▮▯▯▯▮▮▮▯▮▮▮▯▮▮▯▮▮▮           the ideogram   ┐ drag across these
//      0   20   40   60 Mb               the axis       ┘ to ZOOM in
//      ▮──▮──┊─▮──▮ EML4 →               genes + exons, once zoomed in
//        ╰──╯  ╰───────╯                 ← events within it: solid arcs below,
//                                          deeper the farther they reach
//                                          (drag the empty space to PAN)
//
//      click a translocation's chord: BOTH its chromosomes unroll,
//      one above the other
//
//        ╭──╮  ╭─────╮                     ← events within the top one, above it
//      9 ▮▮▯▯▮▮▮▯▯▯▮▮▮▯▮▮▮▯▮▮▯▮            the top chromosome (and its axis)
//                    │  ╲   chr9:130,840,112   the event you're on, labelled
//                     ╲  ╲                  ← translocations between the two
//      22   ▮▮▯▯▮▮▮▯▯▯▮●▯▮▮▮▯▮            the bottom chromosome
//               ╰──╯                        ← events within it, below it
//
//  • Colour is the kind of event (sv-data.js TYPES); line WIDTH grows
//    with the number of samples that share that exact event.
//  • Hover a curve: it's picked out and the side panel shows it.
//    Click it: it stays in the panel until you close it.
//
//  USE IT
//      const plot = createCircos(container, { onHover, onSelect, onChrom, onView, getGenes });
//      plot.draw({ events, cytobands }, { chrom, view, pair, selectedKey, animate })
//        events      buildSvView(…).events
//        chromosomes ["chr7", …] round the circle, or left out: all 24
//        cytobands   { chr1: {start, end, name, stain}, … } or null
//        chrom       the chromosome to unroll ("chr3"), or null for the circle
//        view        [lo, hi] bp of it to show (zero-based), or null for all of it
//        pair        ["chr9", "chr22"]: unroll these two together instead
//                    (top, bottom); null for none. Not with chrom.
//      onHover(event | null)   the pointer is on a curve (or left it)
//      onSelect(event)         a curve was clicked
//      onChrom(chrom)          a chromosome was clicked
//      onView([lo, hi])        the unrolled view was zoomed or panned
//      getGenes(chrom)         → Promise of that chromosome's gene table (or null)
//
//  THE MOVES, always in this order
//      zoom back out to the whole chromosome  →  roll it (or the pair) up  →
//      unroll the new one (or the new pair)  →  zoom into its view
//    Each step skips itself when there's nothing to do. A newer draw()
//    cancels whatever is still running (see `sequence` in §5).
//
//  MOTION
//    The unroll is driven by one number, t (circos-geometry.js); the zoom
//    by the view [lo, hi]. Each animation frame sets them and recomputes
//    every point. A cohort change fades curves in and out.
//    Reduced motion: every change is instant.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import {
  angleOf, bandPath, buildRing, circleControl, clampView, cubicControls, cubicPath, curvePath,
  lerp, lerpPoint, lineControl, quadAsCubic, unroller,
} from "./circos-geometry.js";
import { GRCH38, shortName } from "./genome.js";
import { formatPosition, isIntra } from "./sv-data.js";
import { createGeneTrack } from "./sv-gene-track.js";
import { reducedMotion } from "../../shared/dom.js";
import { bandFill, bandOpacity, bandRowsOf } from "../../shared/bands.js";


// ─────────────────────────────────────────────────────────────────
//  1. Layout (pixels) and timing (milliseconds)
// ─────────────────────────────────────────────────────────────────
const LAYOUT = {
  maxSize: 760,      // the plot is square, at most this wide
  ideogram: 14,      // the ideogram's thickness
  labelGap: 12,      // ideogram → chromosome name (on the circle)
  outerRoom: 40,     // room outside the ring for the names
  linkGap: 3,        // curves start this far inside the ideogram
  // ── the unrolled view ──
  lineMargin: 30,    // either side of the flat chromosome
  lineTop: 92,       // the flat chromosome's distance from the top
  axisRoom: 26,      // under the ideogram: the axis, before genes / arcs start
  stub: 40,          // a translocation's stem, above the ideogram
  bottomRoom: 14,    // below the deepest arc
  // ── two chromosomes unrolled together ──
  pairLine: 0.29,    // each line sits this share of the plot's size from the centre
  pairLabel: 14,     // the chromosome's name, this far left of its line
};

const TIME = { unroll: 950, zoom: 650, fade: 260 };

// How dark each Giemsa stain is (0 = background, 1 = ink): the same
// numbers as the CN page's chromosome track (cn-portal/js/chrom-track.js).
// Used only when the cytoband file has no colours of its own (shared/bands.js).
const STAIN = { gneg: 0.06, gpos25: 0.22, gpos50: 0.42, gpos75: 0.62, gpos100: 0.82, gvar: 0.3, stalk: 0.12, acen: 0.55 };

// Line width and strength by how many samples share the exact event
const width = (n) => 1.1 + Math.min(4.5, (n - 1) * 0.9);
const strength = (n) => Math.min(0.9, 0.45 + (n - 1) * 0.1);


// Two views are the same if they agree to the base
const sameView = (v, w) => Boolean(v && w) && Math.abs(v[0] - w[0]) < 1 && Math.abs(v[1] - w[1]) < 1;
const sameGoal = (v, w) => (v === null && w === null) || sameView(v, w);
const samePair = (p, q) => (p === null && q === null) || (Boolean(p && q) && p[0] === q[0] && p[1] === q[1]);

// Tick labels in Mb, with just enough decimals to tell neighbours apart:
//   a 100 Mb view → "40", "60";  a 200 kb view → "42.28", "42.30"
function tickFormat([lo, hi]) {
  const step = (hi - lo) / 8;
  if (step >= 1e6) return (pos) => `${Math.round(pos / 1e6)}`;
  const digits = Math.min(4, Math.ceil(-Math.log10(step / 1e6)));
  return (pos) => (pos / 1e6).toFixed(digits);
}


// ─────────────────────────────────────────────────────────────────
//  2. The plot
// ─────────────────────────────────────────────────────────────────
export function createCircos(container, {
  onHover = () => {}, onSelect = () => {}, onChrom = () => {}, onView = () => {}, getGenes = async () => null,
} = {}) {
  // ── a. the SVG and its layers (later layers draw on top) ───────
  //    Everything sits in `clipped`: zoomed in, whatever falls past the
  //    ends of the flat line is cut off there (the clip is only on then).
  const svg = d3.select(container).append("svg").attr("class", "circos");
  const clipId = `circos-clip-${Math.random().toString(36).slice(2, 8)}`;
  const clipRect = svg.append("clipPath").attr("id", clipId).append("rect");
  const root = svg.append("g");
  const clipped = root.append("g");
  const gPan = clipped.append("rect").attr("class", "pan-area");      // drag to pan (behind the curves)
  const gIdeo = clipped.append("g").attr("class", "ideogram");
  const gTicks = clipped.append("g").attr("class", "ticks");
  const gTrack = clipped.append("g").attr("class", "gene-track");
  const gLinks = clipped.append("g").attr("class", "links");
  const gStubLabels = clipped.append("g").attr("class", "stub-labels");
  const gMarks = clipped.append("g").attr("class", "marks");          // the pair view's "you are here"
  const gHits = clipped.append("g").attr("class", "link-hits");
  const gBrush = root.append("g").attr("class", "brush");              // drag across the ideogram to zoom

  // ── b. what's drawn, and the state of the moves ───────────────
  let events = [];
  let cytobands = null;
  let size = 0;
  let geom = null;
  //  The chromosomes round the circle: all 24, unless the data covers
  //  only some (genvisnx-sv --chroms): see draw()
  let chroms = GRCH38;
  let ring = buildRing(chroms);

  let t = 0;                     // 0 = circle … 1 = the chosen chromosome (or pair) flat
  let zoom = null;               // the chromosome being (or already) unrolled
  let pair = null;               // OR two of them, [top, bottom], unrolled together
  let view = null;               // [lo, hi] of it on the flat line (all of it unless zoomed)
  let genes;                     // its gene table: undefined = loading, null = none
  let hoverKey = null;
  let selectedKey = null;
  let wanted = { chrom: null, view: null, pair: null };   // what the last draw() asked for

  const fullView = (chrom) => [0, ring.get(chrom).length];
  const zoomedIn = () => zoom !== null && view !== null && !sameView(view, fullView(zoom));
  const unrolled = () => (zoom ? [zoom] : pair ?? []);          // the chromosomes leaving the circle
  const inPair = (bp) => pair !== null && pair.includes(bp.chrom);

  // ── c. the gene track (sv-gene-track.js): a gene click zooms to it
  const track = createGeneTrack(gTrack, {
    onGeneClick: (gene) => {
      const pad = (gene.end - gene.start) * 0.08 + 500;
      onView(clampView([gene.start - pad, gene.end + pad], ring.get(zoom).length));
    },
  });


  // ───────────────────────────────────────────────────────────────
  //  3. Positions (circos-geometry.js does the maths)
  // ───────────────────────────────────────────────────────────────
  //  Positions are drawn ZERO-based (pos − 1 for the VCF's), so at
  //  base-pair zoom a breakpoint lines up with the exons in the files.

  // Every chromosome but the unrolling one stays on the circle
  const circlePlacers = new Map();
  function circlePlace(chrom) {
    if (!circlePlacers.has(chrom)) circlePlacers.set(chrom, unroller(ring.get(chrom), 0, geom));
    return circlePlacers.get(chrom);
  }

  // The unrolling chromosome now (at t) and once it's flat (t = 1),
  // both through the current view. Remade at the start of every frame.
  // nowOf / flatOf hold the same by name, for one chromosome or a pair:
  // each of a pair gets its own line (geom.pairY), the whole of it in view.
  let now = null;
  let flat = null;
  const nowOf = new Map();
  const flatOf = new Map();
  function placeZoom() {
    nowOf.clear();
    flatOf.clear();
    if (zoom) {
      now = unroller(ring.get(zoom), t, geom, view);
      flat = unroller(ring.get(zoom), 1, geom, view);
      nowOf.set(zoom, now);
      flatOf.set(zoom, flat);
    }
    pair?.forEach((chrom, i) => {
      const own = { ...geom, lineY: geom.pairY[i] };
      nowOf.set(chrom, unroller(ring.get(chrom), t, own));
      flatOf.set(chrom, unroller(ring.get(chrom), 1, own));
    });
  }

  // How far below the line the arcs start: under the axis, and under
  // the gene track once it's showing
  const belowLine = () => LAYOUT.axisRoom + (zoom ? track.height(view) * t : 0);

  // The curve for one event, at the current t and view
  function linkPath(e) {
    const angles = [angleOf(ring.get(e.a.chrom), e.a.pos), angleOf(ring.get(e.b.chrom), e.b.pos)];
    const onCircle = circleControl(angles[0], angles[1], geom.r - LAYOUT.linkGap);
    if (pair) return pairLinkPath(e, onCircle);
    const involved = zoom && (e.a.chrom === zoom || e.b.chrom === zoom);

    // ── a. not touching the unrolled chromosome: stays on the circle ─
    if (!involved) {
      const p = circlePlace(e.a.chrom)(e.a.pos - 1, -LAYOUT.linkGap);
      const q = circlePlace(e.b.chrom)(e.b.pos - 1, -LAYOUT.linkGap);
      return curvePath(p, onCircle, q);
    }

    const below = belowLine();
    const linkOffset = -LAYOUT.linkGap - (below - LAYOUT.linkGap) * t;

    // ── b. both ends on it: an arc that drops below the line ──────
    if (isIntra(e)) {
      const p = now(e.a.pos - 1, linkOffset);
      const q = now(e.b.pos - 1, linkOffset);
      const room = { ...geom, maxDepth: geom.maxDepth - (below - LAYOUT.axisRoom) };
      const flatC = lineControl(flat(e.a.pos - 1, -below), flat(e.b.pos - 1, -below), room);
      return curvePath(p, lerpPoint(onCircle, flatC, t), q);
    }

    // ── c. one end on it: the far end slides up into a short stem ──
    const [near, far] = e.a.chrom === zoom ? [e.a, e.b] : [e.b, e.a];
    const p = now(near.pos - 1, (-LAYOUT.linkGap) * (1 - t) + LAYOUT.ideogram * t);
    const stemTop = flat(near.pos - 1, LAYOUT.ideogram + LAYOUT.stub);
    const q = lerpPoint(circlePlace(far.chrom)(far.pos - 1, -LAYOUT.linkGap), stemTop, t);
    const flatC = lerpPoint(flat(near.pos - 1, LAYOUT.ideogram), stemTop, 0.5);
    return curvePath(p, lerpPoint(onCircle, flatC, t), q);
  }

  // The curve for one event while a PAIR unrolls (top, bottom):
  //
  //    between the two       from under the top line's axis down to just
  //                          above the bottom line's ideogram (a cubic)
  //    within the top one    an arc ABOVE it  ┐ the outsides, so the
  //    within the bottom one an arc BELOW it  ┘ middle is for the links
  //    anything else         stays a chord (it fades out with the circle)
  function pairLinkPath(e, onCircle) {
    const [top, bottom] = pair;
    const thick = LAYOUT.ideogram;
    const gap = LAYOUT.linkGap;
    // where a curve meets each line once flat: offsets as in circos-geometry.js
    // (+ = up): under the top line's axis, over the bottom line's ideogram
    const meet = { [top]: -LAYOUT.axisRoom, [bottom]: thick + gap };

    // ── a. between the two chromosomes ──
    if (!isIntra(e) && inPair(e.a) && inPair(e.b)) {
      const [u, v] = e.a.chrom === top ? [e.a, e.b] : [e.b, e.a];
      const p = nowOf.get(u.chrom)(u.pos - 1, lerp(-gap, meet[top], t));
      const q = nowOf.get(v.chrom)(v.pos - 1, lerp(-gap, meet[bottom], t));
      const [c1Circle, c2Circle] = quadAsCubic(p, onCircle, q);
      const [c1Flat, c2Flat] = cubicControls(
        flatOf.get(top)(u.pos - 1, meet[top]),
        flatOf.get(bottom)(v.pos - 1, meet[bottom]),
      );
      return cubicPath(p, lerpPoint(c1Circle, c1Flat, t), lerpPoint(c2Circle, c2Flat, t), q);
    }

    // ── b. within one of them: an arc on its outside ──
    if (isIntra(e) && inPair(e.a)) {
      const up = e.a.chrom === top;
      const outside = up ? thick + gap : -LAYOUT.axisRoom;
      const place = nowOf.get(e.a.chrom);
      const flatPlace = flatOf.get(e.a.chrom);
      const p = place(e.a.pos - 1, lerp(-gap, outside, t));
      const q = place(e.b.pos - 1, lerp(-gap, outside, t));
      const flatC = lineControl(
        flatPlace(e.a.pos - 1, outside), flatPlace(e.b.pos - 1, outside),
        { lineWidth: geom.lineWidth, maxDepth: geom.pairDepth }, { up },
      );
      return curvePath(p, lerpPoint(onCircle, flatC, t), q);
    }

    // ── c. anything else: a chord, its ends following their chromosomes
    const at = (bp) => (inPair(bp) ? nowOf.get(bp.chrom) : circlePlace(bp.chrom))(bp.pos - 1, -gap);
    return curvePath(at(e.a), onCircle, at(e.b));
  }


  // ───────────────────────────────────────────────────────────────
  //  4. One frame: put everything where t and the view say
  // ───────────────────────────────────────────────────────────────
  function frame({ all = false } = {}) {
    placeZoom();
    const flatNow = zoom !== null && t === 1;

    // ── a. clip to the flat line only while zoomed in ───────────
    clipped.attr("clip-path", flatNow && zoomedIn() ? `url(#${clipId})` : null);

    // ── b. the ideogram: only the moving chromosome needs new shapes
    const leaving = unrolled();
    gIdeo.selectAll("g.chrom").each(function (c) {
      const g = d3.select(this);
      const moving = leaving.includes(c.name);
      g.style("opacity", leaving.length && !moving ? 1 - t : 1)
        //  clickable? Not when faded out. One flat chromosome: no, the
        //  brush takes over. A flat PAIR: yes, a click unrolls just that one.
        .classed("inactive", leaving.length > 0 && (!moving || (zoom !== null && t === 1)));
      if (!(moving || all)) return;

      const place = moving ? nowOf.get(c.name) : circlePlace(c.name);
      const thick = LAYOUT.ideogram;
      g.selectAll("path.band").attr("d", (b) => {
        const inset = b.stain === "acen" ? thick * 0.25 : 0;     // centromeres pinched
        return bandPath(place, b.start, b.end, inset, thick - inset, c.length);
      });
      g.select("path.outline").attr("d", bandPath(place, 0, c.length, 0, thick, c.length));
      g.select("path.chrom-hit").attr("d",
        bandPath(place, 0, c.length, -LAYOUT.linkGap, thick + LAYOUT.labelGap + 10, c.length));
      //  the name: on the circle, outside its arc. One unrolled chromosome:
      //  it fades (the headline names it). Each of a pair: it slides to
      //  the left end of its line, so you can tell the two apart.
      let [x, y] = place(c.length / 2, thick + LAYOUT.labelGap);
      if (moving && pair) {
        const onCircle = circlePlace(c.name)(c.length / 2, thick + LAYOUT.labelGap);
        const atLine = [-geom.lineWidth / 2 - LAYOUT.pairLabel, nowOf.get(c.name)(0, thick / 2)[1]];
        [x, y] = lerpPoint(onCircle, atLine, t);
      }
      g.select("text.chrom-label")
        .attr("x", x).attr("y", y)
        .style("opacity", moving && !pair ? 1 - t : 1);
    });

    // ── c. the curves, and their invisible hover targets ─────────
    gLinks.selectAll("path.link").attr("d", linkPath)
      .style("stroke-opacity", linkOpacity);
    gHits.selectAll("path.hit").attr("d", linkPath)
      .classed("inactive", (e) => fadeOf(e) < 0.5);

    // ── d. the axis under each unrolled line, and the stem labels ─
    const lines = zoom ? [{ chrom: zoom, view }] : (pair ?? []).map((c) => ({ chrom: c, view: fullView(c) }));
    gTicks.style("opacity", t).style("display", lines.length ? null : "none");
    gStubLabels.style("opacity", t).style("display", zoom ? null : "none");
    if (lines.length && t > 0) {
      drawAxis(lines);
      gTicks.selectAll("g.tick").attr("transform", (d) => {
        const [x, y] = nowOf.get(d.chrom)(d.pos, -4);
        return `translate(${x},${y})`;
      });
    }
    if (zoom && t > 0) {
      drawStubLabels();
      gStubLabels.selectAll("text").attr("transform", (d) => {
        const [x, y] = now(d.pos, LAYOUT.ideogram + LAYOUT.stub + 4);
        return `translate(${x},${y}) rotate(-90)`;
      });
    }

    // ── e. the gene track, and the zoom (brush) and pan targets:
    //       all three only on the flat line ──────────────────────
    drawTrack();
    drawMarks();
    gBrush.style("display", flatNow ? null : "none");
    gPan.style("display", flatNow ? null : "none");
  }

  // The gene track (it only shows once flat, and zoomed in far enough)
  function drawTrack() {
    if (!zoom || t < 1) {
      gTrack.style("display", "none");
      return;
    }
    const breakpoints = events.flatMap((e) => [
      ...(e.a.chrom === zoom ? [{ key: e.key, type: e.type, pos: e.a.pos }] : []),
      ...(e.b.chrom === zoom ? [{ key: e.key, type: e.type, pos: e.b.pos }] : []),
    ]);
    track.draw({
      genes, view, x: (base) => flat(base)[0],
      top: geom.lineY + LAYOUT.axisRoom,
      bottom: geom.lineY + belowLine(),
      left: -geom.lineWidth / 2, right: geom.lineWidth / 2,
      breakpoints, focusKey: hoverKey ?? selectedKey, opacity: t,
    });
  }

  // The pair view's "you are here": for the curve you're on (hovered,
  // else clicked), a tick across the ideogram at each of its ends on
  // the two lines, and the exact position beside it. Labels go on the
  // INSIDE, between the lines: under the top one's axis, over the
  // bottom one's ideogram.
  function drawMarks() {
    const focus = hoverKey ?? selectedKey;
    const e = pair && t === 1 ? events.find((x) => x.key === focus) : null;
    const ends = e && inPair(e.a) && inPair(e.b) ? [e.a, e.b] : [];
    const marks = gMarks.selectAll("g.mark")
      .data(ends.map((bp, i) => ({ ...bp, type: e.type, i })), (d) => d.i)
      .join((enter) => {
        const g = enter.append("g");
        g.append("line");
        g.append("text").attr("dy", "0.35em");
        return g;
      })
      .attr("class", (d) => `mark sv-${d.type}`);

    marks.each(function (d) {
      const place = flatOf.get(d.chrom);
      const isTop = d.chrom === pair[0];
      const [x0, y0] = place(d.pos - 1, -3);
      const [, y1] = place(d.pos - 1, LAYOUT.ideogram + 3);
      const [, ty] = place(d.pos - 1, isTop ? -LAYOUT.axisRoom - 8 : LAYOUT.ideogram + LAYOUT.linkGap + 10);
      const g = d3.select(this);
      g.select("line").attr("x1", x0).attr("x2", x0).attr("y1", y0).attr("y2", y1);
      // the label reads away from the nearer end of the line, so it stays on screen
      g.select("text")
        .attr("x", x0 + (x0 > 0 ? -6 : 6)).attr("y", ty)
        .attr("text-anchor", x0 > 0 ? "end" : "start")
        .text(formatPosition(d));
    });
  }

  // How visible an event is: curves away from the unrolled chromosome fade out
  function fadeOf(e) {
    if (pair) return inPair(e.a) && inPair(e.b) ? 1 : 1 - t;     // between or within the two
    if (!zoom) return 1;
    return e.a.chrom === zoom || e.b.chrom === zoom ? 1 : 1 - t;
  }

  // A curve's stroke-opacity: its strength (more samples = stronger),
  // times its fade, times DIM when another curve is picked out. One
  // product, so a faded-out curve stays out even while you hover.
  const DIM = 0.12;
  function linkOpacity(e) {
    const focus = hoverKey ?? selectedKey;
    if (focus === null) return fadeOf(e) * strength(e.nSamples);
    const picked = e.key === focus || e.key === selectedKey;
    return fadeOf(e) * (picked ? 1 : DIM * strength(e.nSamples));
  }


  // ───────────────────────────────────────────────────────────────
  //  5. The moves: zoom out, roll up, unroll, zoom in
  // ───────────────────────────────────────────────────────────────

  // ── one tween: step(k) for k = 0 → 1 over `duration` ms, eased.
  //    Resolves true when it finishes, false if another move stopped it.
  let timer = null;
  let stopCurrent = () => {};
  function stopTween() {
    timer?.stop();
    timer = null;
    stopCurrent();
    stopCurrent = () => {};
  }
  function tween(duration, step, animate) {
    stopTween();
    if (!animate || reducedMotion() || duration === 0) {
      step(1);
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      stopCurrent = () => resolve(false);
      timer = d3.timer((elapsed) => {
        const k = Math.min(1, elapsed / duration);
        step(d3.easeCubicInOut(k));
        if (k === 1) {
          timer.stop();
          timer = null;
          stopCurrent = () => {};
          resolve(true);
        }
      });
    });
  }

  // ── roll / unroll: t → goal ──────────────────────────────────
  function tweenT(goal, animate) {
    const from = t;
    return tween(TIME.unroll * Math.abs(goal - from), (k) => {
      t = from + (goal - from) * k;
      frame();
    }, animate);
  }

  // ── zoom: the view → goal. The WIDTH moves on a log scale (each
  //    step zooms by the same factor), the centre in a straight line.
  function tweenView(goal, animate) {
    const [a0, b0] = view;
    const [a1, b1] = goal;
    const logW0 = Math.log(b0 - a0);
    const logW1 = Math.log(b1 - a1);
    const c0 = (a0 + b0) / 2;
    const c1 = (a1 + b1) / 2;
    return tween(TIME.zoom, (k) => {
      const w = Math.exp(logW0 + (logW1 - logW0) * k);
      const c = c0 + (c1 - c0) * k;
      view = k === 1 ? goal : [c - w / 2, c + w / 2];
      frame();
    }, animate);
  }

  // ── the whole sequence. Each call bumps `sequence`; an older one
  //    that wakes up after a newer one started stops right there.
  let sequence = 0;
  async function goTo({ chrom, view: goalView, pair: goalPair }, animate) {
    const mine = ++sequence;
    const stale = () => mine !== sequence;

    // a. leaving a chromosome: zoom back out, then roll it up
    if (zoom && zoom !== chrom) {
      if (zoomedIn() && (!(await tweenView(fullView(zoom), animate)) || stale())) return;
      if (!(await tweenT(0, animate)) || stale()) return;
      setZoom(null);
    }
    // a2. leaving a pair: roll both up
    if (pair && !samePair(pair, goalPair)) {
      if (!(await tweenT(0, animate)) || stale()) return;
      setPair(null);
    }

    // b2. going to a pair: unroll both (always the whole of each)
    if (goalPair) {
      if (!pair) setPair(goalPair);
      if (t !== 1) await tweenT(1, animate);
      return;
    }
    if (!chrom) {
      if (t !== 0) await tweenT(0, animate);
      return;
    }

    // b. unroll the new one
    if (zoom !== chrom) setZoom(chrom);
    if (t !== 1 && (!(await tweenT(1, animate)) || stale())) return;

    // c. zoom to its view
    const goal = goalView ? clampView(goalView, ring.get(chrom).length) : fullView(chrom);
    if (!sameView(goal, view)) await tweenView(goal, animate);
  }

  // Change which two chromosomes unroll together (or none)
  function setPair(chroms) {
    pair = chroms;
    frame({ all: true });
  }

  // Change which chromosome unrolls: its view resets to all of it, its
  // gene table is fetched, and its translocations go dotted
  function setZoom(chrom) {
    if (chrom !== zoom) {
      zoom = chrom;
      view = chrom ? fullView(chrom) : null;
      genes = undefined;
      if (chrom) {
        getGenes(chrom).then((table) => {
          if (zoom !== chrom) return;               // moved on meanwhile
          genes = table;
          frame();
        });
      }
    }
    //  Which curves are dotted: the TRANSLOCATIONS of the unrolled
    //  chromosome (one end here, the other elsewhere). Events within it
    //  stay solid, so the chromosome's own story is the solid ink, and
    //  "leaves this chromosome" reads as a broken line.
    //
    //  Dots: a zero-length dash with a round cap is a dot as wide as the
    //  line. So a dotted line is drawn a little wider (a 1px dot is lost),
    //  and its gaps grow with the width, or thick lines would look solid.
    const dotted = (e) => zoom !== null && !isIntra(e) && (e.a.chrom === zoom || e.b.chrom === zoom);
    const dotWidth = (e) => Math.max(2.2, width(e.nSamples));
    gLinks.selectAll("path.link")
      .classed("dotted", dotted)
      .style("stroke-width", (e) => (dotted(e) ? dotWidth(e) : width(e.nSamples)))
      .style("stroke-dasharray", (e) => (dotted(e) ? `0 ${(dotWidth(e) * 1.8 + 2).toFixed(1)}` : null));
    frame({ all: true });
  }


  // ───────────────────────────────────────────────────────────────
  //  6. Zooming and panning the flat line
  // ───────────────────────────────────────────────────────────────

  // A pixel on the flat line → its base: the view's scale, backwards
  const baseAt = (px) => view[0] + ((px + geom.lineWidth / 2) / geom.lineWidth) * (view[1] - view[0]);

  // ── drag ACROSS the ideogram or axis: zoom to that stretch ──────
  //    d3.brushX draws the grey box; nothing moves until you let go.
  const brush = d3.brushX().on("end", (event) => {
    if (!event.selection || !event.sourceEvent) return;        // our own clear, just below
    const [x0, x1] = event.selection;
    gBrush.call(brush.move, null);
    if (x1 - x0 < 4) return;                                   // a click, not a drag
    onView(clampView([baseAt(x0), baseAt(x1)], ring.get(zoom).length));
  });

  // ── drag the EMPTY space below: pan along the chromosome ────────
  //    The plot follows your hand; the page hears about it on release.
  let panStart = null;
  gPan.call(d3.drag()
    .on("start", (event) => {
      if (!zoomedIn()) {
        panStart = null;
        return;
      }
      sequence += 1;                                           // a running zoom gives way
      stopTween();
      panStart = { x: event.x, view: [...view] };
    })
    .on("drag", (event) => {
      if (!panStart) return;
      const widthBp = panStart.view[1] - panStart.view[0];
      const bpPerPx = widthBp / geom.lineWidth;
      const length = ring.get(zoom).length;
      // drag right → see what's to the LEFT, so the window moves the other way
      const lo = Math.max(0, Math.min(length - widthBp, panStart.view[0] - (event.x - panStart.x) * bpPerPx));
      view = [lo, lo + widthBp];
      frame();
    })
    .on("end", () => {
      if (panStart && !sameView(view, panStart.view)) {
        view = view.map(Math.round);
        wanted = { chrom: zoom, view, pair: null };            // already there: no move needed
        onView(view);
      }
      panStart = null;
    }));


  // ───────────────────────────────────────────────────────────────
  //  7. Drawing (on new data or a new size)
  // ───────────────────────────────────────────────────────────────
  function layout() {
    size = Math.min(container.clientWidth, LAYOUT.maxSize);
    const r = size / 2 - LAYOUT.outerRoom - LAYOUT.ideogram;
    const lineY = -size / 2 + LAYOUT.lineTop;
    geom = {
      r,
      lineY,
      lineWidth: size - 2 * LAYOUT.lineMargin,
      // the deepest arc (a whole-chromosome event) reaches the bottom
      maxDepth: size / 2 - LAYOUT.bottomRoom - (lineY + LAYOUT.axisRoom),
      // two lines, the same distance above and below the centre; the
      // deepest arc on either outside reaches the plot's edge
      pairY: [-size * LAYOUT.pairLine, size * LAYOUT.pairLine],
      pairDepth: size / 2 - LAYOUT.bottomRoom - size * LAYOUT.pairLine - LAYOUT.axisRoom,
    };
    circlePlacers.clear();
    svg.attr("width", size).attr("height", size).attr("viewBox", [-size / 2, -size / 2, size, size]);

    // the clip, the pan area and the brush all follow the flat line
    const half = geom.lineWidth / 2;
    clipRect.attr("x", -half - 1).attr("y", -size / 2).attr("width", geom.lineWidth + 2).attr("height", size);
    gPan.attr("x", -half).attr("width", geom.lineWidth)
      .attr("y", lineY + LAYOUT.axisRoom).attr("height", size / 2 - lineY - LAYOUT.axisRoom);
    brush.extent([[-half, lineY - LAYOUT.ideogram - 6], [half, lineY + LAYOUT.axisRoom - 4]]);
    gBrush.call(brush);
  }

  // ── the ideogram: one group per chromosome ────────────────────
  function drawIdeogram() {
    const bandsOf = (c) => {
      const b = cytobands?.[c.name];
      if (!b) return [{ start: 0, end: c.length, stain: "gneg", color: null }];   // no cytobands: one plain band
      return bandRowsOf(b);
    };

    gIdeo.selectAll("g.chrom")
      .data(chroms, (c) => c.name)
      .join((enter) => {
        const g = enter.append("g").attr("class", "chrom");
        g.append("path").attr("class", "chrom-hit")
          .attr("tabindex", 0)
          .attr("role", "button")
          .attr("aria-label", (c) => `Unroll ${c.name}`)
          .on("click", (event, c) => onChrom(c.name))
          .on("keydown", (event, c) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onChrom(c.name);
            }
          });
        g.append("g").attr("class", "bands");
        g.append("path").attr("class", "outline");
        g.append("text").attr("class", "chrom-label").attr("dy", "0.35em").text((c) => shortName(c.name));
        return g;
      })
      .select("g.bands")
      .selectAll("path.band")
      .data(bandsOf)
      .join("path")
      .attr("class", (b) => `band ${b.stain}`)
      .style("fill", bandFill)
      .style("fill-opacity", (b) => bandOpacity(b, STAIN));
  }

  // ── the curves: keyed by the event, so a cohort change fades
  //    only the ones that come or go ─────────────────────────────
  function drawLinks(animate) {
    const fade = animate && !reducedMotion() ? TIME.fade : 0;
    // thin first, so the thickest (most shared) curves sit on top
    const sorted = [...events].sort((x, y) => x.nSamples - y.nSamples);

    gLinks.selectAll("path.link")
      .data(sorted, (e) => e.key)
      .join(
        (enter) => enter.append("path").style("opacity", 0)
          .call((s) => s.transition().duration(fade).style("opacity", 1)),
        (update) => update,
        (exit) => exit.transition().duration(fade).style("opacity", 0).remove(),
      )
      .attr("class", (e) => `link sv-${e.type}`)
      .style("stroke-width", (e) => width(e.nSamples))
      .order();

    gHits.selectAll("path.hit")
      .data(sorted, (e) => e.key)
      .join("path")
      .attr("class", "hit")
      .on("pointerenter", (event, e) => hover(e))
      .on("pointerleave", () => hover(null))
      .on("click", (event, e) => onSelect(e))
      .order();
  }

  // ── the axis under each unrolled line (one, or the pair's two),
  //    for whatever stretch of it is in view ──────────────────────
  //    lines: [{ chrom, view }]
  function drawAxis(lines) {
    const ticks = lines.flatMap(({ chrom, view: [lo, hi] }) => {
      // ticks stay 4% in from each end, so the clip never cuts a label in half
      const inset = (hi - lo) * 0.04;
      const positions = d3.ticks(lo + inset, hi - inset, 8);
      const label = tickFormat([lo, hi]);
      return positions.map((pos, i) => ({
        chrom, pos, text: `${label(pos)}${i === positions.length - 1 ? " Mb" : ""}`,
      }));
    });
    gTicks.selectAll("g.tick")
      .data(ticks, (d) => `${d.chrom}:${d.pos}`)
      .join((enter) => {
        const g = enter.append("g").attr("class", "tick");
        g.append("line").attr("y2", 4);
        g.append("text").attr("y", 15).attr("text-anchor", "middle");
        return g;
      })
      .select("text")
      .text((d) => d.text);
  }

  // ── the partner chromosome at the top of each translocation's
  //    stem, for the stems in view; a label is skipped when it would
  //    overlap the last one (greedy, left to right, like the
  //    lollipop's labels) ─────────────────────────────────────────
  function drawStubLabels() {
    const labels = [];
    if (zoom) {
      const half = geom.lineWidth / 2;
      const stems = events
        .filter((e) => !isIntra(e) && (e.a.chrom === zoom || e.b.chrom === zoom))
        .map((e) => {
          const [near, far] = e.a.chrom === zoom ? [e.a, e.b] : [e.b, e.a];
          return { key: e.key, pos: near.pos - 1, partner: shortName(far.chrom), x: flat(near.pos - 1)[0] };
        })
        .filter((s) => s.x >= -half - 1 && s.x <= half + 1)
        .sort((x, y) => x.x - y.x);
      let lastX = -Infinity;
      for (const s of stems) {
        if (s.x - lastX < 12) continue;
        labels.push(s);
        lastX = s.x;
      }
    }
    gStubLabels.selectAll("text")
      .data(labels, (d) => d.key)
      .join("text")
      .attr("dy", "0.35em")
      .text((d) => d.partner);
  }


  // ───────────────────────────────────────────────────────────────
  //  8. Hover and selection: one curve picked out
  // ───────────────────────────────────────────────────────────────
  function hover(e) {
    hoverKey = e?.key ?? null;
    paintFocus();
    onHover(e);
  }

  function paintFocus() {
    const focus = hoverKey ?? selectedKey;
    gLinks.selectAll("path.link")
      .classed("focused", (e) => e.key === focus)
      .classed("selected", (e) => e.key === selectedKey)
      .style("stroke-opacity", linkOpacity);
    gLinks.selectAll("path.focused, path.selected").raise();
    gTrack.selectAll("line.guide").classed("focused", (b) => b.key === focus);
    drawMarks();
  }


  // ───────────────────────────────────────────────────────────────
  //  9. The public draw()
  // ───────────────────────────────────────────────────────────────
  let first = true;
  function draw(data, {
    chrom = null, view: goalView = null, pair: goalPair = null, selectedKey: sel = null, animate = false,
  } = {}) {
    const resized = Math.min(container.clientWidth, LAYOUT.maxSize) !== size;
    const shown = data.chromosomes ? GRCH38.filter((c) => data.chromosomes.includes(c.name)) : GRCH38;
    const newRing = shown.length !== chroms.length || shown.some((c, i) => c !== chroms[i]);
    if (newRing) {                                   // e.g. the demo, then "Open a VCF…"
      chroms = shown;
      ring = buildRing(chroms);
    }
    const newBands = data.cytobands !== cytobands || newRing;
    events = data.events;
    cytobands = data.cytobands;
    selectedKey = sel;

    if (resized || first || newRing) layout();
    if (newBands || first) drawIdeogram();
    drawLinks(animate && !first);
    setZoom(zoom);                                   // re-applies dotted / axis / labels to the new data
    paintFocus();

    // A new destination starts the moves. The same one (a click on a
    // curve, a cohort change) leaves a running move alone.
    if (first || resized || newRing || chrom !== wanted.chrom || !sameGoal(goalView, wanted.view)
        || !samePair(goalPair, wanted.pair)) {
      wanted = { chrom, view: goalView, pair: goalPair };
      goTo(wanted, animate && !first);
    }
    first = false;
  }

  return { draw };
}

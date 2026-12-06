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
//      ▮▮▯▯▮▮▮▯▯▯▮▮▮▯▮▮▮▯▮▮▯▮▮▮           the ideogram
//      0   20   40   60 Mb               the axis
//        ╰──╯  ╰───────╯                 ← events within it: solid arcs below,
//                                          deeper the farther they reach
//
//  • Colour is the kind of event (sv-data.js TYPES); line WIDTH grows
//    with the number of samples that share that exact event.
//  • Hover a curve: it's picked out and the side panel shows it.
//    Click it: it stays in the panel until you close it.
//
//  USE IT
//      const plot = createCircos(container, { onHover, onSelect, onChrom });
//      plot.draw({ events, cytobands }, { chrom, selectedKey, animate })
//        events      buildSvView(…).events
//        cytobands   { chr1: {start, end, name, stain}, … } or null
//        chrom       the chromosome to unroll ("chr3"), or null for the circle
//      onHover(event | null)   the pointer is on a curve (or left it)
//      onSelect(event)         a curve was clicked
//      onChrom(chrom)          a chromosome was clicked
//
//  MOTION
//    The unroll is driven by one number, t (circos-geometry.js). Each
//    animation frame sets t and recomputes every point from it. Going
//    from one unrolled chromosome to another rolls the first back up,
//    then unrolls the second. A cohort change fades curves in and out.
//    Reduced motion: every change is instant.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import {
  angleOf, bandPath, buildRing, circleControl, curvePath, lerpPoint, lineControl, unroller,
} from "./circos-geometry.js";
import { GRCH38, shortName } from "./genome.js";
import { isIntra } from "./sv-data.js";
import { reducedMotion } from "../../shared/dom.js";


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
  axisRoom: 26,      // under the ideogram: the Mb axis, before the arcs start
  stub: 40,          // a translocation's stem, above the ideogram
  bottomRoom: 14,    // below the deepest arc
};

const TIME = { unroll: 950, fade: 260 };

// How dark each Giemsa stain is (0 = background, 1 = ink): the same
// numbers as the CN page's chromosome track (cn-portal/js/chrom-track.js)
const STAIN = { gneg: 0.06, gpos25: 0.22, gpos50: 0.42, gpos75: 0.62, gpos100: 0.82, gvar: 0.3, stalk: 0.12, acen: 0.55 };

// Line width and strength by how many samples share the exact event
const width = (n) => 1.1 + Math.min(4.5, (n - 1) * 0.9);
const strength = (n) => Math.min(0.9, 0.45 + (n - 1) * 0.1);


// ─────────────────────────────────────────────────────────────────
//  2. The plot
// ─────────────────────────────────────────────────────────────────
export function createCircos(container, { onHover = () => {}, onSelect = () => {}, onChrom = () => {} } = {}) {
  // ── a. the SVG and its layers (later layers draw on top) ───────
  const svg = d3.select(container).append("svg").attr("class", "circos");
  const root = svg.append("g");
  const gIdeo = root.append("g").attr("class", "ideogram");
  const gTicks = root.append("g").attr("class", "ticks");
  const gLinks = root.append("g").attr("class", "links");
  const gStubLabels = root.append("g").attr("class", "stub-labels");
  const gHits = root.append("g").attr("class", "link-hits");

  // ── b. what's drawn, and the unroll's state ───────────────────
  let events = [];
  let cytobands = null;
  let size = 0;
  let geom = null;
  const ring = buildRing(GRCH38);

  let t = 0;                     // 0 = circle … 1 = the chosen chromosome flat
  let zoom = null;               // the chromosome being (or already) unrolled
  let target = null;             // the chromosome we're heading to (null = circle)
  let timer = null;
  let hoverKey = null;
  let selectedKey = null;


  // ───────────────────────────────────────────────────────────────
  //  3. Positions (circos-geometry.js does the maths)
  // ───────────────────────────────────────────────────────────────

  // The place function of one chromosome at the current t: only the
  // unrolling chromosome moves; every other one stays on the circle
  const circlePlacers = new Map();
  function placer(chrom, at = chrom === zoom ? t : 0) {
    if (at === 0) {
      if (!circlePlacers.has(chrom)) circlePlacers.set(chrom, unroller(ring.get(chrom), 0, geom));
      return circlePlacers.get(chrom);
    }
    return unroller(ring.get(chrom), at, geom);
  }

  // The curve for one event, at the current t
  function linkPath(e) {
    const angles = [angleOf(ring.get(e.a.chrom), e.a.pos), angleOf(ring.get(e.b.chrom), e.b.pos)];
    const onCircle = circleControl(angles[0], angles[1], geom.r - LAYOUT.linkGap);
    const involved = zoom && (e.a.chrom === zoom || e.b.chrom === zoom);

    // ── a. not touching the unrolled chromosome: stays on the circle ─
    if (!involved) {
      const p = placer(e.a.chrom, 0)(e.a.pos, -LAYOUT.linkGap);
      const q = placer(e.b.chrom, 0)(e.b.pos, -LAYOUT.linkGap);
      return curvePath(p, onCircle, q);
    }

    const now = placer(zoom);                 // the chromosome at t
    const flat = placer(zoom, 1);             // …and once it's flat
    const linkOffset = -LAYOUT.linkGap - (LAYOUT.axisRoom - LAYOUT.linkGap) * t;

    // ── b. both ends on it: an arc that drops below the line ──────
    if (isIntra(e)) {
      const p = now(e.a.pos, linkOffset);
      const q = now(e.b.pos, linkOffset);
      const flatC = lineControl(flat(e.a.pos, -LAYOUT.axisRoom), flat(e.b.pos, -LAYOUT.axisRoom), geom);
      return curvePath(p, lerpPoint(onCircle, flatC, t), q);
    }

    // ── c. one end on it: the far end slides up into a short stem ──
    const [near, far] = e.a.chrom === zoom ? [e.a, e.b] : [e.b, e.a];
    const p = now(near.pos, (-LAYOUT.linkGap) * (1 - t) + LAYOUT.ideogram * t);
    const stemTop = flat(near.pos, LAYOUT.ideogram + LAYOUT.stub);
    const q = lerpPoint(placer(far.chrom, 0)(far.pos, -LAYOUT.linkGap), stemTop, t);
    const flatC = lerpPoint(flat(near.pos, LAYOUT.ideogram), stemTop, 0.5);
    return curvePath(p, lerpPoint(onCircle, flatC, t), q);
  }


  // ───────────────────────────────────────────────────────────────
  //  4. One frame: put everything where t says
  // ───────────────────────────────────────────────────────────────
  function frame({ all = false } = {}) {
    // ── a. the ideogram: only the moving chromosome needs new shapes
    gIdeo.selectAll("g.chrom").each(function (c) {
      const g = d3.select(this);
      const moving = c.name === zoom;
      g.style("opacity", zoom && !moving ? 1 - t : 1)
        .classed("inactive", zoom !== null && !moving);
      if (!(moving || all)) return;

      const place = placer(c.name);
      const thick = LAYOUT.ideogram;
      g.selectAll("path.band").attr("d", (b) => {
        const inset = b.stain === "acen" ? thick * 0.25 : 0;     // centromeres pinched
        return bandPath(place, b.start, b.end, inset, thick - inset, c.length);
      });
      g.select("path.outline").attr("d", bandPath(place, 0, c.length, 0, thick, c.length));
      g.select("path.chrom-hit").attr("d",
        bandPath(place, 0, c.length, -LAYOUT.linkGap, thick + LAYOUT.labelGap + 10, c.length));
      const [x, y] = place(c.length / 2, thick + LAYOUT.labelGap);
      g.select("text.chrom-label")
        .attr("x", x).attr("y", y)
        .style("opacity", moving ? 1 - t : 1);
    });

    // ── b. the curves, and their invisible hover targets ─────────
    gLinks.selectAll("path.link").attr("d", linkPath)
      .style("stroke-opacity", linkOpacity);
    gHits.selectAll("path.hit").attr("d", linkPath)
      .classed("inactive", (e) => fadeOf(e) < 0.5);

    // ── c. the unrolled chromosome's axis and stem labels ────────
    gTicks.style("opacity", t).style("display", zoom ? null : "none");
    gStubLabels.style("opacity", t).style("display", zoom ? null : "none");
    if (zoom && t > 0) {
      const place = placer(zoom);
      gTicks.selectAll("g.tick").attr("transform", (pos) => {
        const [x, y] = place(pos, -4);
        return `translate(${x},${y})`;
      });
      gStubLabels.selectAll("text").attr("transform", (d) => {
        const [x, y] = place(d.pos, LAYOUT.ideogram + LAYOUT.stub + 4);
        return `translate(${x},${y}) rotate(-90)`;
      });
    }
  }

  // How visible an event is: curves away from the unrolled chromosome fade out
  function fadeOf(e) {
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
  //  5. Rolling and unrolling
  // ───────────────────────────────────────────────────────────────

  // Move t to `goal` (0 or 1), then call `done`
  function animateT(goal, done = () => {}, animate = true) {
    timer?.stop();
    timer = null;
    if (!animate || reducedMotion() || t === goal) {
      t = goal;
      frame();
      done();
      return;
    }
    const from = t;
    const duration = TIME.unroll * Math.abs(goal - from);
    timer = d3.timer((elapsed) => {
      const k = Math.min(1, elapsed / duration);
      t = from + (goal - from) * d3.easeCubicInOut(k);
      frame();
      if (k === 1) {
        timer.stop();
        timer = null;
        done();
      }
    });
  }

  // Head for a chromosome (or the circle, with null)
  function goTo(chrom, animate) {
    if (chrom === target && (timer || (chrom === zoom && t === (chrom ? 1 : 0)))) return;
    target = chrom;

    if (zoom && zoom !== chrom) {
      // roll the current one back up first …
      animateT(0, () => {
        setZoom(chrom);
        if (chrom) animateT(1, undefined, animate);   // … then unroll the new one
      }, animate);
    } else if (chrom) {
      setZoom(chrom);
      animateT(1, undefined, animate);
    } else {
      animateT(0, () => setZoom(null), animate);
    }
  }

  // Change which chromosome unrolls: its translocations go dotted, its axis
  // ticks and stem labels are made (they fade in with t)
  function setZoom(chrom) {
    zoom = chrom;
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
    drawAxis();
    drawStubLabels();
    frame({ all: true });
  }


  // ───────────────────────────────────────────────────────────────
  //  6. Drawing (on new data or a new size)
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
    };
    circlePlacers.clear();
    svg.attr("width", size).attr("height", size).attr("viewBox", [-size / 2, -size / 2, size, size]);
  }

  // ── the ideogram: one group per chromosome ────────────────────
  function drawIdeogram() {
    const bandsOf = (c) => {
      const b = cytobands?.[c.name];
      if (!b) return [{ start: 0, end: c.length, stain: "gneg" }];   // no cytobands: one plain band
      return b.start.map((start, i) => ({ start, end: b.end[i], stain: b.stain[i] }));
    };

    gIdeo.selectAll("g.chrom")
      .data(GRCH38, (c) => c.name)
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
      .style("fill-opacity", (b) => STAIN[b.stain] ?? 0.1);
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

  // ── the unrolled chromosome's Mb axis (under the ideogram) ────
  function drawAxis() {
    const ticks = zoom ? d3.ticks(0, ring.get(zoom).length, 8) : [];
    gTicks.selectAll("g.tick")
      .data(ticks)
      .join((enter) => {
        const g = enter.append("g").attr("class", "tick");
        g.append("line").attr("y2", 4);
        g.append("text").attr("y", 15).attr("text-anchor", "middle");
        return g;
      })
      .select("text")
      .text((pos, i) => `${Math.round(pos / 1e6)}${i === ticks.length - 1 ? " Mb" : ""}`);
  }

  // ── the partner chromosome at the top of each translocation's
  //    stem; a label is skipped when it would overlap the last one
  //    (greedy, left to right, like the lollipop's labels) ──────────
  function drawStubLabels() {
    const labels = [];
    if (zoom) {
      const flat = placer(zoom, 1);
      const stems = events
        .filter((e) => !isIntra(e) && (e.a.chrom === zoom || e.b.chrom === zoom))
        .map((e) => {
          const [near, far] = e.a.chrom === zoom ? [e.a, e.b] : [e.b, e.a];
          return { key: e.key, pos: near.pos, partner: shortName(far.chrom), x: flat(near.pos)[0] };
        })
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
  //  7. Hover and selection: one curve picked out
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
  }


  // ───────────────────────────────────────────────────────────────
  //  8. The public draw()
  // ───────────────────────────────────────────────────────────────
  let first = true;
  function draw(data, { chrom = null, selectedKey: sel = null, animate = false } = {}) {
    const resized = Math.min(container.clientWidth, LAYOUT.maxSize) !== size;
    const newBands = data.cytobands !== cytobands;
    events = data.events;
    cytobands = data.cytobands;
    selectedKey = sel;

    if (resized || first) layout();
    if (newBands || first) drawIdeogram();
    drawLinks(animate && !first);
    setZoom(zoom);                                   // re-applies dotted / axis / labels to the new data
    paintFocus();
    goTo(chrom, animate && !first);
    first = false;
  }

  return { draw };
}

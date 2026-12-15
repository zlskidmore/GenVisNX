// ═════════════════════════════════════════════════════════════════
//  circos-geometry.js · Where every base goes: on the circle, or unrolled
// ═════════════════════════════════════════════════════════════════
//
//  THE CIRCLE
//    The genome goes clockwise from the top, each chromosome an arc as
//    long as the chromosome (chr1 the longest, chrY the shortest), with
//    a small gap between them. A breakpoint is a point on its arc, and
//    an event is a curve between its two points, bowing toward the
//    centre: a lot for far-apart points, a little for close ones.
//
//  UNROLLING ONE CHROMOSOME (a click on it), or TWO (a click on a
//  translocation's chord: they stack, one line above the other, by
//  giving each its own lineY)
//    The chosen arc straightens into a horizontal line across the
//    plot. Every in-between moment is a real arc too, just a flatter
//    one, so the motion reads as "the ring opens up":
//
//        t = 0          t = 0.5            t = 1
//         ╭─╮           ╭───╮
//        (   )          │    ‾‾‾‾‾╲        ─────────────────
//         ╰─╯                                ╰─╯   ╰──────╯   arcs hang below
//
//    One number, t, runs from 0 (circle) to 1 (line). Three things
//    change with it, each in a straight line from start to end:
//      • the arc's LENGTH     its length on the circle  →  the plot's width
//      • its CURVATURE        1 / radius               →  0 (straight)
//      • its MIDDLE and ANGLE its place on the circle  →  the line's centre, level
//    `unroller()` turns those three into a function from a genomic
//    position to a point. At t = 0 it gives exactly the circle; at
//    t = 1 exactly the line (the tests check both).
//
//  COORDINATES
//    SVG pixels, with (0, 0) at the centre of the plot; y grows DOWN.
//    An angle of 0 is straight up (12 o'clock) and grows clockwise,
//    like d3.arc's.
//    "offset" moves a point OUTWARD from the chromosome's inner edge:
//    0 is where curves start; +thickness is the outer edge of the
//    ideogram. Outward is away from the centre on the circle, and UP
//    on the line.
//
//  PURE: no page, no D3. Tested by  node --test web/sv/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Small vector helpers (a point is [x, y])
// ─────────────────────────────────────────────────────────────────
// a + t of the way to b   (t = 0 → a, t = 1 → b)
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpPoint = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];

// A point `r` from the centre at `angle` (0 = up, clockwise)
export const polar = (angle, r) => [r * Math.sin(angle), -r * Math.cos(angle)];

// An angle folded into (-π, π], so "turn back to level" takes the short way
const fold = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));


// ─────────────────────────────────────────────────────────────────
//  2. The ring: one arc per chromosome
// ─────────────────────────────────────────────────────────────────
//
//  chroms   [{ name, length }] in order (genome.js)
//  gap      radians left empty between two chromosomes
//
//  Returns a Map: name → { name, length, start, end } (angles, radians)
//  Like cumsum() over the lengths, scaled so the whole genome plus the
//  gaps fills 2π.
// ─────────────────────────────────────────────────────────────────
export function buildRing(chroms, { gap = 0.012 } = {}) {
  const total = chroms.reduce((sum, c) => sum + c.length, 0);
  const perBase = (2 * Math.PI - gap * chroms.length) / total;
  const ring = new Map();
  let angle = gap / 2;
  for (const c of chroms) {
    const span = c.length * perBase;
    ring.set(c.name, { name: c.name, length: c.length, start: angle, end: angle + span });
    angle += span + gap;
  }
  return ring;
}

// The angle of one base on the circle
export function angleOf(segment, pos) {
  return segment.start + (pos / segment.length) * (segment.end - segment.start);
}


// ─────────────────────────────────────────────────────────────────
//  3. Unrolling: a position → a point, for any t
// ─────────────────────────────────────────────────────────────────
//
//  segment   one chromosome from buildRing()
//  t         0 = on the circle … 1 = flat
//  geom      { r, lineY, lineWidth }
//              r          the radius of the ring's inner edge
//              lineY      where the flat line sits (y, from the centre)
//              lineWidth  how long the flat line is
//
//  view      [lo, hi]: the part of the chromosome that fills the line
//            (default: all of it). Zooming in on the flat line narrows
//            it. The plot only narrows it once t = 1: a zoomed window
//            on a half-rolled arc would mean nothing.
//
//  Returns  place(pos, offset = 0) → [x, y]
//
//  THE MATHS, in words. Walk a distance s along an arc of curvature κ,
//  starting at its middle M, facing along T, with N pointing to the
//  side it curves toward (the circle's centre). After the walk you're
//      along T:   sin(κs) / κ
//      along N:   (1 − cos κs) / κ
//  which is just a circle of radius 1/κ. As κ → 0 these become s and
//  0, a straight line; we switch to that exactly at κ = 0 to avoid
//  dividing by zero.
// ─────────────────────────────────────────────────────────────────
export function unroller(segment, t, geom, view = [0, segment.length]) {
  const { r, lineY, lineWidth } = geom;

  // ── a. the three things that change with t ──────────────────────
  const mid = (segment.start + segment.end) / 2;              // the arc's middle angle
  const length = lerp(r * (segment.end - segment.start), lineWidth, t);
  const kappa = lerp(1 / r, 0, t);                            // curvature: 1/r → 0
  const middle = lerpPoint(polar(mid, r), [0, lineY], t);
  const facing = lerp(fold(mid), 0, t);                       // the tangent's angle: → level

  // ── b. the frame at the middle: T along the arc, N toward the centre
  const T = [Math.cos(facing), Math.sin(facing)];
  const N = [-Math.sin(facing), Math.cos(facing)];

  return (pos, offset = 0) => {
    // how far along the arc, from the view's middle (− = toward the
    // start). With the whole chromosome as the window, the middle is
    // the chromosome's middle. Zoomed in, a base outside the window
    // lands beyond the line's ends, and the plot clips it.
    const [lo, hi] = view;
    const s = ((pos - (lo + hi) / 2) / (hi - lo)) * length;
    const phi = kappa * s;                                    // how far the arc has turned
    const along = kappa === 0 ? s : Math.sin(phi) / kappa;
    const across = kappa === 0 ? 0 : (1 - Math.cos(phi)) / kappa;

    // the local "toward the centre" direction, turned by phi with the arc
    const nx = -T[0] * Math.sin(phi) + N[0] * Math.cos(phi);
    const ny = -T[1] * Math.sin(phi) + N[1] * Math.cos(phi);

    return [
      middle[0] + T[0] * along + N[0] * across - nx * offset,   // − : offset is OUTWARD
      middle[1] + T[1] * along + N[1] * across - ny * offset,
    ];
  };
}


// ─────────────────────────────────────────────────────────────────
//  4. The curve between two breakpoints
// ─────────────────────────────────────────────────────────────────
//
//  Every link is a quadratic Bézier curve: from p, toward a control
//  point c, to q (SVG's "M p Q c q"). The curve never reaches c; its
//  middle gets halfway there.
//
//  ON THE CIRCLE  c sits on the line from the centre to the middle of
//    the two angles: AT the centre for points opposite each other, near
//    the rim for close ones. So a long-range event dives through the
//    middle, and a short one is a shallow loop just inside the ring.
//
//  ON THE LINE    c sits straight below the middle of p and q (or
//    straight ABOVE, with { up: true }), twice as deep as the arc should be. The arc's depth grows with the
//    distance between p and q to the power 0.4 (a gentler square root),
//    up to `maxDepth` for the whole chromosome. Why not in proportion:
//    most events are small next to a chromosome (a 500 kb deletion is
//    0.4% of chr9), so their arcs would be flat lines. 0.004^0.4 ≈ 0.11
//    gives them a visible hump, and a long event still reaches deeper.
// ─────────────────────────────────────────────────────────────────
export function circleControl(angleA, angleB, r) {
  let delta = Math.abs(angleA - angleB);
  let mid = (angleA + angleB) / 2;
  if (delta > Math.PI) {                                      // the short way round passes 0
    delta = 2 * Math.PI - delta;
    mid += Math.PI;
  }
  return polar(mid, r * 0.8 * (1 - delta / Math.PI));
}

export function lineControl(p, q, { lineWidth, maxDepth }, { up = false } = {}) {
  // zoomed in, an event can be far wider than the line: no deeper than maxDepth
  const share = Math.min(1, Math.abs(q[0] - p[0]) / lineWidth);
  const depth = Math.max(12, share ** 0.4 * maxDepth);
  const x = (p[0] + q[0]) / 2;
  return up ? [x, Math.min(p[1], q[1]) - 2 * depth] : [x, Math.max(p[1], q[1]) + 2 * depth];
}

// The SVG path text for p → (via c) → q
const xy = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
export const curvePath = (p, c, q) => `M${xy(p)}Q${xy(c)} ${xy(q)}`;

// ── Two unrolled chromosomes, one above the other ──────────────────
//  A translocation between them runs from the top line down to the
//  bottom one as a CUBIC curve (two control points, SVG's "C"): it
//  leaves the top line straight down and arrives at the bottom line
//  straight down, an S-bend when the two ends aren't lined up.
//
//      top line   ───────●──────────
//                        │╲
//                         ╲╲
//                           ╲│
//      bottom     ──────────●───────
//
//  Before it's flat it's a circle chord, a quadratic. A quadratic is a
//  cubic too: its two controls sit 2/3 of the way from each end to the
//  quadratic's one control. So the animation can slide the cubic's
//  controls from there to their flat places, and t = 0 is exactly the
//  circle's curve.
export const quadAsCubic = (p, c, q) => [lerpPoint(p, c, 2 / 3), lerpPoint(q, c, 2 / 3)];
export const cubicControls = (p, q) => {
  const midY = (p[1] + q[1]) / 2;
  return [[p[0], midY], [q[0], midY]];
};
export const cubicPath = (p, c1, c2, q) => `M${xy(p)}C${xy(c1)} ${xy(c2)} ${xy(q)}`;


// ─────────────────────────────────────────────────────────────────
//  5. A band of the ideogram as an outline (for any t)
// ─────────────────────────────────────────────────────────────────
//
//  from, to    genomic positions
//  inner/outer offsets of its two edges (see COORDINATES above)
//  place       an unroller() result
//
//  A band is drawn as a polygon: along the outer edge, then back along
//  the inner edge. Long bands get more points so they stay curved on
//  the circle (one point per ~`step` of the chromosome).
// ─────────────────────────────────────────────────────────────────
export function bandPath(place, from, to, inner, outer, length, step = 1 / 120) {
  const n = Math.max(2, Math.ceil(((to - from) / length) / step) + 1);
  const outerEdge = [];
  const innerEdge = [];
  for (let i = 0; i < n; i += 1) {
    const pos = from + ((to - from) * i) / (n - 1);
    outerEdge.push(place(pos, outer));
    innerEdge.push(place(pos, inner));
  }
  const points = [...outerEdge, ...innerEdge.reverse()];
  return `M${points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L")}Z`;
}


// ─────────────────────────────────────────────────────────────────
//  6. A zoomed view: kept on the chromosome, and at least MIN_VIEW_BP
// ─────────────────────────────────────────────────────────────────
//
//  [a, b] in either order → [lo, hi], whole bases, inside [0, length].
//  A view narrower than MIN_VIEW_BP widens around its centre (a tiny
//  drag would otherwise zoom to a single base).
// ─────────────────────────────────────────────────────────────────
export const MIN_VIEW_BP = 2_000;

export function clampView([a, b], length) {
  let lo = Math.max(0, Math.min(a, b));
  let hi = Math.min(length, Math.max(a, b));
  if (hi - lo < MIN_VIEW_BP) {
    const centre = (lo + hi) / 2;
    lo = Math.max(0, centre - MIN_VIEW_BP / 2);
    hi = Math.min(length, lo + MIN_VIEW_BP);
    lo = Math.max(0, hi - MIN_VIEW_BP);
  }
  return [Math.round(lo), Math.round(hi)];
}

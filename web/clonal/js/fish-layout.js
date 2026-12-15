// ═════════════════════════════════════════════════════════════════
//  fish-layout.js · A tree + CCFs + days → where each clone's band is
// ═════════════════════════════════════════════════════════════════
//
//  A fish plot is a stack of bands. This file works out, for every
//  clone and every COLUMN (a point in time), the band's bottom and top
//  edge as shares of the plot's height (0 = bottom, 1 = top). Drawing
//  them (D3, curves) is the next branch; here it's only numbers, so
//  every rule can be tested in Node.
//
//    columns:  lead      day 0        day 180      day 420
//              (nose)    S1           S2           S3
//
//    clone 0   0.5–0.5   0.025–0.975  0.01–0.99    0.02–0.98
//    clone 1   0.5–0.5   0.15–0.85    0.30–0.70    0.10–0.90
//    …
//
//  THE RULES (decided 2026-12-10, docs/plans/clonal-fish.md §6)
//    • Nesting, CENTRED: root fills the height; each clone's children sit
//      in the middle of its band, siblings stacked from that centre.
//    • A band's height is PhyClone's ccf: a share of cancer cells, or of
//      all cells sampled when PyClone-VI had no purity (clonal-data.js
//      ccfBasis). Either way a clone's descendants are inside it.
//    • Rounding can make children add up to a little more than their
//      parent (0.70 + 0.31 > 1.00). They're shrunk to fit, and NOTED.
//      The numbers in the readout stay PhyClone's own.
//    • A clone at 0 has a band of height 0: no cut-off of ours.
//    • Columns are DAYS. Samples on the same day become one column, at
//      the mean of their CCFs. A sample with no day can't be placed and
//      is listed; if no sample has a day, they're evenly spaced instead.
//    • A LEAD column comes first, every band 0 high at the centre: the
//      fish's nose, so even one sample shows who grew out of whom.
//    • Clone ORDER: the tree, depth first, founder first (children by
//      number). The drawing paints in this order, so children land on
//      top of their parent, and colours follow it.
//
//  PURE: no page, no D3. Tested by  node --test web/clonal/test/
// ═════════════════════════════════════════════════════════════════

const ROOT = "root";

// A child may exceed its parent by this much before we call it a
// misfit worth noting (PhyClone rounds to 2 decimals)
const ROUNDING = 1e-9;


// ─────────────────────────────────────────────────────────────────
//  1. The tree: children of each clone, and the drawing order
// ─────────────────────────────────────────────────────────────────

// { root: ["0"], "0": ["1", "2"], "1": [], "2": [] }, children in number order
export function childrenOf(parent) {
  const children = { [ROOT]: [] };
  for (const clone of Object.keys(parent)) children[clone] = [];
  for (const [clone, up] of Object.entries(parent)) {
    if (!(up in children)) throw new Error(`Clone ${clone}'s parent ${up} isn't in the tree`);
    children[up].push(clone);
  }
  for (const list of Object.values(children)) list.sort((a, b) => Number(a) - Number(b));
  return children;
}

// Depth first from root, founder first:  ["0", "1", "3", "2"]
// (like reading an outline: a heading, then everything under it, then the next heading)
export function cloneOrder(parent) {
  const children = childrenOf(parent);
  const order = [];
  const visit = (clone) => {
    for (const child of children[clone]) {
      order.push(child);
      visit(child);
    }
  };
  visit(ROOT);
  return order;
}


// ─────────────────────────────────────────────────────────────────
//  2. Samples → columns in time
// ─────────────────────────────────────────────────────────────────
//
//  samples   [{ sample: "S1", day: 0 }, { sample: "S2", day: null }, …]
//
//  Returns
//    columns       [{ day, samples: ["S1"] }, …] sorted by day
//    notPlaced     samples with no day (when others have one)
//    evenlySpaced  true when NO sample has a day: then day = 0, 1, 2…
//                  in the order given, and the axis must say so
// ─────────────────────────────────────────────────────────────────
export function timeColumns(samples) {
  const hasDay = (s) => typeof s.day === "number" && Number.isFinite(s.day);
  const dated = samples.filter(hasDay);

  // ── no days at all: keep the given order, evenly spaced ─────────
  if (!dated.length) {
    return {
      columns: samples.map((s, i) => ({ day: i, samples: [s.sample] })),
      notPlaced: [],
      evenlySpaced: true,
    };
  }

  // ── group by day (like split(samples, samples$day)) ─────────────
  const byDay = new Map();
  for (const s of dated) {
    if (!byDay.has(s.day)) byDay.set(s.day, []);
    byDay.get(s.day).push(s.sample);
  }
  return {
    columns: [...byDay].sort((a, b) => a[0] - b[0]).map(([day, ids]) => ({ day, samples: ids })),
    notPlaced: samples.filter((s) => !hasDay(s)).map((s) => s.sample),
    evenlySpaced: false,
  };
}


// ─────────────────────────────────────────────────────────────────
//  3. One column: nest the bands, centred
// ─────────────────────────────────────────────────────────────────
//
//  width     { clone: ccf } for this column (root's is 1)
//
//  Walks down from root. Each clone's band is [lo, hi]; its children,
//  together `total` high, are centred in it and stacked upward:
//
//        hi ┬───────────────┐
//           │   child 2     │  ← stacked from the centre
//           │   child 1     │
//        lo ┴───────────────┘
//
//  Returns { bands: { clone: [lo, hi] }, fitted: [{ parent, total, room }] }
// ─────────────────────────────────────────────────────────────────
export function nestColumn(children, width) {
  const bands = { [ROOT]: [0, 1] };
  const fitted = [];

  const place = (clone) => {
    const [lo, hi] = bands[clone];
    const room = hi - lo;
    const kids = children[clone];
    if (!kids.length) return;

    // ── a. how tall the children are; shrink them if they don't fit ─
    let heights = kids.map((k) => Math.max(0, width[k] ?? 0));
    const total = heights.reduce((a, b) => a + b, 0);
    if (total > room + ROUNDING) {
      fitted.push({ parent: clone, total, room });
      heights = heights.map((h) => (h * room) / total);
    }

    // ── b. centre them in the parent, stack from the bottom up ──────
    const used = heights.reduce((a, b) => a + b, 0);
    let at = (lo + hi) / 2 - used / 2;
    kids.forEach((kid, i) => {
      bands[kid] = [at, at + heights[i]];
      at += heights[i];
      place(kid);
    });
  };

  place(ROOT);
  return { bands, fitted };
}


// ─────────────────────────────────────────────────────────────────
//  4. The whole fish
// ─────────────────────────────────────────────────────────────────
//
//  tree      one subject from trees.json:  { parent, ccf: { sample: { clone: ccf } } }
//  samples   [{ sample, day }] — the subject's samples, with day from cohort.json
//
//  Returns
//    columns   [{ lead: true }, { day, samples }, …]
//    children  { clone: [its children] }, for fishPaths
//    clones    [{ clone, parent, order, ccf: [per column], y0: [per column], y1: [per column] }]
//              in drawing order; y0 = bottom edge, y1 = top edge (0–1)
//    notPlaced, evenlySpaced    from timeColumns
//    fitted    [{ day, parent, total, room }]: where children were shrunk to fit
//    founders  how many clones sit directly under root
// ─────────────────────────────────────────────────────────────────
export function fishLayout(tree, samples) {
  const children = childrenOf(tree.parent);
  const order = cloneOrder(tree.parent);
  const time = timeColumns(samples);

  // ── a. each column's CCF: the mean over its samples ─────────────
  //      (one sample: just its own numbers)
  const widths = time.columns.map(({ samples: ids }) => {
    const width = {};
    for (const clone of order) {
      const values = ids.map((id) => tree.ccf[id]?.[clone]).filter((v) => typeof v === "number");
      width[clone] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    }
    return width;
  });

  // ── b. nest every column ────────────────────────────────────────
  const fitted = [];
  const nested = widths.map((width, i) => {
    const { bands, fitted: f } = nestColumn(children, width);
    fitted.push(...f.map((x) => ({ day: time.columns[i].day, ...x })));
    return bands;
  });

  // ── c. the lead column: every band 0 high, at the middle ────────
  const LEAD = 0.5;
  const clones = order.map((clone, i) => ({
    clone,
    parent: tree.parent[clone],
    order: i,
    ccf: [null, ...widths.map((w) => w[clone])],
    y0: [LEAD, ...nested.map((b) => b[clone][0])],
    y1: [LEAD, ...nested.map((b) => b[clone][1])],
  }));

  return {
    columns: [{ lead: true }, ...time.columns],
    children,
    clones,
    notPlaced: time.notPlaced,
    evenlySpaced: time.evenlySpaced,
    fitted,
    founders: children[ROOT].length,
  };
}


// ═════════════════════════════════════════════════════════════════
//  5. Between the columns: smooth, and never crossing
// ═════════════════════════════════════════════════════════════════
//
//  We only know each clone's size AT a column. A smooth curve through
//  each EDGE separately could let a child's edge cross its parent's,
//  or two siblings overlap, between columns. So instead we:
//
//    1. smooth each clone's HEIGHT (its CCF) between the columns, with
//       a curve that never overshoots (Steffen's method: the same one as
//       D3's curveMonotoneX), and
//    2. nest the bands again at every small step, with nestColumn.
//
//  Every step is then nested and centred by construction, exactly like
//  a column. The page joins the steps with straight lines; at ~24 steps
//  between columns they look like a curve.
// ─────────────────────────────────────────────────────────────────

// The slope at each point for a smooth curve through (xs, ys) that
// never goes above or below the values either side of it.
//   Steffen, M. (1990). A simple method for monotonic interpolation in
//   one dimension. Astronomy and Astrophysics 239, 443.
export function monotoneSlopes(xs, ys) {
  const n = xs.length;
  if (n < 2) return ys.map(() => 0);
  const h = [];                                         // gap widths
  const s = [];                                         // straight-line slope of each gap
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    s.push(h[i] ? (ys[i + 1] - ys[i]) / h[i] : 0);
  }
  const m = new Array(n);
  m[0] = s[0];                                          // the ends: the gap's own slope
  m[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) {
    // flat at a peak or a dip (the slopes either side disagree)…
    if (s[i - 1] * s[i] <= 0) {
      m[i] = 0;
      continue;
    }
    // …otherwise a blend of the two, capped so the curve can't overshoot
    const p = (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i]);
    m[i] = Math.sign(s[i]) * Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), 0.5 * Math.abs(p));
  }
  return m;
}

// The curve's value at x, between points i and i + 1 (a cubic Hermite piece)
function hermite(x0, x1, y0, y1, m0, m1, x) {
  const h = x1 - x0;
  if (h === 0) return y0;
  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0
    + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}

// ─────────────────────────────────────────────────────────────────
//  fishPaths: the fish as points to draw
//
//  fish    fishLayout()'s result
//  xs      the x (px) of each column, the lead first
//  steps   points per gap between columns
//
//  Returns { clone: [{ x, y0, y1 }, …] }: join each clone's points with
//  straight lines (d3.area with curveLinear).
// ─────────────────────────────────────────────────────────────────
export function fishPaths(fish, xs, steps = 24) {
  // ── a. each clone's smoothed height function; the lead column is 0 ─
  const height = {};
  for (const clone of fish.clones) {
    const ys = clone.ccf.map((v) => v ?? 0);
    const slopes = monotoneSlopes(xs, ys);
    height[clone.clone] = (i, x) => Math.max(0, hermite(xs[i], xs[i + 1], ys[i], ys[i + 1], slopes[i], slopes[i + 1], x));
  }

  // ── b. the points along x: every column, and `steps` between ────
  const points = [{ i: 0, x: xs[0] }];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let k = 1; k <= steps; k++) points.push({ i, x: xs[i] + ((xs[i + 1] - xs[i]) * k) / steps });
  }

  // ── c. nest at every point ──────────────────────────────────────
  const paths = Object.fromEntries(fish.clones.map((c) => [c.clone, []]));
  for (const { i, x } of points) {
    const width = {};
    for (const clone of fish.clones) {
      width[clone.clone] = xs.length > 1 ? height[clone.clone](Math.min(i, xs.length - 2), x) : (clone.ccf[0] ?? 0);
    }
    const { bands } = nestColumn(fish.children, width);
    for (const clone of fish.clones) {
      const [y0, y1] = bands[clone.clone];
      paths[clone.clone].push({ x, y0, y1 });
    }
  }
  return paths;
}

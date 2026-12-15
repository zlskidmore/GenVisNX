// ═════════════════════════════════════════════════════════════════
//  track-layout.js · The maths behind the chromosome track
// ═════════════════════════════════════════════════════════════════
//
//  PURE functions only (no D3, no page), so they can be tested in Node:
//      node --test web/cn-portal/test/
//
//  The drawing lives in chrom-track.js. This file answers:
//    • how far has the ideogram turned into genes?      geneness()
//    • which genes overlap the window?                   visibleGenes()
//    • which row does each gene go in, without overlaps? packGenes()
//    • is a brushed window allowed?                      clampWindow()
//    • where does a dragged (panned) window land?        shiftWindow()
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. geneness: 0 = all ideogram, 1 = all genes
// ─────────────────────────────────────────────────────────────────
//
//  It depends only on how many bp are on screen, so it changes smoothly
//  while a zoom animates, and the morph happens on its own:
//
//      window   ≥ 30 Mb      30 → 8 Mb             ≤ 8 Mb
//      geneness   0      rises (log scale)           1
//               bands       bands ⇢ genes          genes
//
//  A LOG scale, because zooming is multiplicative: 30 → 15 Mb feels like
//  the same step as 16 → 8 Mb.
// ─────────────────────────────────────────────────────────────────
export const MORPH_START_BP = 30e6;
export const MORPH_END_BP = 8e6;

// How far the track has turned from bands into genes, 0 to 1, for a
// window spanBp wide:
//     geneness(50e6) → 0       (wider than 30 Mb: all bands)
//     geneness(15e6) → 0.52    (15 Mb sits about halfway, on a log scale)
//     geneness(2e6)  → 1       (narrower than 8 Mb: all genes)
// t is that position on the log scale; Math.max/min keep it in 0…1.
export function geneness(spanBp) {
  const t = (Math.log(MORPH_START_BP) - Math.log(spanBp)) /
            (Math.log(MORPH_START_BP) - Math.log(MORPH_END_BP));
  return Math.max(0, Math.min(1, t));
}


// ─────────────────────────────────────────────────────────────────
//  2. The genes overlapping [lo, hi)  (chromosome coordinates)
// ─────────────────────────────────────────────────────────────────
//  genes: { start: [...], end: [...], ... } sorted by start.
//  A long gene can start far left of the window and still reach into
//  it, so we check every gene that starts before hi. (A chromosome has
//  a few thousand genes: a plain loop is quick enough every frame.)
export function visibleGenes(genes, lo, hi) {
  const out = [];
  if (!genes) return out;
  for (let i = 0; i < genes.start.length && genes.start[i] < hi; i++) {
    if (genes.end[i] > lo) out.push(i);
  }
  return out;
}


// ─────────────────────────────────────────────────────────────────
//  3. Packing genes into rows
// ─────────────────────────────────────────────────────────────────
//
//  Each item is { key, x0, x1, priority } in PIXELS, where x1 already
//  includes room for the gene's label. Rows fill left to right; a gene
//  goes in the first row where it doesn't touch the previous one:
//
//      row 0   ▬▬▬ ALPHA    ▬▬▬▬▬▬ GAMMA
//      row 1      ▬▬▬▬ BETA        ▬ DELTA
//
//  Higher-priority items are placed first (protein-coding before
//  lncRNA), so when rows run out it's the less important genes that
//  are left out. Returns { rows: Map(key → row), hidden: count }.
// ─────────────────────────────────────────────────────────────────
export function packGenes(items, maxRows, gap = 6) {
  const rows = new Map();
  let hidden = 0;

  // place by priority (high first), then left to right
  const order = [...items].sort((a, b) => b.priority - a.priority || a.x0 - b.x0);

  // for each row, the pixel extents already taken there
  const taken = Array.from({ length: maxRows }, () => []);
  const fits = (row, item) =>
    taken[row].every(([a, b]) => item.x1 + gap <= a || item.x0 >= b + gap);

  for (const item of order) {
    let placed = false;
    for (let r = 0; r < maxRows && !placed; r++) {
      if (fits(r, item)) {
        taken[r].push([item.x0, item.x1]);
        rows.set(item.key, r);
        placed = true;
      }
    }
    if (!placed) hidden += 1;
  }
  return { rows, hidden };
}


// ─────────────────────────────────────────────────────────────────
//  4. A brushed window → a window the page accepts
// ─────────────────────────────────────────────────────────────────
//  • inside the chromosome
//  • at least `minBp` wide (a tiny drag widens around its centre)
//  • whole base pairs
export const MIN_WINDOW_BP = 20_000;

export function clampWindow([a, b], length, minBp = MIN_WINDOW_BP) {
  let lo = Math.max(0, Math.min(a, b));
  let hi = Math.min(length, Math.max(a, b));
  if (hi - lo < minBp) {
    const centre = (lo + hi) / 2;
    lo = Math.max(0, centre - minBp / 2);
    hi = Math.min(length, lo + minBp);
    lo = Math.max(0, hi - minBp);
  }
  return [Math.round(lo), Math.round(hi)];
}


// ─────────────────────────────────────────────────────────────────
//  5. A panned window: the same width, slid along the chromosome
// ─────────────────────────────────────────────────────────────────
//
//      before      [=====]
//      by +300        →  [=====]
//      at the end              [=====]|   stops, never shrinks
//
//  Dragging the plot to the RIGHT shows what's to the LEFT, so the
//  caller passes a negative `by` for a rightward drag.
export function shiftWindow([lo, hi], by, length) {
  const width = hi - lo;
  const start = Math.max(0, Math.min(length - width, lo + by));   // keep it on the chromosome
  return [Math.round(start), Math.round(start + width)];
}

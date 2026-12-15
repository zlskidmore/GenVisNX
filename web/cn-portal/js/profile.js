// ═════════════════════════════════════════════════════════════════
//  profile.js · Turning exact intervals into one value per pixel
// ═════════════════════════════════════════════════════════════════
//
//  THE PROBLEM
//    At genome scale the plot is ~1,200 px wide for ~3,100 Mb, so one
//    pixel holds ~2.5 Mb. A 100 kb focal deletion is 1/25th of a pixel.
//    Drawn naively it would be anti-aliased into a faint smudge, or
//    disappear completely.
//
//  THE FIX: keep the MAXIMUM per pixel column
//    For every pixel column, record the highest gain count and the
//    highest loss count of any interval that touches that column. A
//    narrow peak then always gets at least one full pixel at its true
//    height. When you zoom in, each interval spans many pixels and the
//    picture becomes exact.
//
//        exact:     ▁▁▁▁▁▁█▁▁▁▁▁▁       (one tall, very narrow interval)
//        per-pixel: ▁▁▁█▁▁▁              (still there, one pixel wide)
//
//  Pure JavaScript, no D3, so it can be tested in Node.
// ═════════════════════════════════════════════════════════════════

/**
 * @param cols   one chromosome's recurrence: { start, end, gain, loss, loh } arrays
 *               (loh may be missing, in a file made before CN-LOH: all 0)
 * @param toPx   function: chromosome position → pixel x (may include an offset)
 * @param pxMin  left edge of the region to fill (pixels)
 * @param pxMax  right edge (pixels)
 * @returns { x0, gain, loss, loh }   (Float64Arrays)
 *          gain[i] = highest gain count in pixel column x0 + i, and so on
 */
export function reduceToPixels(cols, toPx, pxMin, pxMax) {
  // ── 1. One slot per whole pixel column ─────────────────────────
  const x0 = Math.floor(pxMin);
  const x1 = Math.ceil(pxMax);
  const width = Math.max(0, x1 - x0);
  const gain = new Float64Array(width);   // starts filled with 0
  const loss = new Float64Array(width);
  const loh = new Float64Array(width);

  if (!cols) return { x0, gain, loss, loh };

  // ── 2. Spread each interval over the columns it touches ────────
  //   The intervals never overlap each other, so in total this visits
  //   about (number of intervals + number of columns) slots, even
  //   when zoomed far in.
  for (let i = 0; i < cols.start.length; i++) {
    const a = toPx(cols.start[i]);
    const b = toPx(cols.end[i]);
    if (b <= x0 || a >= x1) continue;          // off-screen

    // first and last column; always at least one, however narrow
    const first = Math.max(x0, Math.floor(a));
    const last = Math.min(x1, Math.max(Math.floor(a) + 1, Math.ceil(b)));

    for (let col = first; col < last; col++) {
      const k = col - x0;
      if (cols.gain[i] > gain[k]) gain[k] = cols.gain[i];
      if (cols.loss[i] > loss[k]) loss[k] = cols.loss[i];
      if (cols.loh?.[i] > loh[k]) loh[k] = cols.loh[i];
    }
  }

  return { x0, gain, loss, loh };
}

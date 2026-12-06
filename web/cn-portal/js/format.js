// ═════════════════════════════════════════════════════════════════
//  format.js · How the CN page writes positions and shares
// ═════════════════════════════════════════════════════════════════
//
//  Five files used to define their own mb() and two their own pct(),
//  with small differences (one dropped the thousands comma, one used
//  1 decimal place). Now there's one of each, and the number of decimal
//  places is an argument.
//
//  Plain JavaScript (no D3), so the Node tests can import it.
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  Base pairs → megabases, as text, without the unit
// ─────────────────────────────────────────────────────────────────
//
//    mb(140123456)      → "140.12"
//    mb(140123456, 1)   → "140.1"
//    mb(140123456, 3)   → "140.123"
//
//  The caller writes " Mb" itself, because a range only needs the
//  unit once: `${mb(a)}–${mb(b)} Mb`.
//  toLocaleString gives the comma for 1,000 Mb and up (which no human
//  chromosome reaches, but a plant genome might).
// ─────────────────────────────────────────────────────────────────
export function mb(bp, digits = 2) {
  return (bp / 1e6).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}


// ─────────────────────────────────────────────────────────────────
//  A fraction → a whole-number percentage
// ─────────────────────────────────────────────────────────────────
//
//    pct(0.183) → "18%"
//    pct(NaN)   → "–"     (0 of 0: a cohort with no profiled samples)
// ─────────────────────────────────────────────────────────────────
export function pct(fraction) {
  return Number.isFinite(fraction) ? `${Math.round(fraction * 100)}%` : "–";
}

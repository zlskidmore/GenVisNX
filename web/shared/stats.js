// ═════════════════════════════════════════════════════════════════
//  stats.js · Small number helpers more than one page needs
// ═════════════════════════════════════════════════════════════════
//
//  Pure functions: no page, no D3, so the Node tests can use them.
//
//  USE IT
//      import { clamp01, quantile } from "../../shared/stats.js";
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  quantile: R's quantile(x, p), type 7 (R's default)
// ─────────────────────────────────────────────────────────────────
//
//  sorted   the numbers, ALREADY sorted small to large
//  p        0 to 1: 0.5 is the median, 0.25 the lower quartile
//
//  Find the place (n − 1) × p in the list; if it falls between two
//  values, go that far along the line between them. No numbers → NaN.
//
//      quantile([1, 2, 3, 4], 0.5)    → 2.5
// ─────────────────────────────────────────────────────────────────
export function quantile(sorted, p) {
  if (!sorted.length) return NaN;
  const at = (sorted.length - 1) * p;
  const below = Math.floor(at);
  const above = Math.min(below + 1, sorted.length - 1);
  return sorted[below] + (sorted[above] - sorted[below]) * (at - below);
}


// ─────────────────────────────────────────────────────────────────
//  clamp01: keep a number between 0 and 1
// ─────────────────────────────────────────────────────────────────
//      clamp01(-0.2) → 0     clamp01(0.4) → 0.4     clamp01(3) → 1
//  (R: pmin(pmax(v, 0), 1))
export const clamp01 = (v) => Math.max(0, Math.min(1, v));

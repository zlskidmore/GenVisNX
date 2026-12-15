// ═════════════════════════════════════════════════════════════════
//  words.js · Statistics as short text, for the tooltips and the table
// ═════════════════════════════════════════════════════════════════

// 0.0003439 → "0.0003",  0.0346 → "0.035",  0.738 → "0.74",  1e-9 → "1e-9"
export function pText(p) {
  if (p >= 0.1) return p.toFixed(2);
  if (p >= 0.0001) return String(Number(p.toPrecision(p >= 0.01 ? 2 : 1)));
  return p.toExponential(0);
}

// Odds ratios have two special values: 0 (never together) and ∞ (one
// never without the other)
export function oddsText(odds) {
  if (Number.isNaN(odds)) return "–";
  if (odds === Infinity) return "∞";
  return odds === 0 ? "0" : odds.toPrecision(2);
}

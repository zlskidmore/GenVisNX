// ═════════════════════════════════════════════════════════════════
//  fisher.js · Is an overlap bigger or smaller than luck would give?
// ═════════════════════════════════════════════════════════════════
//
//  Two functions, both doing exactly what R does:
//
//      fisherExact(58, 18, 0, 160).p   =   fisher.test(matrix(c(0, 58, 18, 84), 2))$p.value
//      adjustBH(p)                     =   p.adjust(p, method = "BH")
//
//  PURE. Tested by  node --test web/mutation-network/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Fisher's exact test, two-sided
// ─────────────────────────────────────────────────────────────────
//
//  nA, nB    samples with gene A mutated, with gene B mutated
//  both      samples with both
//  n         all samples
//
//                      B mutated     B not
//      A mutated       both          nA − both
//      A not           nB − both     the rest
//
//  THE IDEA. Keep nA and nB fixed, and deal B's mutations out to the
//  samples at random, like cards. Every possible overlap then has a
//  known probability (the hypergeometric distribution; dhyper in R):
//
//      overlap k:     0     1     2     3     4   …
//      probability:  .0003 .003  .015  .046  .10  …
//
//  The p-value adds up the probabilities of every overlap at least as
//  UNLIKELY as the one we saw, on either side.
//
//  Returns { p, odds }. odds is the odds ratio: above 1, the genes
//  overlap more than chance; below 1, less. 0 = never together;
//  Infinity = one never occurs without the other.
// ─────────────────────────────────────────────────────────────────
export function fisherExact(nA, nB, both, n) {
  const logFactorial = logFactorials(n);
  const logChoose = (m, k) => logFactorial[m] - logFactorial[k] - logFactorial[m - k];

  // P(overlap = k). Logs, because 160! is too big for a computer number.
  const probability = (k) =>
    Math.exp(logChoose(nA, k) + logChoose(n - nA, nB - k) - logChoose(n, nB));

  const smallest = Math.max(0, nA + nB - n);          // more A + B than samples: they MUST overlap
  const largest = Math.min(nA, nB);
  // a hair of slack, so an equally unlikely overlap isn't lost to rounding (R does this too)
  const limit = probability(both) * (1 + 1e-7);

  let p = 0;
  for (let k = smallest; k <= largest; k++) {
    if (probability(k) <= limit) p += probability(k);
  }

  const odds = (both * (n - nA - nB + both)) / ((nA - both) * (nB - both));
  return { p: Math.min(1, p), odds };
}

// log(0!), log(1!), … log(n!): worked out once, then kept
const known = [0];
function logFactorials(n) {
  for (let i = known.length; i <= n; i++) known.push(known[i - 1] + Math.log(i));
  return known;
}


// ─────────────────────────────────────────────────────────────────
//  2. Benjamini–Hochberg: correcting for asking many questions
// ─────────────────────────────────────────────────────────────────
//
//  Test 400 pairs of unrelated genes and about 20 will have p < 0.05
//  by luck. The corrected value (FDR) answers a better question: "if I
//  believe this pair and every stronger one, what share are flukes?"
//
//      rank the p-values, smallest first:   p₁ ≤ p₂ ≤ … ≤ pₘ
//      FDRᵢ = pᵢ × m ÷ i                    (m = how many tests)
//      then, from the bottom up, no pair may score worse than a
//      weaker one below it
//
//  Returns the FDRs in the order the p-values came.
// ─────────────────────────────────────────────────────────────────
export function adjustBH(pValues) {
  const m = pValues.length;
  const order = pValues.map((p, i) => i).sort((i, j) => pValues[i] - pValues[j]);
  const adjusted = new Array(m);
  let best = 1;
  for (let rank = m; rank >= 1; rank--) {             // from the weakest up
    const i = order[rank - 1];
    best = Math.min(best, (pValues[i] * m) / rank);
    adjusted[i] = best;
  }
  return adjusted;
}

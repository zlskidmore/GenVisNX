// ═════════════════════════════════════════════════════════════════
//  kinds.js · The two things the Copy number page can show
// ═════════════════════════════════════════════════════════════════
//
//  A switch above the plot picks ONE at a time (#view=loh):
//
//    cn    Gains & losses   gains above zero, losses below
//    loh   CN-LOH           copy-neutral loss of heterozygosity, above
//                           zero; nothing below
//
//  CN-LOH: the normal number of copies (2), but both from ONE parent:
//  the caller's minor copy number is 0. A loss you can't see in depth,
//  only in allele balance, so it needs a caller that reports a minor
//  copy number (DRAGEN does; CNVkit only when given SNPs). The engine
//  marks those segments with direction "loh" (cn_records.py).
//
//  Every panel asks this file, instead of saying "gain" and "loss"
//  itself, which directions are in play and what to call them.
// ═════════════════════════════════════════════════════════════════

export const KINDS = {
  //       above zero   below zero   the switch's words
  cn:  { up: "gain", down: "loss", label: "Gains & losses" },
  loh: { up: "loh",  down: null,   label: "CN-LOH" },
};

// The directions a kind shows, losses first (the samples panel's order)
export const directionsOf = (kind) => (kind === "loh" ? ["loh"] : ["loss", "gain"]);

// Words for a direction: in a sentence, as a heading, and plural
export const WORD = { gain: "gain", loss: "loss", loh: "CN-LOH" };
export const TITLE = { gain: "Gain", loss: "Loss", loh: "CN-LOH" };
export const PLURAL = { gain: "gains", loss: "losses", loh: "CN-LOH" };

// Can this caller show CN-LOH? Only if it gave minor copy numbers.
//   (Older data files don't say; they had no CN-LOH, so: no.)
export const hasLoh = (caller) => Boolean(caller?.has_minor_cn);

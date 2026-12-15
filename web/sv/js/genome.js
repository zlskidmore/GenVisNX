// ═════════════════════════════════════════════════════════════════
//  genome.js · The chromosomes around the circle, and their lengths
// ═════════════════════════════════════════════════════════════════
//
//  The circle needs every chromosome's LENGTH before any data is read,
//  so a chromosome with no events still gets its slice of the ring
//  (an empty slice is a finding too). GRCh38's lengths are fixed, so
//  they live here rather than in a file to fetch.
//
//  The VCF's own ##contig lines could say the same thing; we read them
//  only to CHECK (sv-vcf.js reports a contig whose length disagrees),
//  because a VCF made against another build would quietly misplace
//  every breakpoint.
//
//  PURE: no page, no fetch. Tested by  node --test web/sv/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. GRCh38, in the order they go round the circle (clockwise from
//     the top): 1 … 22, then X, then Y
// ─────────────────────────────────────────────────────────────────
export const GRCH38 = [
  ["chr1", 248956422], ["chr2", 242193529], ["chr3", 198295559], ["chr4", 190214555],
  ["chr5", 181538259], ["chr6", 170805979], ["chr7", 159345973], ["chr8", 145138636],
  ["chr9", 138394717], ["chr10", 133797422], ["chr11", 135086622], ["chr12", 133275309],
  ["chr13", 114364328], ["chr14", 107043718], ["chr15", 101991189], ["chr16", 90338345],
  ["chr17", 83257441], ["chr18", 80373285], ["chr19", 58617616], ["chr20", 64444167],
  ["chr21", 46709983], ["chr22", 50818468], ["chrX", 156040895], ["chrY", 57227415],
].map(([name, length]) => ({ name, length }));

// name → { name, length }, for quick lookups
export const CHROM_BY_NAME = new Map(GRCH38.map((c) => [c.name, c]));

// name → its place in the order (chr1 → 0 … chrY → 23)
export const CHROM_INDEX = new Map(GRCH38.map((c, i) => [c.name, i]));


// ─────────────────────────────────────────────────────────────────
//  2. One spelling for every chromosome name
// ─────────────────────────────────────────────────────────────────
//
//  "9", "chr9" and "CHR9" are the same chromosome; Ensembl-style VCFs
//  leave off the "chr". Everything inside the page uses "chr9".
//  Returns null for anything that isn't one of the 24 (chrM, alt
//  contigs, decoys): those can't be placed on the circle.
// ─────────────────────────────────────────────────────────────────
export function normalizeChrom(raw) {
  const bare = String(raw).replace(/^chr/i, "");
  const name = `chr${bare === "x" ? "X" : bare === "y" ? "Y" : bare}`;
  return CHROM_BY_NAME.has(name) ? name : null;
}

// "chr9" → "9": the short label drawn on the ring (shared/genome-names.js;
// passed on from here, where the SV files import it)
export { shortName } from "../../shared/genome-names.js";

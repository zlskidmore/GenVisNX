// ═════════════════════════════════════════════════════════════════
//  genome-names.js · Chromosome and gene names, as the pages show them
// ═════════════════════════════════════════════════════════════════
//
//  Only names, nothing about where things are. For a chromosome's
//  length and order, see sv/js/genome.js; for one gene's exons,
//  mutation/js/gene-model.js.
//
//  USE IT
//      import { isUnnamed, shortName } from "../../shared/genome-names.js";
// ═════════════════════════════════════════════════════════════════


// "chr9" → "9": the short label on an axis or a ring
export const shortName = (chrom) => chrom.replace(/^chr/, "");


// A gene with no symbol. Many lncRNAs have none, so GENCODE (and so
// the GTF) repeats the gene ID in the name column: "ENSG00000272842".
// The gene tracks draw those WITHOUT a label and place them last, so
// named genes get the room.
export const isUnnamed = (name) => /^ENSG\d/.test(name);

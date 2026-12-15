// ═════════════════════════════════════════════════════════════════
//  lollipop.test.mjs · The lollipop plot's pure parts
//
//  Run:   node --test web/mutation/test/
//
//    1. gene-model.js     coordinates, exon pieces, the compressed axis
//    2. consequence.js    the "not protein-changing" groups
//    3. vcf.js            VAF from AD; non-coding calls are kept
//    4. lollipop-data.js  variants → sites
//
//  The drawing itself is checked in the browser.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MIN_VIEW, buildAxis, clampView, exonParts, geneFromTable, regionOf, variantStart, viewFromText, viewToText,
} from "../js/gene-model.js";
import { otherGroup } from "../js/consequence.js";
import { alleleFraction, parseVcf } from "../js/vcf.js";
import { buildLollipop, shortProtein, variantsInRegion } from "../js/lollipop-data.js";


// ─────────────────────────────────────────────────────────────────
//  A toy gene on the − strand, zero-based half-open, like the files:
//
//      100      200   300      400  500      600
//       [ exon A )─────[ exon B )────[ exon C )
//                 cds [150 ─────────────── 550)
//
//  On the − strand exon C is exon 1 (the 5′ end is on the right).
// ─────────────────────────────────────────────────────────────────
const table = {
  id: ["G1"], name: ["TOY"], type: ["protein_coding"], strand: ["-"],
  start: [100], end: [600], transcript: ["T1"],
  exons: [[500, 600, 100, 200, 300, 400]],       // stored in any order: sorted on read
  cds: [[150, 550]],
};
const toy = geneFromTable(table, "TOY", "7");


// ─────────────────────────────────────────────────────────────────
//  1. gene-model.js
// ─────────────────────────────────────────────────────────────────
test("geneFromTable: pairs and sorts the exons; '7' becomes 'chr7'", () => {
  assert.deepEqual(toy.exons, [[100, 200], [300, 400], [500, 600]]);
  assert.equal(toy.chrom, "chr7");
  assert.equal(geneFromTable(table, "NOPE", "7"), null);
});

test("variantStart: VCF POS → the first changed base, zero-based", () => {
  assert.equal(variantStart(100, "C", "T"), 99);         // SNV
  assert.equal(variantStart(100, "CAG", "C"), 100);      // deletion: the C is padding
  assert.equal(variantStart(100, "C", "CT"), 100);       // insertion
});

test("exonParts: UTR and CDS pieces, numbered from the 5′ end", () => {
  assert.deepEqual(exonParts(toy).map((p) => [p.start, p.end, p.kind, p.exon]), [
    [100, 150, "utr", 3], [150, 200, "cds", 3],          // leftmost = exon 3 on the − strand
    [300, 400, "cds", 2],
    [500, 550, "cds", 1], [550, 600, "utr", 1],
  ]);
});

test("regionOf: cds, utr, intron, flank", () => {
  assert.equal(regionOf(toy, 160), "cds");
  assert.equal(regionOf(toy, 120), "utr");
  assert.equal(regionOf(toy, 250), "intron");
  assert.equal(regionOf(toy, 50), "flank");
  assert.equal(regionOf(toy, 600), "flank");             // end is exclusive
});

test("buildAxis: compressed gives the exons 70% of the width; true scale is linear", () => {
  const compressed = buildAxis(toy, { flank: 100 });
  const exonShare = compressed.segments.filter((s) => s.kind === "exon").reduce((a, s) => a + s.u1 - s.u0, 0);
  assert.ok(Math.abs(exonShare - 0.7) < 1e-9);
  assert.equal(compressed.toU(0), 0);
  assert.equal(compressed.toU(700), 1);

  const linear = buildAxis(toy, { flank: 100, mode: "true" });
  assert.ok(Math.abs(linear.toU(350) - 0.5) < 1e-9);    // the middle base is in the middle

  // every position has one place, left to right, in both modes
  for (const axis of [compressed, linear]) {
    const us = Array.from({ length: 71 }, (_, i) => axis.toU(i * 10));
    assert.ok(us.every((u, i) => i === 0 || u >= us[i - 1]));
  }
});

test("buildAxis: toPos undoes toU", () => {
  for (const mode of ["compressed", "true"]) {
    const axis = buildAxis(toy, { flank: 100, mode });
    for (let pos = 0; pos <= 700; pos += 10) assert.ok(Math.abs(axis.toPos(axis.toU(pos)) - pos) < 1e-6);
  }
});

test("clampView: whole bases, inside the axis, not too narrow", () => {
  const axis = buildAxis(toy, { flank: 100 });                // 0 to 700
  assert.deepEqual(clampView([120.4, 300.6], axis), [120, 301]);
  assert.deepEqual(clampView([-50, 300], axis), [0, 300]);
  assert.equal(clampView([-50, 900], axis), null);            // everything: not a zoom
  assert.equal(clampView([800, 900], axis), null);            // nothing
  const [from, to] = clampView([350, 351], axis);
  assert.equal(to - from, MIN_VIEW);
});

test("viewToText and viewFromText: one-based in the address", () => {
  const axis = buildAxis(toy, { flank: 100 });
  assert.equal(viewToText([99, 200]), "100-200");
  assert.deepEqual(viewFromText("100-200", axis), [99, 200]);
  assert.equal(viewToText(null), null);
  for (const bad of [null, "", "abc", "200-100", "5000-6000"]) assert.equal(viewFromText(bad, axis), null);
});


// ─────────────────────────────────────────────────────────────────
//  2. consequence.js: the groups below the gene
// ─────────────────────────────────────────────────────────────────
test("otherGroup: protein-changing → null; else the most telling group", () => {
  assert.equal(otherGroup("missense_variant"), null);
  assert.equal(otherGroup("splice_region_variant&intron_variant"), "splice_region");
  assert.equal(otherGroup("3_prime_UTR_variant"), "utr");
  assert.equal(otherGroup("upstream_gene_variant"), "flank");
  assert.equal(otherGroup("non_coding_transcript_exon_variant"), "other");
});


// ─────────────────────────────────────────────────────────────────
//  3. vcf.js
// ─────────────────────────────────────────────────────────────────
test("alleleFraction: ALT reads over all reads", () => {
  assert.equal(alleleFraction("30,10", 1), 0.25);
  assert.equal(alleleFraction("20,5,15", 2), 0.375);
  assert.equal(alleleFraction(".", 1), null);
  assert.equal(alleleFraction("0,0", 1), null);
});

test("parseVcf: non-coding calls are kept in `variants`, not in `mutations`", () => {
  const text = [
    "##INFO=<ID=CSQ,Number=.,Type=String,Description=\"Consequence annotations from Ensembl VEP. Format: Allele|Consequence|SYMBOL|CANONICAL|HGVSp\">",
    "#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tA",
    "chr1\t100\t.\tC\tT\t.\tPASS\tCSQ=T|intron_variant|G|YES|\tGT:AD\t0/1:30,10",
    "chr1\t200\t.\tC\tT\t.\tPASS\tCSQ=T|missense_variant|G|YES|p.X1Y\tGT:AD\t0/1:20,20",
  ].join("\n");
  const { variants, mutations, skipped } = parseVcf(text);
  assert.equal(variants.length, 2);
  assert.equal(mutations.length, 1);
  assert.equal(skipped.notCoding, 1);
  assert.equal(variants[0].group, "intron");
  assert.equal(variants[0].vaf, 0.25);
});


// ─────────────────────────────────────────────────────────────────
//  4. lollipop-data.js
// ─────────────────────────────────────────────────────────────────
const v = (sample, pos, classId, extra = {}) => ({
  sample, chrom: "chr7", pos, ref: "C", alt: "T", classId,
  group: classId ? null : "intron", consequence: "", hgvsp: "", vaf: 0.3, gene: "TOY", ...extra,
});

test("shortProtein: three-letter HGVSp → one letter, protein ID dropped", () => {
  assert.equal(shortProtein("ENSP00000269305.4:p.Arg175His"), "R175H");
  assert.equal(shortProtein("p.Gly12Asp"), "G12D");
  assert.equal(shortProtein("p.Arg213Ter"), "R213*");
  assert.equal(shortProtein(""), "");
});

test("variantsInRegion: by position on the gene's chromosome, flanks included", () => {
  const vs = [v("A", 160, "missense"), v("A", 50, null), v("A", 900, null), { ...v("A", 160, "missense"), chrom: "chr8" }];
  assert.equal(variantsInRegion(vs, toy, 100).length, 2);   // 160 and the flank at 50
});

test("buildLollipop: one site per position and side; samples counted once", () => {
  const vs = [
    v("A", 161, "missense", { alt: "T", hgvsp: "p.R10H" }),
    v("B", 161, "missense", { alt: "G", hgvsp: "p.R10P" }),     // same position, another allele
    v("B", 161, "missense", { alt: "T", hgvsp: "p.R10H" }),     // B again: still one sample
    v("C", 251, null),                                         // an intron variant: below
    v("Z", 161, "missense"),                                   // not in the cohort
  ];
  const lp = buildLollipop(vs, toy, ["A", "B", "C"]);
  assert.equal(lp.sites.length, 2);
  const [up, down] = lp.sites;
  assert.equal(up.side, "up");
  assert.equal(up.nSamples, 2);
  assert.equal(up.alleles.length, 2);
  assert.equal(up.label, "R10H / R10P");
  assert.equal(down.side, "down");
  assert.equal(down.region, "intron");
  assert.equal(lp.nCarriers, 2);
  assert.equal(lp.nOther, 1);
  assert.equal(lp.top, up);
});

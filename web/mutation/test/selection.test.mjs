// ═════════════════════════════════════════════════════════════════
//  selection.test.mjs · The mutation pages' cohort rules
//
//  Run:   node --test web/mutation/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ALL_CLASSES, geneArgs, geneSetArgs, geneSetLabel, mutatedGenes, parseMutRule, readGeneList, samplesForGenes, regionArgs, regionLabel, samplesForGene, samplesInRegion, siteArgs, siteLabel, variantsAtSite,
} from "../js/selection.js";
import { landscapeFromVariants } from "../js/mutation-source.js";
import { ALL_TYPES, CODING_TYPES } from "../../mutation-landscape/js/landscape-data.js";
import { makeRuleText, parseRuleText } from "../../shared/cohort.js";
import { canEvaluate } from "../../shared/selections.js";

// through the address and back
const roundTrip = (args) => parseMutRule(parseRuleText(makeRuleText("mut", args)).args);

test("a gene rule survives the address, odd names included", () => {
  assert.ok(canEvaluate("mut"));
  // the older, one-gene words still read the same
  assert.deepEqual(geneArgs("TP53", true), ["gene", "TP53", "with"]);
  assert.deepEqual(roundTrip(geneArgs("TP53", true)),
    { kind: "gene", genes: ["TP53"], which: "any", classes: ALL_CLASSES });
  assert.deepEqual(roundTrip(geneArgs("HLA-A", false)).which, "none");
  assert.deepEqual(roundTrip(geneArgs("odd;name,1", true)).genes, ["odd;name,1"]);
});

test("several genes, and some classes, survive the address", () => {
  const rule = { genes: ["TET2", "DNMT3A"], which: "all", classes: ["nonsense", "missense"] };
  // classes are written in legend order, whatever order they came in
  assert.deepEqual(geneSetArgs(rule), ["gene", "TET2+DNMT3A", "with-all", "missense+nonsense"]);
  assert.deepEqual(roundTrip(geneSetArgs(rule)), { kind: "gene", ...rule, classes: ["missense", "nonsense"] });
  // one gene: "all of" is just "with"
  assert.deepEqual(geneSetArgs({ genes: ["TP53"], which: "all" }), ["gene", "TP53", "with"]);
  // an unknown class, or an empty gene, isn't a rule
  assert.equal(parseMutRule(["gene", "TP53", "with", "synonymous"]), null);
  assert.equal(parseMutRule(["gene", "TP53+", "with"]), null);
});

test("a site rule survives the address", () => {
  const site = { chrom: "17", pos0: 7675087, side: "up" };
  assert.deepEqual(siteArgs("TP53", site), ["site", "TP53", "chr17", "7675088", "up"]);
  assert.deepEqual(roundTrip(siteArgs("TP53", site)),
    { kind: "site", gene: "TP53", chrom: "chr17", pos0: 7675087, side: "up" });
});

test("nonsense isn't a rule", () => {
  for (const args of [[], ["gene"], ["gene", "TP53", "maybe"], ["site", "TP53", "chr17", "x", "up"],
    ["site", "TP53", "chr17", "0", "up"], ["site", "TP53", "chr17", "5", "left"], ["region", "chr1", "9", "5"],
    ["region", "chr1", "0", "5"], ["region", "chr1", "1", "5", "silly"], ["other", "a", "b"]]) {
    assert.equal(parseMutRule(args), null);
  }
});

test("with and without a mutation split the SEQUENCED samples in two", () => {
  const vcf = {
    samples: ["S1", "S2", "S3"],
    mutations: [{ sample: "S1", gene: "A", classId: "missense" }, { sample: "S1", gene: "A", classId: "missense" },
      { sample: "S2", gene: "B", classId: "missense" }],
  };
  assert.deepEqual([...samplesForGene(vcf, "A", true)], ["S1"]);
  assert.deepEqual([...samplesForGene(vcf, "A", false)], ["S2", "S3"]);
});

test("any of, all of, none of: OR, AND, NOT over the sequenced samples", () => {
  //        TET2         DNMT3A
  //   S1   missense     nonsense
  //   S2   missense     -
  //   S3   -            frameshift
  //   S4   -            -
  const m = (sample, gene, classId) => ({ sample, gene, classId });
  const vcf = {
    samples: ["S1", "S2", "S3", "S4"],
    mutations: [m("S1", "TET2", "missense"), m("S1", "DNMT3A", "nonsense"),
      m("S2", "TET2", "missense"), m("S3", "DNMT3A", "frameshift"), m("S4", "OTHER", "missense")],
  };
  const genes = ["TET2", "DNMT3A"];
  const pick = (which, classes) => [...samplesForGenes(vcf, { genes, which, classes })];
  assert.deepEqual(pick("any"), ["S1", "S2", "S3"]);
  assert.deepEqual(pick("all"), ["S1"]);
  assert.deepEqual(pick("none"), ["S4"]);
  // only truncating mutations count: S2's missense no longer does
  const truncating = ["nonsense", "frameshift"];
  assert.deepEqual(pick("any", truncating), ["S1", "S3"]);
  assert.deepEqual(pick("all", truncating), []);
  assert.deepEqual(pick("none", truncating), ["S2", "S4"]);
});

test("a gene rule's label says what it picks", () => {
  assert.equal(geneSetLabel({ genes: ["TP53"], which: "any" }), "TP53 mutated");
  assert.equal(geneSetLabel({ genes: ["TP53"], which: "none" }), "TP53 not mutated");
  assert.equal(geneSetLabel({ genes: ["TET2", "DNMT3A"], which: "any" }), "TET2 or DNMT3A mutated");
  assert.equal(geneSetLabel({ genes: ["TET2", "DNMT3A"], which: "all" }), "TET2 and DNMT3A both mutated");
  assert.equal(geneSetLabel({ genes: ["A", "B", "C"], which: "all" }), "A, B and C all mutated");
  assert.equal(geneSetLabel({ genes: ["TET2", "DNMT3A"], which: "none" }), "Neither TET2 nor DNMT3A mutated");
  assert.equal(geneSetLabel({ genes: ["A", "B", "C"], which: "none" }), "None of A, B, C mutated");
  assert.equal(geneSetLabel({ genes: ["TP53"], which: "any", classes: ["nonsense", "missense"] }),
    "TP53 mutated (missense or nonsense)");
  assert.equal(geneSetLabel({ genes: ["TP53"], which: "any", classes: ALL_CLASSES.filter((id) => id !== "missense") }),
    "TP53 mutated (not missense)");
  assert.equal(geneSetLabel({ genes: ["TP53"], which: "any", classes: ["nonsense", "frameshift", "startstop", "splice"] }),
    "TP53 mutated (truncating)");
});

test("a typed gene list is read as the data spells it", () => {
  const names = ["TET2", "DNMT3A", "ASXL1"];
  assert.deepEqual(readGeneList(" tet2, DNMT3A;asxl1  TET2 ", names), { genes: ["TET2", "DNMT3A", "ASXL1"], unknown: [] });
  assert.deepEqual(readGeneList("TET2 TPYO", names), { genes: ["TET2"], unknown: ["TPYO"] });
});

test("a site is one position, on one side of the gene", () => {
  const variant = (sample, pos, classId, more = {}) =>
    ({ chrom: "17", pos, ref: "C", alt: "T", sample, classId, hgvsp: "", ...more });
  const variants = [
    variant("S1", 100, "missense", { hgvsp: "ENSP1:p.Arg175His" }),
    variant("S2", 100, null),                                         // below the gene
    variant("S3", 101, "missense"),                                   // next door
    variant("S4", 99, "frameshift", { ref: "CAG", alt: "C" }),        // first changed base: 100
    variant("S5", 100, "missense", { chrom: "chr1" }),
  ];
  const rule = { gene: "TP53", chrom: "chr17", pos0: 99, side: "up" };
  const found = variantsAtSite(variants, rule);
  assert.deepEqual(found.map((v) => v.sample), ["S1", "S4"]);
  assert.equal(siteLabel(rule, found), "TP53 R175H");
  assert.equal(siteLabel(rule, []), "TP53 at chr17:100");
});

test("a region rule survives the address, types included", () => {
  const region = { chrom: "chr17", start: 99, end: 200 };
  assert.deepEqual(regionArgs({ ...region, types: ALL_TYPES }), ["region", "chr17", "100", "200"]);
  assert.deepEqual(regionArgs({ ...region, types: CODING_TYPES }), ["region", "chr17", "100", "200", "coding"]);
  for (const types of [ALL_TYPES, CODING_TYPES, ["missense"], ["missense", "intron"]]) {
    assert.deepEqual(roundTrip(regionArgs({ ...region, types })), { kind: "region", ...region, types });
  }
  assert.equal(regionLabel({ ...region, types: CODING_TYPES }), "Mutation in chr17:100–200 (protein-changing)");
  assert.equal(regionLabel({ ...region, types: ["missense", "intron"] }), "Mutation in chr17:100–200 (missense, intron)");
});

test("samplesInRegion: inside the ends, of the right types", () => {
  const variant = (sample, chrom, pos, consequence) => ({ sample, chrom, pos, consequence });
  const landscape = landscapeFromVariants(["S1", "S2", "S3", "S4", "S5"], [
    variant("S1", "chr1", 100, "missense_variant"),          // the first base of the region
    variant("S2", "chr1", 200, "intron_variant"),            // the last
    variant("S3", "chr1", 99, "missense_variant"),           // just outside
    variant("S4", "chr1", 201, "missense_variant"),
    variant("S5", "chr2", 150, "missense_variant"),
  ]);
  const region = { chrom: "chr1", start: 99, end: 200 };
  assert.deepEqual([...samplesInRegion(landscape, { ...region, types: ALL_TYPES })], ["S1", "S2"]);
  assert.deepEqual([...samplesInRegion(landscape, { ...region, types: CODING_TYPES })], ["S1"]);
  assert.equal(samplesInRegion(landscape, { ...region, chrom: "chrZ", types: ALL_TYPES }).size, 0);
});

test("the genes offered: protein-changing only, most often mutated first", () => {
  const m = (sample, gene) => ({ sample, gene, classId: "missense" });
  // vcf.mutations already holds only the protein-changing variants
  const vcf = { samples: ["S1", "S2"], mutations: [m("S1", "B"), m("S2", "B"), m("S1", "B"), m("S1", "A")] };
  assert.deepEqual(mutatedGenes(vcf), [{ gene: "B", nSamples: 2 }, { gene: "A", nSamples: 1 }]);
});

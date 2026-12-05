// ═════════════════════════════════════════════════════════════════
//  mutation.test.mjs · The VEP reader and the oncoprint's numbers
//
//  Run:   node --test web/mutation/test/
//
//  Sections follow the files:
//    1. consequence.js   SO terms → classes
//    2. vcf.js           the four gotchas, on tiny hand-made lines
//    3. oncoprint-data   ranking, cells, the hierarchical sort
//    4. the demo VCF     the planted story is really in the file
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { classify, mostSevere } from "../js/consequence.js";
import {
  csqFieldsFromHeader, vepAlleles, carriedAlleles, pickEntry, parseVcf,
} from "../js/vcf.js";
import { rankGenes, buildOncoprint, cellKey } from "../js/oncoprint-data.js";


// ─────────────────────────────────────────────────────────────────
//  1. consequence.js
// ─────────────────────────────────────────────────────────────────
test("classify: one term, several terms, and terms we don't plot", () => {
  assert.equal(classify("missense_variant"), "missense");
  assert.equal(classify("stop_gained&splice_region_variant"), "nonsense");
  assert.equal(classify("splice_region_variant&missense_variant"), "missense");
  assert.equal(classify("synonymous_variant"), null);
  assert.equal(classify("intron_variant"), null);
  assert.equal(classify(""), null);
});

test("mostSevere: truncating beats missense; nulls are ignored", () => {
  assert.equal(mostSevere(["missense", "frameshift", null]), "frameshift");
  assert.equal(mostSevere([null, null]), null);
});


// ─────────────────────────────────────────────────────────────────
//  2. vcf.js
// ─────────────────────────────────────────────────────────────────
const FIELDS = "Allele|Consequence|SYMBOL|CANONICAL|HGVSp";

// A tiny VCF: header + any data lines. Two samples, A and B.
function vcf(...dataLines) {
  return [
    "##fileformat=VCFv4.2",
    `##INFO=<ID=CSQ,Number=.,Type=String,Description="Consequence annotations from Ensembl VEP. Format: ${FIELDS}">`,
    "#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tA\tB",
    ...dataLines,
  ].join("\n");
}

test("the CSQ field order is read from the header", () => {
  const line = `##INFO=<ID=CSQ,Number=.,Type=String,Description="Consequence annotations from Ensembl VEP. Format: ${FIELDS}">`;
  assert.deepEqual(csqFieldsFromHeader(line), ["Allele", "Consequence", "SYMBOL", "CANONICAL", "HGVSp"]);
});

test("vepAlleles: VEP trims the shared first base, once per record", () => {
  assert.deepEqual(vepAlleles("C", ["T"]), ["T"]);               // SNV
  assert.deepEqual(vepAlleles("CAG", ["C"]), ["-"]);             // deletion
  assert.deepEqual(vepAlleles("C", ["CT"]), ["T"]);              // insertion
  assert.deepEqual(vepAlleles("C", ["T", "CT"]), ["T", "CT"]);   // the SNV stops the trim
  assert.deepEqual(vepAlleles("CAG", ["C", "CA"]), ["-", "A"]);  // both trimmed
});

test("carriedAlleles: 0/0, 0/1, 1|1, 1/2 and no-calls", () => {
  assert.deepEqual([...carriedAlleles("0/0")], []);
  assert.deepEqual([...carriedAlleles("0/1")], [1]);
  assert.deepEqual([...carriedAlleles("1|1")], [1]);
  assert.deepEqual([...carriedAlleles("1/2")], [1, 2]);
  assert.deepEqual([...carriedAlleles("./.")], []);
});

test("pickEntry: PICK, then canonical, then the most severe", () => {
  const canonical = { Consequence: "intron_variant", CANONICAL: "YES" };
  const other = { Consequence: "missense_variant", CANONICAL: "" };
  assert.equal(pickEntry([other, canonical]), canonical);
  assert.equal(pickEntry([other, { ...canonical, PICK: "" }, { ...other, PICK: "1" }]).PICK, "1");
  const severe = { Consequence: "stop_gained" };
  assert.equal(pickEntry([{ Consequence: "missense_variant" }, severe]), severe);
});

test("parseVcf: filtered calls never count; non-coding calls are counted as skipped", () => {
  const text = vcf(
    "chr1\t100\t.\tC\tT\t.\tLowQual\tCSQ=T|missense_variant|GENE1|YES|p.X1Y\tGT\t0/1\t0/0",
    "chr1\t200\t.\tC\tT\t.\tPASS\tCSQ=T|synonymous_variant|GENE1|YES|p.X2=\tGT\t0/1\t0/0",
  );
  const { mutations, skipped } = parseVcf(text);
  assert.equal(mutations.length, 0);
  assert.deepEqual(skipped, { filtered: 1, notCoding: 1, noAnnotation: 0 });
});

test("parseVcf: a 1/2 genotype gives two mutations, each with its own annotation", () => {
  const text = vcf(
    "chr12\t25\t.\tC\tT,A\t.\tPASS\tCSQ=T|missense_variant|KRAS|YES|p.G12D,A|missense_variant|KRAS|YES|p.G12V\tGT\t1/2\t0/1",
  );
  const { mutations } = parseVcf(text);
  const forA = mutations.filter((m) => m.sample === "A").map((m) => m.hgvsp).sort();
  const forB = mutations.filter((m) => m.sample === "B").map((m) => m.hgvsp);
  assert.deepEqual(forA, ["p.G12D", "p.G12V"]);
  assert.deepEqual(forB, ["p.G12D"]);
});

test("parseVcf: a deletion's '-' CSQ Allele is matched to its ALT", () => {
  const text = vcf(
    "chr4\t10\t.\tCAG\tC\t.\tPASS\tCSQ=-|frameshift_variant|TET2|YES|p.S1fs\tGT:AD\t0/0:40,0\t0/1:20,9",
  );
  const { mutations } = parseVcf(text);
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0].sample, "B");
  assert.equal(mutations[0].classId, "frameshift");
});

test("parseVcf: a VCF without CSQ says so", () => {
  assert.throws(() => parseVcf("##fileformat=VCFv4.2\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tA\n"),
    /annotated with VEP/);
});


// ─────────────────────────────────────────────────────────────────
//  3. oncoprint-data.js
// ─────────────────────────────────────────────────────────────────
const m = (sample, gene, classId = "missense") => ({ sample, gene, classId });

test("rankGenes: by SAMPLES mutated, not by mutations", () => {
  // TTN: 3 mutations, all in one sample. TP53: 2 samples.
  const genes = rankGenes([m("S1", "TTN"), m("S1", "TTN"), m("S1", "TTN"), m("S1", "TP53"), m("S2", "TP53")]);
  assert.deepEqual(genes.map((g) => g.gene), ["TP53", "TTN"]);
  assert.equal(genes[1].nMutations, 3);
  assert.equal(genes[1].nSamples, 1);
});

test("buildOncoprint: the hierarchical sort puts each gene's samples in a block", () => {
  //          G1  G2  G3
  //   S1      0   1   0
  //   S2      1   0   1
  //   S3      1   1   0
  //   S4      0   0   0      (sequenced, no mutations)
  const muts = [m("S1", "G2"), m("S2", "G1"), m("S2", "G3"), m("S3", "G1"), m("S3", "G2"),
                m("S5", "G1")];                         // S5 isn't in the cohort: ignored
  const op = buildOncoprint(["S1", "S2", "S3", "S4"], muts, 3);

  assert.deepEqual(op.genes.map((g) => g.gene), ["G1", "G2", "G3"]);
  assert.deepEqual(op.samples, ["S3", "S2", "S1", "S4"]);
  assert.equal(op.perSample.get("S4").total, 0);
  assert.equal(op.nMutated, 3);
});

test("buildOncoprint: a multi-hit cell shows its most severe class", () => {
  const op = buildOncoprint(["S1"], [m("S1", "G1", "missense"), m("S1", "G1", "nonsense")], 5);
  const cell = op.cells.get(cellKey("S1", "G1"));
  assert.equal(cell.classId, "nonsense");
  assert.equal(cell.mutations.length, 2);
});


// ─────────────────────────────────────────────────────────────────
//  4. The demo VCF: the planted story is really there
// ─────────────────────────────────────────────────────────────────
//  The demo VCF isn't committed (.gitignore keeps every *.vcf out of git),
//  so these tests are SKIPPED, with a reason, until you make it:
//      python3 web/mutation/demo/make_demo.py
const DEMO_VCF = new URL("../../data/demo/mutations.vep.vcf", import.meta.url);
const skip = existsSync(DEMO_VCF) ? false : "no demo VCF: run python3 web/mutation/demo/make_demo.py";
const demo = skip ? null : parseVcf(readFileSync(DEMO_VCF, "utf8"));

test("demo: 160 samples; TP53 is the most recurrent gene", { skip }, () => {
  assert.equal(demo.samples.length, 160);
  const op = buildOncoprint(demo.samples, demo.mutations, 20);
  assert.equal(op.genes[0].gene, "TP53");
  assert.ok(demo.skipped.filtered > 0, "the demo has filtered calls");
  assert.ok(demo.skipped.notCoding > 0, "the demo has synonymous / intron calls");
});

test("demo: KRAS and BRAF are never mutated in the same sample", { skip }, () => {
  const withGene = (gene) => new Set(demo.mutations.filter((x) => x.gene === gene).map((x) => x.sample));
  const kras = withGene("KRAS");
  const both = [...withGene("BRAF")].filter((s) => kras.has(s));
  assert.deepEqual(both, []);
});

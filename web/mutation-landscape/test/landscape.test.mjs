// ═════════════════════════════════════════════════════════════════
//  landscape.test.mjs · The landscape's numbers
//
//  Run:   node --test web/mutation-landscape/test/
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ALL_TYPES, CODING_TYPES, burdenPerSample, chooseMutations, countTypes, countWindows,
  highestIn, pixelHeights, rate, sizeText, topWindows, typeOf, windowDetail, windowSpan,
} from "../js/landscape-data.js";
import { landscapeFromVariants } from "../../mutation/js/mutation-source.js";

// ─────────────────────────────────────────────────────────────────
//  A toy genome: one 3.5 Mb and one 1 Mb chromosome, three samples
//
//      chrA   0────────1────────2────────3────3.5 Mb
//               2 (S1)   none     1 (S2)   1 (S1)
// ─────────────────────────────────────────────────────────────────
const toy = {
  samples: ["S1", "S2", "S3"],
  consequences: ["missense_variant", "intron_variant", "intergenic_variant"],
  chromosomes: [
    { chrom: "chrA", length: 3_500_000, offset: 0, start: 0, count: 4 },
    { chrom: "chrB", length: 1_000_000, offset: 3_500_000, start: 4, count: 1 },
  ],
  pos: Uint32Array.of(10, 999_999, 2_000_000, 3_400_000, 5),
  kind: Uint16Array.of(0, 1, 1, 2, 0),
  who: Uint16Array.of(0, 0, 1, 0, 2),
};
const everything = chooseMutations(toy, toy.samples, ALL_TYPES);
const perMb = countWindows(toy, everything, 1e6);
const countsOf = (result, chrom) => [...result.windows.get(chrom).counts];

test("countWindows: edges go right, and the last window takes the remainder", () => {
  assert.deepEqual(countsOf(perMb, "chrA"), [2, 0, 2]);       // 2.0 Mb and 3.4 Mb share the last one
  assert.deepEqual(windowSpan(perMb, "chrA", 2), [2_000_000, 3_500_000]);
  assert.equal(perMb.total, 5);
});

test("rate: per Mb per sample, whatever the window's length", () => {
  assert.equal(rate(perMb, "chrA", 0), 2 / 1 / 3);
  assert.equal(rate(perMb, "chrA", 2), 2 / 1.5 / 3);
  assert.equal(perMb.max, 2 / 3);
  assert.equal(perMb.maxIn.get("chrB"), 1 / 3);
  assert.equal(perMb.average, 5 / 4.5 / 3);
});

test("types and samples can be left out; samples left out leave the denominator too", () => {
  const coding = countWindows(toy, chooseMutations(toy, toy.samples, CODING_TYPES), 1e6);
  assert.deepEqual(countsOf(coding, "chrA"), [1, 0, 0]);
  assert.equal(coding.nSamples, 3);

  const one = countWindows(toy, chooseMutations(toy, ["S2"], ALL_TYPES), 1e6);
  assert.deepEqual(countsOf(one, "chrA"), [0, 0, 1]);
  assert.equal(rate(one, "chrA", 2), 1 / 1.5);

  const nobody = countWindows(toy, chooseMutations(toy, [], ALL_TYPES), 1e6);
  assert.deepEqual([nobody.max, nobody.average], [0, 0]);       // not NaN
});

test("a window wider than the chromosome is the chromosome", () => {
  const wide = countWindows(toy, everything, 1e7);
  assert.deepEqual(countsOf(wide, "chrA"), [4]);
  assert.deepEqual(windowSpan(wide, "chrA", 0), [0, 3_500_000]);
});

test("pixelHeights: zoomed out keeps the highest; zoomed in, a window spans pixels", () => {
  const out = pixelHeights(perMb, "chrA", (bp) => bp / 3_500_000, 0, 1, 0, 3_500_000);
  assert.deepEqual([...out], [Math.fround(2 / 3)]);
  const inside = pixelHeights(perMb, "chrA", (bp) => bp / 100_000, 0, 20, 0, 2_000_000);
  assert.equal(inside.length, 20);
  assert.ok(inside.slice(0, 10).every((h) => h === Math.fround(2 / 3)));
  assert.ok(inside.slice(10).every((h) => h === 0));
});

test("highestIn and topWindows", () => {
  assert.equal(highestIn(perMb, "chrA", 900_000, 2_100_000), 0);
  assert.equal(highestIn(perMb, "chrA", 1_000_000, 2_100_000), 2);    // starts after window 0
  assert.deepEqual(topWindows(perMb, 2).map((w) => [w.chrom, w.i]), [["chrA", 0], ["chrA", 2]]);
  assert.deepEqual(topWindows(perMb, 9, { chrom: "chrB", domain: [0, 1e6] }).length, 1);
});

test("windowDetail: what a window holds, agreeing with its count", () => {
  const d = windowDetail(toy, everything, perMb, "chrA", 2);
  assert.deepEqual([d.n, d.nSamples, d.byType], [2, 2, { intron: 1, intergenic: 1 }]);
});

test("countTypes and burdenPerSample", () => {
  const counts = countTypes(toy, everything.who);
  assert.deepEqual([counts.missense, counts.intron, counts.nonsense], [2, 2, 0]);
  assert.deepEqual([...burdenPerSample(toy)], [["S1", 3], ["S2", 1], ["S3", 1]]);
});

test("typeOf and sizeText", () => {
  assert.deepEqual(["missense_variant", "intergenic_variant", "regulatory_region_variant"].map(typeOf),
    ["missense", "intergenic", "other"]);
  assert.deepEqual([1e4, 5e5, 2e6].map(sizeText), ["10 kb", "500 kb", "2 Mb"]);
});

test("landscapeFromVariants: a plain VCF becomes the same lists, sorted", () => {
  const v = (chrom, pos, sample) => ({ chrom, pos, sample, consequence: "intron_variant" });
  const made = landscapeFromVariants(["S1", "S2"], [v("chr2", 8, "S1"), v("1", 9, "S2"), v("chr1", 3, "S1"), v("chrM", 1, "S1")]);
  assert.deepEqual([...made.pos], [2, 8, 7]);                 // zero-based; chrM left out
  assert.deepEqual([...made.who], [0, 1, 0]);
  assert.equal(made.chromosomes[1].start, 2);
});

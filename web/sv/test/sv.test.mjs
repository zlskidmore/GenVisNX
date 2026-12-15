// ═════════════════════════════════════════════════════════════════
//  sv.test.mjs · The structural-variant page's pure parts
//
//  Run:   node --test web/sv/test/
//
//    1. sv-vcf.js              BND ALTs, mate pairs, filters, carriers
//    2. sv-data.js             the cohort narrows events; fusion names
//    3. circos-geometry.js     t = 0 is the circle, t = 1 is the line
//    4. breakpoint-genes.js    inside a gene, or near one; exon / intron;
//                              which exons a fusion keeps
//
//  The drawing itself is checked in the browser.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeChrom } from "../js/genome.js";
import { parseBndAlt, parseSvVcf, readCarriers } from "../js/sv-vcf.js";
import { buildSvView, chromSummary, eventWindow, formatSize, fusionName, pairSummary } from "../js/sv-data.js";
import {
  angleOf, buildRing, clampView, cubicControls, lineControl, MIN_VIEW_BP, polar, quadAsCubic, unroller,
} from "../js/circos-geometry.js";
import { genesAt, keptExons, numberedExons, regionInGene } from "../js/breakpoint-genes.js";
import { GRCH38 } from "../js/genome.js";


// ─────────────────────────────────────────────────────────────────
//  A tiny VCF with one of each tricky case
// ─────────────────────────────────────────────────────────────────
const HEADER = [
  "##fileformat=VCFv4.1",
  ["#CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT", "S1", "S2", "S3"].join("\t"),
];
const row = (...cols) => cols.join("\t");
const TINY = [
  ...HEADER,
  // a deletion in S1 and S3
  row("chr21", 38450000, "del1", "N", "<DEL>", 500, "PASS", "SVTYPE=DEL;END=41510000;SVLEN=-3060000",
    "GT:PR:SR", "0/1:20,8:30,9", "0/0:25,0:28,0", "0/1:18,5:22,3"),
  // a translocation: TWO records naming each other; S2 only. Ensembl-style "9"
  row("9", 130830000, "bnd1a", "N", "]chr22:23292533]N", 525, "PASS", "SVTYPE=BND;MATEID=bnd1b",
    "GT:PR:SR", "0/0:30,0:30,0", "0/1:13,6:36,23", "0/0:30,0:30,0"),
  row("chr22", 23292533, "bnd1b", "N", "N[9:130830000[", 525, "PASS", "SVTYPE=BND;MATEID=bnd1a",
    "GT:PR:SR", "0/0:30,0:30,0", "0/1:13,6:36,23", "0/0:30,0:30,0"),
  // filtered: never counted (and its mate is skipped, not counted twice)
  row("chr1", 1000000, "bnd2a", "N", "N]chr5:2000000]", 10, "MinQUAL", "SVTYPE=BND;MATEID=bnd2b",
    "GT:PR:SR", "0/1:10,3:.", "0/0:10,0:.", "0/0:10,0:."),
  row("chr5", 2000000, "bnd2b", "N", "N]chr1:1000000]", 10, "MinQUAL", "SVTYPE=BND;MATEID=bnd2a",
    "GT:PR:SR", "0/1:10,3:.", "0/0:10,0:.", "0/0:10,0:."),
  // an insertion: read, not drawn
  row("chr2", 500, "ins1", "N", "<INS>", 99, "PASS", "SVTYPE=INS;END=500", "GT", "0/1", "0/0", "0/0"),
  // chrM: can't be placed on the circle
  row("chrM", 100, "del2", "N", "<DEL>", 99, "PASS", "SVTYPE=DEL;END=300", "GT", "0/1", "0/0", "0/0"),
  // an IMPRECISE inversion with no GT: carriers from the reads
  row("chr3", 60000000, "inv1", "N", "<INV>", 300, ".", "SVTYPE=INV;END=90000000;IMPRECISE;CIPOS=-200,200",
    "PR:SR", "12,0:.", "11,4:.", "9,0:."),
].join("\n");


// ═════════════════════════════════════════════════════════════════
//  1. sv-vcf.js
// ═════════════════════════════════════════════════════════════════
test("parseBndAlt: the four bracket shapes", () => {
  assert.deepEqual(parseBndAlt("N[chr9:100["), { chrom: "chr9", pos: 100, join: "3to5" });
  assert.deepEqual(parseBndAlt("N]chr9:100]"), { chrom: "chr9", pos: 100, join: "3to3" });
  assert.deepEqual(parseBndAlt("]chr9:100]N"), { chrom: "chr9", pos: 100, join: "5to3" });
  assert.deepEqual(parseBndAlt("[chr9:100[N"), { chrom: "chr9", pos: 100, join: "5to5" });
  assert.equal(parseBndAlt("<DEL>"), null);
  assert.equal(parseBndAlt("N."), null);                 // a single breakend: no partner
});

test("normalizeChrom: one spelling; unknown contigs are null", () => {
  assert.equal(normalizeChrom("9"), "chr9");
  assert.equal(normalizeChrom("chrX"), "chrX");
  assert.equal(normalizeChrom("x"), "chrX");
  assert.equal(normalizeChrom("chrM"), null);
  assert.equal(normalizeChrom("chr1_KI270706v1_random"), null);
});

test("parseSvVcf: a translocation's two records are ONE event", () => {
  const { events } = parseSvVcf(TINY);
  const bnd = events.filter((e) => e.type === "BND");
  assert.equal(bnd.length, 1);
  assert.deepEqual(bnd[0].a, { chrom: "chr9", pos: 130830000, ci: null });
  assert.equal(bnd[0].b.chrom, "chr22");
  assert.equal(bnd[0].join, "5to3");
});

test("parseSvVcf: what's skipped is counted, once", () => {
  const { events, skipped } = parseSvVcf(TINY);
  assert.deepEqual(events.map((e) => e.id), ["del1", "bnd1a", "inv1"]);
  assert.deepEqual(skipped, { filtered: 1, insertions: 1, offGenome: 1, unknownType: 0 });
});

test("parseSvVcf: DEL / INV breakpoints come from POS and END", () => {
  const { events } = parseSvVcf(TINY);
  const del = events.find((e) => e.id === "del1");
  assert.deepEqual([del.a.pos, del.b.pos], [38450000, 41510000]);
  assert.equal(del.join, "3to5");
  const inv = events.find((e) => e.id === "inv1");
  assert.equal(inv.imprecise, true);
  assert.deepEqual(inv.a.ci, [-200, 200]);
});

test("carriers: GT decides; with no GT, any variant read does", () => {
  const { events } = parseSvVcf(TINY);
  const del = events.find((e) => e.id === "del1");
  assert.deepEqual(del.carriers.map((c) => c.sample), ["S1", "S3"]);
  assert.deepEqual(del.carriers[0].pr, [20, 8]);
  assert.deepEqual(del.carriers[0].sr, [30, 9]);
  const inv = events.find((e) => e.id === "inv1");
  assert.deepEqual(inv.carriers.map((c) => c.sample), ["S2"]);
  assert.equal(inv.carriers[0].sr, null);                // "." → missing
});

test("readCarriers: ./. is not a carrier", () => {
  assert.deepEqual(readCarriers("GT:PR", ["./.:.", "1/1:0,9"], ["A", "B"]).map((c) => c.sample), ["B"]);
});


// ═════════════════════════════════════════════════════════════════
//  2. sv-data.js
// ═════════════════════════════════════════════════════════════════
test("buildSvView: carriers outside the cohort go; empty events go", () => {
  const { events } = parseSvVcf(TINY);
  const view = buildSvView(events, ["S1", "S3"]);
  assert.deepEqual(view.events.map((e) => e.id), ["del1"]);          // the BND and INV were S2's
  assert.equal(view.events[0].nSamples, 2);
  assert.equal(view.nSamples, 2);
  assert.equal(view.nCarriers, 2);
  assert.equal(view.topPair, null);
});

test("buildSvView: the top chromosome pair counts SAMPLES, in genome order", () => {
  const { events } = parseSvVcf(TINY);
  const view = buildSvView(events, ["S1", "S2", "S3"]);
  assert.deepEqual(view.topPair, { a: "chr9", b: "chr22", nSamples: 1 });
  assert.deepEqual(view.byType, { BND: 1, DEL: 1, DUP: 0, INV: 1 });
});

test("chromSummary: within vs to other chromosomes", () => {
  const { events } = parseSvVcf(TINY);
  const view = buildSvView(events, ["S1", "S2", "S3"]);
  const s = chromSummary(view.events, "chr9");
  assert.equal(s.intra.length, 0);
  assert.equal(s.inter.length, 1);
  assert.equal(chromSummary(view.events, "chr21").intra.length, 1);
});

test("fusionName: the 5′ partner comes first", () => {
  // TMPRSS2-ERG: a deletion, both genes on − ; ERG at A, TMPRSS2 at B
  assert.equal(fusionName("3to5", { name: "ERG", strand: "-" }, { name: "TMPRSS2", strand: "-" }).name, "TMPRSS2–ERG");
  // BCR-ABL1 seen from the ABL1 record: ]chr22:…]N (5to3)
  assert.equal(fusionName("5to3", { name: "ABL1", strand: "+" }, { name: "BCR", strand: "+" }).name, "BCR–ABL1");
  // EML4-ALK: an inversion (3to3) with ALK (−) at A and EML4 (+) at B
  assert.equal(fusionName("3to3", { name: "ALK", strand: "-" }, { name: "EML4", strand: "+" }).name, "EML4–ALK");
  // a deletion between genes facing opposite ways: no fusion transcript
  const odd = fusionName("3to5", { name: "X", strand: "+" }, { name: "Y", strand: "-" });
  assert.equal(odd.inFrame, false);
  assert.equal(fusionName("3to5", null, { name: "Y", strand: "-" }), null);
});

test("eventWindow: the zoom window that frames a clicked event", () => {
  // a 100 kb deletion on chr9: both ends, plus 10% each side (zero-based)
  const del = { a: { chrom: "chr9", pos: 1_000_001 }, b: { chrom: "chr9", pos: 1_100_001 } };
  assert.deepEqual(eventWindow(del, "chr9"), [990_000, 1_110_000]);
  // a tiny one still gets 1 kb each side
  const small = { a: { chrom: "chr9", pos: 5_001 }, b: { chrom: "chr9", pos: 5_201 } };
  assert.deepEqual(eventWindow(small, "chr9"), [4_000, 6_200]);
  // a translocation: 50 kb either side of the end on THIS chromosome
  const bnd = { a: { chrom: "chr9", pos: 130_840_001 }, b: { chrom: "chr22", pos: 23_291_001 } };
  assert.deepEqual(eventWindow(bnd, "chr22"), [23_241_000, 23_341_000]);
  // no end here
  assert.equal(eventWindow(bnd, "chr1"), null);
});

test("formatSize", () => {
  assert.equal(formatSize(3060000), "3.06 Mb");
  assert.equal(formatSize(-48200), "48.2 kb");
  assert.equal(formatSize(612), "612 bp");
});


// ═════════════════════════════════════════════════════════════════
//  3. circos-geometry.js
// ═════════════════════════════════════════════════════════════════
const ring = buildRing(GRCH38);
const GEOM = { r: 200, lineY: -150, lineWidth: 600, maxDepth: 300 };
const close = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;

test("buildRing: the ring goes once round, in order", () => {
  const segs = [...ring.values()];
  assert.equal(segs[0].name, "chr1");
  assert.ok(segs.every((s, i) => i === 0 || s.start > segs[i - 1].end));
  assert.ok(Math.abs(segs.at(-1).end + 0.006 - 2 * Math.PI) < 1e-9);   // half a gap left at the end
});

test("unroller at t = 0 is exactly the circle (offset is outward)", () => {
  for (const name of ["chr1", "chr9", "chr13", "chrX"]) {
    const seg = ring.get(name);
    const place = unroller(seg, 0, GEOM);
    for (const pos of [0, seg.length * 0.3, seg.length]) {
      assert.ok(close(place(pos), polar(angleOf(seg, pos), 200)), `${name}:${pos}`);
      assert.ok(close(place(pos, 10), polar(angleOf(seg, pos), 210)));
    }
  }
});

test("unroller at t = 1 is exactly the line (offset is up)", () => {
  for (const name of ["chr1", "chr13"]) {                 // one on the right, one at the bottom
    const seg = ring.get(name);
    const place = unroller(seg, 1, GEOM);
    assert.ok(close(place(0), [-300, -150]));
    assert.ok(close(place(seg.length / 2), [0, -150]));
    assert.ok(close(place(seg.length), [300, -150]));
    assert.ok(close(place(seg.length / 4, 10), [-150, -160]));
  }
});

test("unroller with a view: the view fills the line, the rest falls off its ends", () => {
  const seg = ring.get("chr2");
  const place = unroller(seg, 1, GEOM, [1_000_000, 2_000_000]);
  assert.ok(close(place(1_000_000), [-300, -150]));
  assert.ok(close(place(1_500_000), [0, -150]));
  assert.ok(close(place(2_000_000), [300, -150]));
  assert.ok(place(3_000_000)[0] > 300);                   // outside the view: past the end (clipped)
});

test("lineControl: below the line by default, above it with { up: true }", () => {
  const room = { lineWidth: 100, maxDepth: 50 };
  // a full-width arc reaches maxDepth: its control is twice that away
  assert.deepEqual(lineControl([0, 10], [100, 10], room), [50, 110]);
  assert.deepEqual(lineControl([0, 10], [100, 10], room, { up: true }), [50, -90]);
});

test("pair view: a quadratic as a cubic, and the flat S-bend's controls", () => {
  // the cubic's controls are 2/3 of the way from each end to the quadratic's control
  //  (rounded: 2/3 isn't exact in floating point)
  const round = (pt) => pt.map((v) => Math.round(v * 1e9) / 1e9);
  const [c1, c2] = quadAsCubic([0, 0], [30, 60], [90, 0]);
  assert.deepEqual(round(c1), [20, 40]);
  assert.deepEqual(round(c2), [50, 40]);
  // flat: straight down from each end, to halfway between the lines
  assert.deepEqual(cubicControls([10, -100], [80, 100]), [[10, 0], [80, 0]]);
});

test("pairSummary: between the two, and within each", () => {
  const ev = (a, b, samples) => ({
    a: { chrom: a, pos: 1 }, b: { chrom: b, pos: 2 }, carriers: samples.map((sample) => ({ sample })),
  });
  const events = [
    ev("chr9", "chr22", ["S1", "S2"]),
    ev("chr22", "chr9", ["S2", "S3"]),      // written from the other side: still between them
    ev("chr9", "chr9", ["S4"]),
    ev("chr22", "chr22", ["S5"]),
    ev("chr9", "chr1", ["S6"]),             // a third chromosome: not counted
  ];
  const s = pairSummary(events, "chr9", "chr22");
  assert.equal(s.between.length, 2);
  assert.equal(s.withinA.length, 1);
  assert.equal(s.withinB.length, 1);
  assert.equal(s.nSamples, 3);              // S1, S2, S3: carriers of a translocation between them
});

test("clampView: in order, on the chromosome, never too narrow", () => {
  assert.deepEqual(clampView([500, 100], 1e6), [0, MIN_VIEW_BP]);           // flipped, and widened from the start
  assert.deepEqual(clampView([-50, 2e6], 1e6), [0, 1e6]);                   // kept on the chromosome
  assert.deepEqual(clampView([10_000, 10_100], 1e6), [9_050, 11_050]);      // widened around its centre
  assert.deepEqual(clampView([999_900, 1e6], 1e6), [1e6 - MIN_VIEW_BP, 1e6]);
});

test("unroller halfway: still in order along the chromosome", () => {
  const seg = ring.get("chr7");
  const place = unroller(seg, 0.5, GEOM);
  const xs = [0, 0.25, 0.5, 0.75, 1].map((f) => place(f * seg.length));
  // consecutive points are about the same distance apart: no folding back
  const steps = xs.slice(1).map((p, i) => Math.hypot(p[0] - xs[i][0], p[1] - xs[i][1]));
  assert.ok(Math.max(...steps) / Math.min(...steps) < 1.01);
});


// ═════════════════════════════════════════════════════════════════
//  4. breakpoint-genes.js
// ═════════════════════════════════════════════════════════════════
//    zero-based, half-open, like the gene files:
//      A  [100, 200)  +   protein_coding
//      B  [150, 400)  −   lncRNA
//      C  [1000, 2000) −  protein_coding
const GENES = {
  name: ["A", "B", "C"], strand: ["+", "-", "-"], type: ["protein_coding", "lncRNA", "protein_coding"],
  start: [100, 150, 1000], end: [200, 400, 2000],
};

test("genesAt: one-based in, protein-coding first", () => {
  assert.deepEqual(genesAt(GENES, 101).inside.map((g) => g.name), ["A"]);     // base 100: the first of A
  assert.deepEqual(genesAt(GENES, 100).inside.map((g) => g.name), []);        // base 99: just before
  assert.deepEqual(genesAt(GENES, 180).inside.map((g) => g.name), ["A", "B"]);
  assert.deepEqual(genesAt(GENES, 201).inside.map((g) => g.name), ["B"]);     // base 200: A has ended
});

test("genesAt: the nearest gene, and which side of it", () => {
  // base 2500 is past C's end; C is on −, so its 5′ end is on the right: upstream
  const hit = genesAt(GENES, 2501);
  assert.deepEqual(hit.inside, []);
  assert.equal(hit.nearest.name, "C");
  assert.equal(hit.nearest.side, "upstream");
  assert.equal(hit.nearest.distance, 501);
});


//  A 3-exon transcript, zero-based:   [100,200)  [300,400)  [500,600)
const FLAT = [100, 200, 300, 400, 500, 600];

test("numberedExons: exon 1 is at the 5′ end", () => {
  assert.deepEqual(numberedExons(FLAT, "+").map((e) => e.number), [1, 2, 3]);
  assert.deepEqual(numberedExons(FLAT, "-").map((e) => e.number), [3, 2, 1]);   // still left to right
});

test("regionInGene: exons, and introns named by their 5′ exon", () => {
  assert.deepEqual(regionInGene(FLAT, "+", 150), { kind: "exon", number: 1, of: 3 });
  assert.deepEqual(regionInGene(FLAT, "+", 250), { kind: "intron", number: 1, of: 3 });
  assert.deepEqual(regionInGene(FLAT, "+", 450), { kind: "intron", number: 2, of: 3 });
  // − strand: the left intron is between exons 3 and 2, so it's intron 2
  assert.deepEqual(regionInGene(FLAT, "-", 250), { kind: "intron", number: 2, of: 3 });
  assert.deepEqual(regionInGene(FLAT, "-", 550), { kind: "exon", number: 1, of: 3 });
  assert.deepEqual(regionInGene(FLAT, "+", 650), { kind: "outside", of: 3 });
  assert.deepEqual(regionInGene(FLAT, "+", 200), { kind: "intron", number: 1, of: 3 });   // half-open: 200 is past exon 1
});

test("keptExons: the 5′ partner up to the break, the 3′ partner from it", () => {
  const intron13 = { kind: "intron", number: 13, of: 23 };
  assert.deepEqual(keptExons("5", intron13), { from: 1, to: 13, partial: false });
  assert.deepEqual(keptExons("3", { kind: "intron", number: 19, of: 29 }), { from: 20, to: 29, partial: false });
  assert.deepEqual(keptExons("3", { kind: "exon", number: 4, of: 10 }), { from: 4, to: 10, partial: true });
  assert.equal(keptExons("5", { kind: "outside", of: 3 }), null);
});

test("genesAt: the gene's region comes along when exons are known", () => {
  const table = { ...GENES, exons: [[100, 120, 180, 200], [150, 400], [1000, 2000]] };
  const [a] = genesAt(table, 151).inside;                 // base 150: in A's intron
  assert.deepEqual(a.region, { kind: "intron", number: 1, of: 2 });
});


// ═════════════════════════════════════════════════════════════════
//  Filters (sv-filters.js): type, reads per carrier, size, n=
// ═════════════════════════════════════════════════════════════════
import {
  applyFilters, DEFAULT_FILTERS, filtersFrom, filtersToParts,
} from "../js/sv-filters.js";

// Three events: a 5 kb deletion in S1 (strong) and S2 (weak), a 2 Mb
// inversion in S1, and a translocation in S2 with no split reads
const FILTER_EVENTS = [
  { key: "del", type: "DEL", a: { chrom: "chr1", pos: 1000 }, b: { chrom: "chr1", pos: 6000 },
    carriers: [{ sample: "S1", pr: [10, 8], sr: [9, 6] }, { sample: "S2", pr: [10, 2], sr: [9, 1] }] },
  { key: "inv", type: "INV", a: { chrom: "chr3", pos: 0 }, b: { chrom: "chr3", pos: 2_000_000 },
    carriers: [{ sample: "S1", pr: [5, 4], sr: [5, 3] }] },
  { key: "bnd", type: "BND", a: { chrom: "chr9", pos: 1 }, b: { chrom: "chr22", pos: 1 },
    carriers: [{ sample: "S2", pr: [5, 12], sr: null }] },
];
const keysOf = (events) => events.map((e) => e.key);

test("filters: reads are judged per carrier", () => {
  const strong = applyFilters(FILTER_EVENTS, { ...DEFAULT_FILTERS, minSplit: 3 });
  assert.deepEqual(keysOf(strong), ["del", "inv"]);                 // bnd: no split reads at all
  assert.deepEqual(strong[0].carriers.map((c) => c.sample), ["S1"]); // S2's 1 split read isn't enough
  assert.equal(FILTER_EVENTS[0].carriers.length, 2);                // the input is untouched

  // both minimums must hold for the same carrier
  assert.deepEqual(keysOf(applyFilters(FILTER_EVENTS, { ...DEFAULT_FILTERS, minSplit: 3, minPairs: 5 })), ["del"]);
});

test("filters: type and size (translocations have no size)", () => {
  assert.deepEqual(keysOf(applyFilters(FILTER_EVENTS, { ...DEFAULT_FILTERS, types: ["DEL", "BND"] })), ["del", "bnd"]);
  assert.deepEqual(keysOf(applyFilters(FILTER_EVENTS, { ...DEFAULT_FILTERS, minSize: 1e6 })), ["inv", "bnd"]);
  assert.deepEqual(applyFilters(FILTER_EVENTS, { ...DEFAULT_FILTERS, types: [] }), []);
});

test("filters: 'seen in at least n samples' counts the cohort's samples", () => {
  assert.deepEqual(keysOf(buildSvView(FILTER_EVENTS, ["S1", "S2"], { minSamples: 2 }).events), ["del"]);
  assert.deepEqual(keysOf(buildSvView(FILTER_EVENTS, ["S1"], { minSamples: 2 }).events), []);
});

test("filters: the address round-trips, defaults left out, junk ignored", () => {
  const f = { ...DEFAULT_FILTERS, types: ["DEL", "INV"], minSplit: 3, minSamples: 2, minSize: 1e5 };
  const parts = filtersToParts(f);
  assert.deepEqual(parts, ["types=DEL,INV", "sr=3", "n=2", "size=100000"]);
  const get = (key) => parts.find((p) => p.startsWith(`${key}=`))?.split("=")[1] ?? null;
  assert.deepEqual(filtersFrom(get), f);
  assert.deepEqual(filtersToParts(DEFAULT_FILTERS), []);
  assert.deepEqual(filtersFrom((key) => ({ sr: "-2", n: "0", types: "DEL,XYZ" })[key] ?? null),
                   { ...DEFAULT_FILTERS, types: ["DEL"] });
});

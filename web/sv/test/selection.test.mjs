// ═════════════════════════════════════════════════════════════════
//  selection.test.mjs · The @sv: cohort rule (sv/js/selection.js)
//
//  Run:   node --test web/sv/test/
//
//    1. rule ⇄ args        ends in genome order; read minimums optional
//    2. who it picks       either orientation; read minimums per carrier
//    3. the label          what the banner item says
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  endsInOrder, isRuleEvent, parseSvRule, samplesForSvRule, svRuleArgs, svRuleLabel,
} from "../js/selection.js";
import { parseSvVcf } from "../js/sv-vcf.js";
import { makeRuleText, parseRuleText } from "../../shared/cohort.js";


// ─────────────────────────────────────────────────────────────────
//  Hand-made events: one translocation stored "backwards" (chr22
//  first), and one deletion. Carriers with their [ref, alt] reads.
// ─────────────────────────────────────────────────────────────────
const carrier = (sample, sr, pr) => ({ sample, sr, pr });
const T922 = {
  type: "BND",
  a: { chrom: "chr22", pos: 23291005 },
  b: { chrom: "chr9", pos: 130840112 },
  carriers: [carrier("S1", [20, 9], [30, 11]), carrier("S2", [25, 1], [20, 2]), carrier("S3", null, [10, 6])],
};
const DEL = {
  type: "DEL",
  a: { chrom: "chr21", pos: 38380000 },
  b: { chrom: "chr21", pos: 41510000 },
  carriers: [carrier("S4", [10, 5], [10, 5])],
};


// ═════════════════════════════════════════════════════════════════
//  1. Rule ⇄ args
// ═════════════════════════════════════════════════════════════════
test("endsInOrder: chromosome first (chr9 before chr22), then position", () => {
  assert.deepEqual(endsInOrder(T922.a, T922.b),
    [{ chrom: "chr9", pos: 130840112 }, { chrom: "chr22", pos: 23291005 }]);
  assert.deepEqual(endsInOrder({ chrom: "chr1", pos: 50 }, { chrom: "chr1", pos: 10 }),
    [{ chrom: "chr1", pos: 10 }, { chrom: "chr1", pos: 50 }]);
});

test("svRuleArgs: same text whichever way round the event is stored", () => {
  const flipped = { ...T922, a: T922.b, b: T922.a };
  assert.deepEqual(svRuleArgs(T922), ["BND", "chr9", "130840112", "chr22", "23291005"]);
  assert.deepEqual(svRuleArgs(flipped), svRuleArgs(T922));
});

test("svRuleArgs: read minimums only when one is on", () => {
  assert.equal(svRuleArgs(DEL, { minSplit: 0, minPairs: 0 }).length, 5);
  assert.deepEqual(svRuleArgs(DEL, { minSplit: 3, minPairs: 0 }).slice(5), ["3", "0"]);
});

test("parseSvRule: reverses svRuleArgs, through the URL text too", () => {
  const args = svRuleArgs(DEL, { minSplit: 3, minPairs: 5 });
  const text = makeRuleText("sv", args);
  assert.equal(text, "@sv:DEL,chr21,38380000,chr21,41510000,3,5");
  assert.deepEqual(parseSvRule(parseRuleText(text).args), {
    type: "DEL",
    ends: [{ chrom: "chr21", pos: 38380000 }, { chrom: "chr21", pos: 41510000 }],
    minSplit: 3,
    minPairs: 5,
  });
});

test("parseSvRule: anything off → null", () => {
  for (const bad of [
    ["INS", "chr1", "1", "chr1", "9"],              // a type the page doesn't draw
    ["DEL", "chrM", "1", "chr1", "9"],              // off the 24 chromosomes
    ["DEL", "chr1", "0", "chr1", "9"],              // positions are one-based
    ["DEL", "chr1", "1.5", "chr1", "9"],            // whole numbers only
    ["DEL", "chr1", "1", "chr1"],                   // too short
    ["DEL", "chr1", "1", "chr1", "9", "3"],         // one read minimum without the other
    ["DEL", "chr1", "1", "chr1", "9", "-1", "0"],   // negative
  ]) {
    assert.equal(parseSvRule(bad), null, bad.join(","));
  }
});


// ═════════════════════════════════════════════════════════════════
//  2. Who it picks
// ═════════════════════════════════════════════════════════════════
test("isRuleEvent: same type and ends, either orientation", () => {
  const rule = parseSvRule(svRuleArgs(T922));
  assert.ok(isRuleEvent(T922, rule));
  assert.ok(isRuleEvent({ ...T922, a: T922.b, b: T922.a }, rule));
  assert.ok(!isRuleEvent({ ...T922, type: "INV" }, rule));                      // another type
  assert.ok(!isRuleEvent({ ...T922, a: { ...T922.a, pos: 23291006 } }, rule));  // one base off
});

test("samplesForSvRule: every carrier, or those reaching the read minimums", () => {
  const events = [T922, DEL];
  const any = parseSvRule(svRuleArgs(T922));
  assert.deepEqual([...samplesForSvRule(events, any)], ["S1", "S2", "S3"]);

  // ≥ 3 split reads: S2 has 1, S3 has none (an imprecise call: missing counts as 0)
  const strict = parseSvRule(svRuleArgs(T922, { minSplit: 3, minPairs: 0 }));
  assert.deepEqual([...samplesForSvRule(events, strict)], ["S1"]);

  // an event that isn't there picks nobody
  const gone = parseSvRule(["DEL", "chr2", "1", "chr2", "9"]);
  assert.deepEqual([...samplesForSvRule(events, gone)], []);
});


// ═════════════════════════════════════════════════════════════════
//  3. The label
// ═════════════════════════════════════════════════════════════════
test("svRuleLabel: translocations by their t(); the rest by span and size", () => {
  assert.equal(svRuleLabel(parseSvRule(svRuleArgs(T922))),
    "SV t(9;22): chr9:130,840,112 · chr22:23,291,005");
  assert.equal(svRuleLabel(parseSvRule(svRuleArgs(DEL))),
    "SV deletion, chr21:38,380,000–41,510,000 (3.13 Mb)");
  assert.equal(svRuleLabel(parseSvRule(svRuleArgs(DEL, { minSplit: 3, minPairs: 5 }))),
    "SV deletion, chr21:38,380,000–41,510,000 (3.13 Mb) (split reads ≥ 3, read pairs ≥ 5)");
  assert.equal(svRuleLabel(parseSvRule(["BND", "chr3", "10", "chr3", "1010"])),
    "SV breakend pair, chr3:10–1,010 (1.00 kb)");
});

// ═════════════════════════════════════════════════════════════════
//  selection.test.mjs · "Use these samples": the CN cohort rule
//
//  Run:   node --test web/cn-portal/test/
//
//  THE KEY GUARANTEE (§2): the rule picks EXACTLY the samples the
//  samples panel lists for that window, caller and direction.
//  §3 runs the whole path (cohort= text → rows) on the demo data.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  cnRuleArgs, cnRuleLabel, evaluateRule, parseCnRule, samplesInWindow, useManifest,
} from "../js/selection.js";
import { membersInWindow } from "../js/data.js";
import { makeRuleText, rowsMatching } from "../../shared/cohort.js";
import { resolveCohortText } from "../../shared/selections.js";

const DEMO = new URL("../data/demo/", import.meta.url);
const read = (url) => JSON.parse(readFileSync(url));
const manifest = read(new URL("manifest.json", DEMO));
manifest.baseUrl = DEMO;                         // what loadManifest would set
const cohort = read(new URL("../../data/demo/cohort.json", import.meta.url));
const callsFor = (callerId, chrom) => {
  const caller = manifest.callers.find((c) => c.id === callerId);
  return read(new URL(caller.calls.replace("{chrom}", chrom), DEMO));
};


// ═════════════════════════════════════════════════════════════════
//  1. Rule ⇄ args
// ═════════════════════════════════════════════════════════════════
test("parseCnRule: the five parts, checked", () => {
  assert.deepEqual(parseCnRule(["cnvkit", "gain", "chr8", "100", "200"]),
    { caller: "cnvkit", direction: "gain", chrom: "chr8", start: 100, end: 200 });
  const bad = [
    ["cnvkit", "gain", "chr8", "100"],                  // too few
    ["cnvkit", "up", "chr8", "100", "200"],             // not a direction
    ["cnvkit", "gain", "chr8", "200", "100"],           // backwards
    ["cnvkit", "gain", "chr8", "100", "100"],           // empty
    ["cnvkit", "gain", "chr8", "1.5", "200"],           // not whole bases
    ["cnvkit", "gain", "chr8", "-5", "200"],            // negative
  ];
  for (const args of bad) assert.equal(parseCnRule(args), null, args.join(","));
});

test("cnRuleArgs rounds the window OUTWARD", () => {
  assert.deepEqual(cnRuleArgs({ caller: "cnvkit", direction: "both", chrom: "chr7", start: 10.7, end: 20.2 }),
    ["cnvkit", "both", "chr7", "10", "21"]);
});

test("cnRuleLabel: readable, with enough decimals", () => {
  const rule = { caller: "cnvkit", direction: "gain", chrom: "chr8", start: 100_000_000, end: 101_000_000 };
  assert.equal(cnRuleLabel(rule, "CNVkit"), "CNVkit gain in chr8:100.0–101.0 Mb");
  assert.equal(cnRuleLabel({ ...rule, direction: "both", end: 100_250_000 }, "CNVkit"),
    "CNVkit gain or loss in chr8:100.000–100.250 Mb");
});


// ═════════════════════════════════════════════════════════════════
//  2. The rule = what the samples panel lists
// ═════════════════════════════════════════════════════════════════
test("samplesInWindow equals the samples panel's list, for every direction", () => {
  const calls = callsFor("cnvkit", "chr8");
  const window = { start: 100_000_000, end: 120_000_000 };
  for (const [direction, dirs] of [["gain", ["gain"]], ["loss", ["loss"]], ["both", ["loss", "gain"]]]) {
    const panel = new Set(membersInWindow(calls, window.start, window.end, dirs).map((m) => m.sample_id));
    const rule = samplesInWindow(calls, { ...window, direction });
    assert.deepEqual([...rule].sort(), [...panel].sort(), direction);
  }
});

test("only profiled samples can match", () => {
  const calls = callsFor("dragen", "chr8");
  const picked = samplesInWindow(calls, { start: 0, end: 150_000_000, direction: "both" });
  const status = cohort.samples["cn:dragen"];
  for (const id of picked) {
    assert.equal(status[cohort.samples.sample_id.indexOf(id)], "profiled", id);
  }
});


// ═════════════════════════════════════════════════════════════════
//  3. The whole path, on the demo: text → evaluator → rows
// ═════════════════════════════════════════════════════════════════
//
//  The evaluator fetches calls through data.js. Node's fetch can't
//  read files, so for these tests fetch reads them from disk.
globalThis.fetch = async (url) => ({ ok: true, json: async () => read(url) });
useManifest(manifest);

test("evaluateRule: label and samples; unknown caller or chromosome → null", async () => {
  const result = await evaluateRule(["cnvkit", "gain", "chr8", "100000000", "120000000"]);
  assert.equal(result.label, "CNVkit gain in chr8:100.0–120.0 Mb");
  assert.ok(result.samples.size > 50, "8q gain is common in the demo");
  assert.equal(await evaluateRule(["nope", "gain", "chr8", "1", "2"]), null);
  assert.equal(await evaluateRule(["cnvkit", "gain", "chr99", "1", "2"]), null);
});

test("resolveCohortText: a CN rule AND a field, applied to cohort.json", async () => {
  const rule = makeRuleText("cn", ["cnvkit", "gain", "chr8", "100000000", "120000000"]);
  const { filter, rules, tidyText } = await resolveCohortText(cohort, `classification:Subtype%20B;${rule}`);
  const rows = rowsMatching(cohort, filter);
  const picked = rules[0].samples;

  assert.ok(rows.length > 0);
  for (const i of rows) {
    assert.equal(cohort.samples.classification[i], "Subtype B");
    assert.ok(picked.has(cohort.samples.sample_id[i]));
  }
  // every Subtype B sample with the gain is in: nothing extra dropped
  const expected = cohort.samples.sample_id.filter((id, i) =>
    cohort.samples.classification[i] === "Subtype B" && picked.has(id)).length;
  assert.equal(rows.length, expected);
  assert.equal(tidyText, `classification:Subtype%20B;${rule}`);
});

test("resolveCohortText: a rule that doesn't fit is dropped from the tidy text", async () => {
  const { rules, tidyText } = await resolveCohortText(cohort, "tissue:primary;@cn:nope,gain,chr8,1,2;@mut:x");
  assert.deepEqual(rules, []);
  assert.equal(tidyText, "tissue:primary");
});

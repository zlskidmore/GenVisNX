// ═════════════════════════════════════════════════════════════════
//  selection.test.mjs · "Use these samples": the CN cohort rule
//
//  Run:   node --test web/cn-portal/test/
//
//  THE KEY GUARANTEE (§2): the rule picks EXACTLY the samples the
//  samples panel lists for that window, caller and direction.
//  §3 runs the whole path (cohort= text → rows) on the demo.
// ═════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  cnRuleArgs, cnRuleLabel, evaluateRule, parseCnRule, samplesInWindow, useManifest,
} from "../js/selection.js";
import { membersInWindow } from "../js/data.js";
import { makeRuleText, rowsMatching } from "../../shared/cohort.js";
import { resolveCohortText } from "../../shared/selections.js";
import { CALLER, CALLS, COHORT, MANIFEST } from "./demo-cohort.mjs";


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
  const calls = CALLS.chr7;
  const window = { start: 55_000_000, end: 56_000_000 };                // around EGFR
  for (const [direction, dirs] of [["gain", ["gain"]], ["loss", ["loss"]], ["both", ["loss", "gain"]]]) {
    const panel = new Set(membersInWindow(calls, window.start, window.end, dirs).map((m) => m.sample_id));
    const rule = samplesInWindow(calls, { ...window, direction });
    assert.deepEqual([...rule].sort(), [...panel].sort(), direction);
  }
});

test("samplesInWindow: filtered calls never count", () => {
  const calls = {
    sample_id: ["A", "B"], start: [0, 0], end: [10, 10], direction: ["gain", "gain"], filter: ["PASS", "lowQual"],
  };
  assert.deepEqual([...samplesInWindow(calls, { start: 0, end: 10, direction: "gain" })], ["A"]);
});


// ═════════════════════════════════════════════════════════════════
//  3. The whole path, on the demo: text → evaluator → rows
// ═════════════════════════════════════════════════════════════════
//
//  The evaluator fetches calls through data.js. There's no server in
//  these tests, so fetch answers from the demo's files instead.
globalThis.fetch = async (url) => ({ ok: true, json: async () => CALLS[/(chr\w+)\.json$/.exec(String(url))[1]] });
useManifest(MANIFEST);
const ARGS = [CALLER, "gain", "chr7", "55000000", "56000000"];

test("evaluateRule: label and samples; unknown caller or chromosome → null", async () => {
  const result = await evaluateRule(ARGS);
  assert.equal(result.label, "DRAGEN gain in chr7:55.0–56.0 Mb");
  assert.ok(result.samples.size > 0 && result.samples.size < COHORT.samples.sample_id.length);
  assert.equal(await evaluateRule(["nope", "gain", "chr2", "1", "2"]), null);
  assert.equal(await evaluateRule([CALLER, "gain", "chr99", "1", "2"]), null);
});

test("resolveCohortText: a CN rule AND a field, applied to the cohort", async () => {
  const rule = makeRuleText("cn", ARGS);
  const { filter, rules, tidyText } = await resolveCohortText(COHORT, `cancer_type:CRC;${rule}`);
  const rows = rowsMatching(COHORT, filter);
  const picked = rules[0].samples;

  assert.ok(rows.length > 0);
  for (const i of rows) {
    assert.equal(COHORT.samples.cancer_type[i], "CRC");
    assert.ok(picked.has(COHORT.samples.sample_id[i]));
  }
  // every CRC sample with the gain is in: nothing extra dropped
  const expected = COHORT.samples.sample_id.filter((id, i) =>
    COHORT.samples.cancer_type[i] === "CRC" && picked.has(id)).length;
  assert.equal(rows.length, expected);
  assert.equal(tidyText, `cancer_type:CRC;${rule}`);
});

test("resolveCohortText: a rule that doesn't fit is dropped from the tidy text", async () => {
  const { rules, tidyText } = await resolveCohortText(COHORT, "tissue:primary;@cn:nope,gain,chr8,1,2;@mut:x");
  assert.deepEqual(rules, []);
  assert.equal(tidyText, "tissue:primary");
});

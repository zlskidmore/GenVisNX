// ═════════════════════════════════════════════════════════════════
//  format.test.mjs · The CN page's one mb() and one pct()
//  Run:  node --test web/cn-portal/test/
// ═════════════════════════════════════════════════════════════════
import { test } from "node:test";
import assert from "node:assert/strict";
import { mb, pct } from "../js/format.js";


// ── mb: megabases, 2 decimals unless told otherwise ─────────────
test("mb: 2 decimals by default, any number on request", () => {
  assert.equal(mb(140_123_456), "140.12");
  assert.equal(mb(140_123_456, 1), "140.1");
  assert.equal(mb(140_123_456, 3), "140.123");
  assert.equal(mb(0), "0.00");
});

test("mb: a thousands comma past 1,000 Mb", () => {
  assert.equal(mb(1_234_500_000, 1), "1,234.5");
});


// ── pct: whole percent, and a dash for 0 of 0 ───────────────────
test("pct: rounds to a whole percent", () => {
  assert.equal(pct(0.183), "18%");
  assert.equal(pct(1), "100%");
});

test("pct: NaN (0 of 0) is a dash, not 'NaN%'", () => {
  assert.equal(pct(0 / 0), "–");
});

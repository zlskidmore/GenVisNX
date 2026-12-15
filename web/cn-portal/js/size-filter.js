// ═════════════════════════════════════════════════════════════════
//  size-filter.js · "Minimum size": leave small gains and losses out
// ═════════════════════════════════════════════════════════════════
//
//  WHY
//    Callers report many short, false events next to centromeres and
//    chromosome ends, where reads map badly. The same ones turn up in
//    nearly every sample, and bury the real peaks.
//
//  WHAT'S MEASURED: THE EVENT, NOT THE SEGMENT
//    A caller can split ONE loss into touching segments. Here the
//    middle piece is deeper (0 copies, inside a 1-copy loss):
//
//        segments    [── 8 Mb ──)[1 Mb)[── 6 Mb ──)
//        event       [────────── 15 Mb ───────────)
//
//    Judged alone, the 1 Mb piece would go, leaving a hole in the very
//    spot that matters most. So we join a sample's touching segments
//    of the same direction first (as the counting does), and keep or
//    drop the whole event.
//
//  HOW: small calls get a `filter` label ("under 5 Mb"), so everything
//  that already knows about filtered calls just works. isCounted() says
//  no, and the panels draw them hollow. Nothing is deleted.
//
//  It's one control, so every count must agree: the plot, the samples
//  list, the log2 panel and "Use these samples" all load their calls
//  through loadCountedCalls() below.
//
//  §1-2 are PURE. Tested by  node --test web/cn-portal/test/
// ═════════════════════════════════════════════════════════════════

import { isCounted, loadCalls } from "./data.js";


// ─────────────────────────────────────────────────────────────────
//  1. Sizes in words, and from the input box
// ─────────────────────────────────────────────────────────────────

// 5000000 → "5 Mb";  250000 → "0.25 Mb"
export const sizeText = (bp) => `${bp / 1e6} Mb`;

// What you typed, in Mb → bases. Blank, negative or not a number → 0 (off).
export function sizeFromMb(text) {
  const bp = Math.round(Number(text) * 1e6);
  return Number.isFinite(bp) && bp > 0 ? bp : 0;
}


// ─────────────────────────────────────────────────────────────────
//  2. Label the small events
// ─────────────────────────────────────────────────────────────────
//
//  calls    one chromosome, columnar: { sample_id, start, end, direction, filter }
//  minSize  in bases; 0 = keep everything
//
//  Returns the same calls with a new `filter` column. Calls the caller
//  itself filtered keep their own label, and don't join events up.
// ─────────────────────────────────────────────────────────────────
export function labelSmallEvents(calls, minSize) {
  if (!minSize) return calls;

  // ── a. Counted calls, grouped by sample and direction ─────────
  const groups = new Map();                          // "S001|loss" → [row numbers]
  for (let i = 0; i < calls.start.length; i++) {
    if (!isCounted(calls, i)) continue;
    const key = `${calls.sample_id[i]}|${calls.direction[i]}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }

  // ── b. In each group, join touching calls into events ─────────
  const filter = [...calls.filter];
  const label = `under ${sizeText(minSize)}`;
  const finish = (event) => {
    if (event.end - event.start >= minSize) return;  // big enough: leave it
    for (const i of event.rows) filter[i] = label;
  };
  for (const rows of groups.values()) {
    rows.sort((i, j) => calls.start[i] - calls.start[j]);
    let event = null;                                // { start, end, rows }
    for (const i of rows) {
      if (event && calls.start[i] <= event.end) {    // touches or overlaps: same event
        event.end = Math.max(event.end, calls.end[i]);
        event.rows.push(i);
      } else {
        if (event) finish(event);
        event = { start: calls.start[i], end: calls.end[i], rows: [i] };
      }
    }
    finish(event);
  }
  return { ...calls, filter };
}


// ─────────────────────────────────────────────────────────────────
//  3. Load one chromosome's calls, with the small ones labelled
// ─────────────────────────────────────────────────────────────────
export async function loadCountedCalls(manifest, callerId, chrom, minSize = 0) {
  return labelSmallEvents(await loadCalls(manifest, callerId, chrom), minSize);
}


// ─────────────────────────────────────────────────────────────────
//  4. Remember the choice in this browser
// ─────────────────────────────────────────────────────────────────
//
//  The address has it (#min=5), so a link keeps it. This is for
//  arriving WITHOUT one, e.g. from the sidebar. Storage can be blocked
//  (private windows); then it's simply not remembered.
// ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = "genvisnx-cn-min-size";

export function rememberedSize() {
  try { return sizeFromMb(localStorage.getItem(STORAGE_KEY)); } catch { return 0; }
}

export function rememberSize(bp) {
  try { localStorage.setItem(STORAGE_KEY, String(bp / 1e6)); } catch { /* not remembered */ }
}

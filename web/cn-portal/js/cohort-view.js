// ═════════════════════════════════════════════════════════════════
//  cohort-view.js · The CN data for ONLY the samples in the cohort
// ═════════════════════════════════════════════════════════════════
//
//  THE IDEA
//    The home page chooses a cohort (#cohort=classification:Subtype%20B).
//    This file turns the CN data into what it would be if those were
//    the only samples ever profiled:
//
//      calls/<caller>/<chrom>.json ──► restrictCalls() ──► calls of cohort samples
//                                                │
//                                                ▼
//                                      recurrenceFromCalls()
//                                                │
//      cohort.json ──► cohortCounts() ──► N      ▼
//                     (profiled in cohort)   recurrence for the cohort
//
//    The rest of the page doesn't know the difference: it gets a
//    recurrence, an N and calls, exactly like before. With no filter,
//    the precomputed recurrence file is used as it always was.
//
//    The cohort may include module SELECTIONS ("@cn:…" rules, such as
//    "samples with a CNVkit gain in chr8:100–101 Mb"). They're applied
//    by shared/selections.js like everywhere else, so a selection made
//    here narrows this page too.
//
//  ONE COUNTING RULE
//    recurrenceFromCalls() decides what counts with isCounted() from
//    data.js, the same function the samples panel uses, which mirrors
//    the engine's is_counted_expr(). The tests check that, over every
//    sample, it reproduces recurrence/<caller>.json EXACTLY, row for row.
//
//  The functions in §1–3 are PURE (no fetch, no page), so they run in
//  Node:   node --test web/cn-portal/test/
// ═════════════════════════════════════════════════════════════════

import { isCounted, loadRecurrence } from "./data.js";
import { loadCountedCalls } from "./size-filter.js";
import { coverageColumn, isFiltered, loadCohort, rowsMatching } from "../../shared/cohort.js";
import { resolveCohortText } from "../../shared/selections.js";


// ─────────────────────────────────────────────────────────────────
//  1. Keep only some samples' calls
// ─────────────────────────────────────────────────────────────────
//
//  calls  columnar: { sample_id: [...], start: [...], end: [...], ... }
//  keep   a Set of sample IDs
//
//  Returns a NEW object with the same columns, only the kept rows.
//  Like dt[sample_id %in% keep] (every column, same order).
// ─────────────────────────────────────────────────────────────────
export function restrictCalls(calls, keep) {
  const rows = [];
  for (let i = 0; i < calls.sample_id.length; i++) {
    if (keep.has(calls.sample_id[i])) rows.push(i);
  }
  const out = {};
  for (const [column, values] of Object.entries(calls)) {
    out[column] = rows.map((i) => values[i]);
  }
  return out;
}


// ─────────────────────────────────────────────────────────────────
//  2. Recurrence from calls: union per sample, then sweep
// ─────────────────────────────────────────────────────────────────
//
//  The same four steps as the engine (cn_recurrence.py):
//
//   1. keep calls that count (isCounted: passed filter, gain or loss)
//   2. per sample and direction, MERGE overlapping or touching calls,
//      so one sample is one vote, however its caller split the event
//
//        sample S1, loss:   [10────40)
//                                [29──35)          [60──70)
//        merged:            [10────40)             [60──70)
//
//   3. each merged interval: +1 at its start, −1 at its end
//   4. sort the positions; a running total gives the count over
//      [pos, next pos). EVERY position is kept, even where the count
//      doesn't change (one sample ends where another starts), so the
//      set of samples inside any row never changes. Rows where gain
//      and loss are both 0 are left out: the page treats gaps as 0.
//
//  Input:  { chr1: calls, chr2: calls, ... }  (one chromosome each)
//  Output: { chromosomes: { chr1: { start, end, gain, loss }, ... } }
//          A chromosome with no counted calls is left out.
// ─────────────────────────────────────────────────────────────────

// [[10, 40], [29, 35], [60, 70]] → [[10, 40], [60, 70]]
export function unionIntervals(intervals) {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);   // overlaps or touches
    else merged.push([start, end]);
  }
  return merged;
}

// Recount recurrence from the calls of the samples in the cohort:
// the same answer the engine gives for everyone, for any subset
export function recurrenceFromCalls(callsByChrom) {
  const chromosomes = {};

  for (const [chrom, calls] of Object.entries(callsByChrom)) {
    // ── 1 + 2. counted calls, grouped by sample and direction ────
    const groups = new Map();                       // "S001|loss" → [[start, end], ...]
    for (let i = 0; i < calls.start.length; i++) {
      if (!isCounted(calls, i)) continue;
      const key = `${calls.sample_id[i]}|${calls.direction[i]}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([calls.start[i], calls.end[i]]);
    }
    if (groups.size === 0) continue;                // nothing counted here

    // ── 3. +1 / −1 at each merged interval's ends ───────────────
    const deltas = new Map();                       // position → { gain, loss, loh }
    const bump = (pos, direction, by) => {
      if (!deltas.has(pos)) deltas.set(pos, { gain: 0, loss: 0, loh: 0 });
      deltas.get(pos)[direction] += by;             // a net 0 still keeps the position
    };
    for (const [key, intervals] of groups) {
      const direction = key.slice(key.lastIndexOf("|") + 1);
      for (const [start, end] of unionIntervals(intervals)) {
        bump(start, direction, +1);
        bump(end, direction, -1);
      }
    }

    // ── 4. running totals between consecutive positions ──────────
    const positions = [...deltas.keys()].sort((a, b) => a - b);
    const cols = { start: [], end: [], gain: [], loss: [], loh: [] };
    let gain = 0;
    let loss = 0;
    let loh = 0;
    for (let k = 0; k < positions.length - 1; k++) {
      gain += deltas.get(positions[k]).gain;
      loss += deltas.get(positions[k]).loss;
      loh += deltas.get(positions[k]).loh;
      if (gain === 0 && loss === 0 && loh === 0) continue;
      cols.start.push(positions[k]);
      cols.end.push(positions[k + 1]);
      cols.gain.push(gain);
      cols.loss.push(loss);
      cols.loh.push(loh);
    }
    chromosomes[chrom] = cols;
  }

  return { chromosomes };
}


// ─────────────────────────────────────────────────────────────────
//  3. Who's in the cohort, per caller (from cohort.json)
// ─────────────────────────────────────────────────────────────────
//
//  rows  row numbers of cohort.json that pass the filter
//
//  For each caller: profiled and failed samples IN THE COHORT. The
//  profiled count is the new denominator N: "18 of 145", not "of 494".
// ─────────────────────────────────────────────────────────────────
export function cohortCounts(cohort, rows, callerId) {
  const status = cohort.samples[coverageColumn("cn", callerId)] ?? [];
  let profiled = 0;
  let failed = 0;
  for (const i of rows) {
    if (status[i] === "profiled") profiled += 1;
    else if (status[i] === "failed") failed += 1;
  }
  return { profiled, failed };
}


// ─────────────────────────────────────────────────────────────────
//  4. Put it together for the page (loads files; not pure)
// ─────────────────────────────────────────────────────────────────
//
//  Returns everything render() needs for one caller and one cohort:
//
//    {
//      filtered:  true / false
//      cohortText the tidy cohort text ("" when not filtered)
//      filter, cohort     the parsed filter and cohort.json (when filtered)
//      rules      the module selections in it, evaluated (when filtered)
//      nSamples, nTotal   samples in the cohort / in the sheet (when filtered)
//      counts:    { cnvkit: { profiled, failed }, dragen: … }   every caller
//      recurrence the counts the plot draws
//      callsFor(chrom) → the calls the samples panel lists (async)
//    }
//
//  With a minimum size, the precomputed recurrence no longer applies, so
//  it's recounted from the calls even when every sample is in.
//
//  Views are cached by caller + filter + minimum size, so Back / Forward and caller
//  switches don't recompute. Computing one loads every chromosome's
//  calls for that caller (24 small files, then cached by data.js).
// ─────────────────────────────────────────────────────────────────
const viewCache = new Map();

// The view for one caller + cohort, computed once and then cached
export function loadCohortView(manifest, callerId, cohortText, minSize = 0) {
  const key = `${callerId}|${cohortText}|${minSize}`;
  if (!viewCache.has(key)) viewCache.set(key, buildView(manifest, callerId, cohortText, minSize));
  return viewCache.get(key);
}

// Work the view out: who's in the cohort, how many were profiled, and
// the recurrence for just them
async function buildView(manifest, callerId, cohortText, minSize) {
  // ── every chromosome's calls, small ones labelled: { chr1: calls, … }
  const allCalls = async () => Object.fromEntries(await Promise.all(
    manifest.chromosomes.map(async ({ chrom }) =>
      [chrom, await loadCountedCalls(manifest, callerId, chrom, minSize)])));

  // ── a. no cohort in the URL: the whole callset, as before ─────
  const everyone = async () => {
    const calls = minSize ? await allCalls() : null;   // no size limit: no need to load them
    return {
      filtered: false,
      cohortText: "",
      counts: Object.fromEntries(manifest.callers.map((c) =>
        [c.id, { profiled: c.n_profiled, failed: c.n_failed }])),
      recurrence: calls ? recurrenceFromCalls(calls) : await loadRecurrence(manifest, callerId),
      callsFor: async (chrom) => calls?.[chrom] ?? loadCountedCalls(manifest, callerId, chrom),
    };
  };
  if (!cohortText) return everyone();

  // ── b. read the cohort (fields + selections) against the sheet ─
  const cohort = await loadCohort();
  const { filter, rules, tidyText } = await resolveCohortText(cohort, cohortText);
  if (!isFiltered(filter)) return everyone();          // nothing recognisable: everyone
  const rows = rowsMatching(cohort, filter);
  const keep = new Set(rows.map((i) => cohort.samples.sample_id[i]));

  // ── c. every chromosome's calls, trimmed to the cohort ────────
  const restricted = {};
  for (const [chrom, calls] of Object.entries(await allCalls())) {
    restricted[chrom] = restrictCalls(calls, keep);
  }

  return {
    filtered: true,
    cohortText: tidyText,
    filter,
    rules,
    cohort,
    nSamples: rows.length,
    nTotal: cohort.samples.sample_id.length,
    counts: Object.fromEntries(manifest.callers.map((c) => [c.id, cohortCounts(cohort, rows, c.id)])),
    recurrence: recurrenceFromCalls(restricted),
    callsFor: async (chrom) => restricted[chrom],
  };
}

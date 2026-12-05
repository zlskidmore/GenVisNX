// ═════════════════════════════════════════════════════════════════
//  data.js · Loading the cohort, and looking things up in it
// ═════════════════════════════════════════════════════════════════
//
//  Two files describe a cohort (see demo/make_demo.py for how the demo
//  ones are made):
//
//    manifest.json           chromosome layout + one entry per caller
//                            { id, label, n_profiled, n_failed, recurrence }
//
//    recurrence/<id>.json    for each chromosome, four parallel arrays:
//                            { start: [...], end: [...], gain: [...], loss: [...] }
//                            Row i means: over [start[i], end[i]),
//                            gain[i] samples reported a gain and loss[i] a loss.
//                            Gaps between rows mean 0 and 0.
//
//  Coordinates are zero-based, half-open [start, end), like the engine.
//
//  Everything below the loading section is PURE (no D3, no page), so it
//  can be tested in Node:   node --test web/cn-portal/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Loading
// ─────────────────────────────────────────────────────────────────

// Where the manifest lives: ?data=path/to/manifest.json, or the demo
export function manifestUrl() {
  const param = new URLSearchParams(window.location.search).get("data");
  return param ?? "data/demo/manifest.json";
}

export async function loadManifest(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't load ${url} (${response.status})`);
  const manifest = await response.json();

  // Remember the folder, so the recurrence paths inside it resolve correctly
  manifest.baseUrl = new URL(url, window.location.href);
  return manifest;
}

// Recurrence files are fetched once per caller, then kept here
const recurrenceCache = new Map();

export async function loadRecurrence(manifest, callerId) {
  if (!recurrenceCache.has(callerId)) {
    const caller = manifest.callers.find((c) => c.id === callerId);
    const url = new URL(caller.recurrence, manifest.baseUrl);
    const promise = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Couldn't load ${url} (${r.status})`);
      return r.json();
    });
    recurrenceCache.set(callerId, promise);
  }
  return recurrenceCache.get(callerId);
}


// ─────────────────────────────────────────────────────────────────
//  2. Finding the row at a position (binary search)
// ─────────────────────────────────────────────────────────────────
//
//  The rows are sorted by start and never overlap, so we can halve the
//  search each step instead of scanning every row, like findInterval()
//  in R.
//
//      start:  10   25   40
//      end:    25   40   50
//      pos 39 → row 1     pos 40 → row 2     pos 55 → none (-1)
// ─────────────────────────────────────────────────────────────────

// Index of the last row whose start ≤ pos, or -1 if none
export function lastStartAtOrBefore(starts, pos) {
  let lo = 0;
  let hi = starts.length - 1;
  let answer = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;           // middle index (>> 1 halves and rounds down)
    if (starts[mid] <= pos) {
      answer = mid;                       // a candidate; look for a later one
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return answer;
}

// Index of the row that contains pos, or -1 (meaning gain = loss = 0 there)
export function findRow(cols, pos) {
  if (!cols) return -1;
  const i = lastStartAtOrBefore(cols.start, pos);
  return i >= 0 && pos < cols.end[i] ? i : -1;
}


// ─────────────────────────────────────────────────────────────────
//  3. The highest count inside a window
// ─────────────────────────────────────────────────────────────────
//
//  At genome scale one screen pixel covers ~2.5 Mb, which can hold many
//  rows. The plot draws the HIGHEST value in each pixel (so narrow peaks
//  stay visible), and the tooltip reports that same row exactly.
//
//  Returns { n, start, end } for the row with the most samples in
//  direction `key` ("gain" or "loss") overlapping [lo, hi), or n = 0.
// ─────────────────────────────────────────────────────────────────
export function peakInRange(cols, key, lo, hi) {
  const best = { n: 0, start: lo, end: hi };
  if (!cols) return best;

  // first row that could overlap: the one containing lo, or the next one
  let i = Math.max(0, lastStartAtOrBefore(cols.start, lo));
  for (; i < cols.start.length && cols.start[i] < hi; i++) {
    if (cols.end[i] <= lo) continue;               // ends before the window
    if (cols[key][i] > best.n) {
      best.n = cols[key][i];
      best.start = cols.start[i];
      best.end = cols.end[i];
    }
  }
  return best;
}


// ─────────────────────────────────────────────────────────────────
//  4. Genome-wide position → chromosome
// ─────────────────────────────────────────────────────────────────
//  chromosomes: [{ chrom, length, offset }, ...] in genome order
export function chromAt(chromosomes, genomePos) {
  for (const c of chromosomes) {
    if (genomePos >= c.offset && genomePos < c.offset + c.length) return c;
  }
  return null;
}


// ─────────────────────────────────────────────────────────────────
//  5. Summaries for the headline, the y-scale, and the table
// ─────────────────────────────────────────────────────────────────

// Highest fraction of the cohort with a gain OR loss, anywhere
export function cohortMaxFraction(recurrence, nProfiled) {
  let max = 0;
  for (const cols of Object.values(recurrence.chromosomes)) {
    for (let i = 0; i < cols.start.length; i++) {
      max = Math.max(max, cols.gain[i], cols.loss[i]);
    }
  }
  return max / nProfiled;
}

// Round a fraction UP to a tidy axis limit: 0.37 → 0.4, 0.12 → 0.15
export function niceCeil(fraction) {
  const step = fraction > 0.3 ? 0.1 : 0.05;
  const limit = Math.min(1, Math.max(step, Math.ceil(fraction / step) * step));
  return Math.round(limit * 100) / 100;     // 0.15000000000000002 → 0.15 (floating point)
}

// One row per chromosome: its peak gain and peak loss (n, start, end)
export function chromosomePeaks(recurrence, chromosomes) {
  return chromosomes.map((c) => {
    const cols = recurrence.chromosomes[c.chrom];
    return {
      chrom: c.chrom,
      gain: peakInRange(cols, "gain", 0, c.length),
      loss: peakInRange(cols, "loss", 0, c.length),
    };
  });
}

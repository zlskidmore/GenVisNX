// ═════════════════════════════════════════════════════════════════
//  data.js · Loading the cohort, and looking things up in it
// ═════════════════════════════════════════════════════════════════
//
//  Two files describe a cohort (genvisnx-cn makes them:
//  engine/genvisnx/cn_bundle.py):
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

import { noDataText, studyFile } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. Loading
// ─────────────────────────────────────────────────────────────────

// ── Fetch a JSON file ───────────────────────────────────────────
//    Every file this page loads goes through here, so a failure always
//    says which file and why ("Couldn't load …/chr7.json (500)").
//    optional: true turns "404 Not Found" into null instead of an
//    error, for files a cohort may simply not have (evidence, genes).
function fetchJson(url, { optional = false } = {}) {
  return fetch(url).then((response) => {
    if (optional && response.status === 404) return null;
    if (!response.ok) throw new Error(`Couldn't load ${url} (${response.status})`);
    return response.json();
  });
}

// Where the manifest lives: ?data=path/to/manifest.json, or this study's
export function manifestUrl() {
  const param = new URLSearchParams(window.location.search).get("data");
  return param ?? studyFile("cn").href;
}

// The manifest: chromosome layout, callers, and where their files are
export async function loadManifest(url) {
  const manifest = await fetchJson(url, { optional: true });
  if (!manifest) throw new Error(noDataText("copy-number calls", "genvisnx-cn"));

  // Remember the folder, so the recurrence paths inside it resolve correctly
  manifest.baseUrl = new URL(url, window.location.href);
  return manifest;
}

// Recurrence files are fetched once per caller, then kept here
const recurrenceCache = new Map();

// One caller's recurrence for the whole genome (the plot's data)
export async function loadRecurrence(manifest, callerId) {
  if (!recurrenceCache.has(callerId)) {
    const caller = manifest.callers.find((c) => c.id === callerId);
    // the PROMISE is cached, so two quick requests share one download
    recurrenceCache.set(callerId, fetchJson(new URL(caller.recurrence, manifest.baseUrl)));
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
//  stay visible), and the readout reports that same value, and where.
//
//  Returns { n, start, end } for the stretch with the most samples in
//  direction `key` ("gain", "loss" or "loh") overlapping [lo, hi), or
//  n = 0 (also for a file made before CN-LOH, with no loh column).
// ─────────────────────────────────────────────────────────────────
export function peakInRange(cols, key, lo, hi) {
  const best = { n: 0, start: lo, end: hi };
  if (!cols?.[key]) return best;

  // first row that could overlap: the one containing lo, or the next one
  let i = Math.max(0, lastStartAtOrBefore(cols.start, lo));
  let at = -1;                                     // the best row
  for (; i < cols.start.length && cols.start[i] < hi; i++) {
    if (cols.end[i] <= lo) continue;               // ends before the window
    if (cols[key][i] > best.n) {
      best.n = cols[key][i];
      at = i;
    }
  }
  if (at < 0) return best;

  // ── Widen it to the whole plateau ──────────────────────────────
  //   Rows are shared by gains, losses and CN-LOH, so another
  //   direction's breakpoint can cut one flat stretch of THIS direction
  //   into several rows. Join the touching neighbours with the same
  //   count, so "where" is the stretch, not its first sliver.
  let first = at;
  let last = at;
  const same = (j) => cols[key][j] === best.n;
  while (first > 0 && cols.end[first - 1] === cols.start[first] && same(first - 1)) first--;
  while (last < cols.start.length - 1 && cols.start[last + 1] === cols.end[last] && same(last + 1)) last++;
  best.start = cols.start[first];
  best.end = cols.end[last];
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

// Highest fraction of the cohort with a call of these directions, anywhere
//   directions  ["gain", "loss"] (the default) or ["loh"]  (kinds.js)
//   A file made before CN-LOH has no loh column: read as 0.
export function cohortMaxFraction(recurrence, nProfiled, directions = ["gain", "loss"]) {
  let max = 0;
  for (const cols of Object.values(recurrence.chromosomes)) {
    for (const dir of directions) {
      for (const v of cols[dir] ?? []) max = Math.max(max, v);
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

// One row per chromosome: its peak gain, loss and CN-LOH (n, start, end)
export function chromosomePeaks(recurrence, chromosomes) {
  return chromosomes.map((c) => {
    const cols = recurrence.chromosomes[c.chrom];
    return {
      chrom: c.chrom,
      gain: peakInRange(cols, "gain", 0, c.length),
      loss: peakInRange(cols, "loss", 0, c.length),
      loh: peakInRange(cols, "loh", 0, c.length),
    };
  });
}


// ═════════════════════════════════════════════════════════════════
//  6. The calls behind a peak (the drill-down)
// ═════════════════════════════════════════════════════════════════
//
//  calls/<caller>/<chrom>.json holds EVERY call on one chromosome,
//  columnar:  { sample_id, start, end, direction, filter }  (all arrays)
//
//  The samples panel lists the samples with a call in the VISIBLE WINDOW
//  (membersInWindow, below). membersAt answers "who covers exactly this
//  position?". The page no longer asks that, but the tests use it to
//  cross-check the recurrence file against the original calls at every
//  step: the two are computed independently and must agree.
// ─────────────────────────────────────────────────────────────────

const callsCache = new Map();

// One caller's individual calls on one chromosome
export async function loadCalls(manifest, callerId, chrom) {
  const key = `${callerId}/${chrom}`;
  if (!callsCache.has(key)) {
    const caller = manifest.callers.find((c) => c.id === callerId);
    const url = new URL(caller.calls.replace("{chrom}", chrom), manifest.baseUrl);
    callsCache.set(key, fetchJson(url));
  }
  return callsCache.get(key);
}

// ── THE counting rule, the same one the engine uses (is_counted_expr):
//    passed its filter (PASS or empty) AND is a gain, a loss or CN-LOH
//    (the page shows CN-LOH on its own: kinds.js)
const COUNTABLE = new Set(["gain", "loss", "loh"]);

export function isCounted(calls, i) {
  const passed = calls.filter[i] === null || calls.filter[i] === "PASS";
  return passed && COUNTABLE.has(calls.direction[i]);
}

/**
 * The samples with a COUNTED call in `direction` covering `pos`.
 *
 *   covering means  start ≤ pos < end   (half-open, like everything else)
 *
 * Returns one entry per sample (a sample with two overlapping calls is
 * still ONE sample), sorted so similar breakpoints sit together:
 *   [{ sample_id, covering: [call indices], calls: [call indices] }, ...]
 *
 *   covering  the counted calls that contain pos (usually one)
 *   calls     ALL of this sample's calls in this direction on the
 *             chromosome, filtered ones included (drawn faintly)
 */
export function membersAt(calls, pos, direction) {
  // ── 1. Who covers pos? ───────────────────────────────────────
  const covering = new Map();                    // sample_id → [indices]
  for (let i = 0; i < calls.start.length; i++) {
    if (!isCounted(calls, i) || calls.direction[i] !== direction) continue;
    if (calls.start[i] <= pos && pos < calls.end[i]) {
      const id = calls.sample_id[i];
      if (!covering.has(id)) covering.set(id, []);
      covering.get(id).push(i);
    }
  }

  // ── 2. Everything else those samples called in this direction ──
  const members = [...covering.keys()].map((id) => ({ sample_id: id, covering: covering.get(id), calls: [] }));
  const byId = new Map(members.map((m) => [m.sample_id, m]));
  for (let i = 0; i < calls.start.length; i++) {
    const m = byId.get(calls.sample_id[i]);
    if (m && calls.direction[i] === direction) m.calls.push(i);
  }

  // ── 3. Sort: by where the covering call starts, then where it ends
  //       Shared breakpoints line up; broad and focal events separate.
  const startOf = (m) => Math.min(...m.covering.map((i) => calls.start[i]));
  const endOf = (m) => Math.max(...m.covering.map((i) => calls.end[i]));
  members.sort((a, b) =>
    startOf(a) - startOf(b) || endOf(a) - endOf(b) || a.sample_id.localeCompare(b.sample_id)
  );
  return members;
}


// ═════════════════════════════════════════════════════════════════
//  7. One sample's evidence: log2 bins and segments
// ═════════════════════════════════════════════════════════════════
//
//  samples/<caller>/<chrom>/<sample>.json  (path pattern in the manifest)
//
//    { sample_id, chrom, purity,
//      bins:     { start: [...], end: [...], log2: [...] },   the raw measurements
//      segments: { start: [...], end: [...], log2: [...] } }  the caller's levels
//
//  These files are big, so a cohort may not have them for every
//  chromosome. A missing file is
//  NOT an error: loadSample returns null and the page explains.
// ─────────────────────────────────────────────────────────────────

const sampleCache = new Map();
const SAMPLE_CACHE_SIZE = 40;           // keep the last 40 samples in memory

// Where one sample's log2 file for one chromosome lives (null: none made)
export function sampleUrl(manifest, callerId, chrom, sampleId) {
  const caller = manifest.callers.find((c) => c.id === callerId);
  if (!caller.samples) return null;                     // this cohort has no evidence files
  const path = caller.samples.replace("{chrom}", chrom).replace("{sample}", encodeURIComponent(sampleId));
  return new URL(path, manifest.baseUrl);
}

// One sample's log2 evidence on one chromosome, or null if there's none
export async function loadSample(manifest, callerId, chrom, sampleId) {
  const key = `${callerId}/${chrom}/${sampleId}`;
  if (!sampleCache.has(key)) {
    const url = sampleUrl(manifest, callerId, chrom, sampleId);
    // a missing file is fine: evidence is optional, and the page says so
    sampleCache.set(key, url ? fetchJson(url, { optional: true }) : Promise.resolve(null));

    // Forget the oldest entry once the cache is full (a Map keeps
    // insertion order, so the first key is the oldest)
    if (sampleCache.size > SAMPLE_CACHE_SIZE) {
      sampleCache.delete(sampleCache.keys().next().value);
    }
  }
  return sampleCache.get(key);
}

// The segment level at a position, or 0 if no segment covers it.
// (Used to start a new sample's segments where the old ones were.)
export function levelAt(segments, pos) {
  if (!segments) return 0;
  const i = lastStartAtOrBefore(segments.start, pos);
  return i >= 0 && pos < segments.end[i] ? segments.log2[i] : 0;
}

// The bin nearest to a position (for the hover tooltip), or -1
export function nearestBin(bins, pos) {
  if (!bins || bins.start.length === 0) return -1;
  const i = Math.max(0, lastStartAtOrBefore(bins.start, pos));
  // pos is in bin i, or between bin i and bin i+1: pick the closer middle
  const mid = (k) => (bins.start[k] + bins.end[k]) / 2;
  if (i + 1 < bins.start.length && Math.abs(mid(i + 1) - pos) < Math.abs(mid(i) - pos)) return i + 1;
  return i;
}

/**
 * ↑ / ↓ through the list: the sample `step` rows away from `current`.
 *
 *   members  the list on screen (from membersAt)
 *   step     −1 = previous (↑), +1 = next (↓)
 *
 * Stops at the ends (no wrapping, so you notice you've reached the
 * last one). If `current` isn't in the list, ↓ starts at the top and
 * ↑ at the bottom.
 */
export function neighbourSample(members, current, step) {
  if (members.length === 0) return null;
  const i = members.findIndex((m) => m.sample_id === current);
  if (i === -1) return step > 0 ? members[0].sample_id : members[members.length - 1].sample_id;
  const j = Math.min(members.length - 1, Math.max(0, i + step));
  return members[j].sample_id;
}



// ═════════════════════════════════════════════════════════════════
//  8. Annotation for the chromosome track: cytobands + genes
// ═════════════════════════════════════════════════════════════════
//
//  manifest.annotation is a folder (relative to the manifest) made by
//  tools/make_annotation.py:
//
//    cytobands.json        { chr7: { start, end, name, stain, color? }, ... }
//                          (color only when the cytoband file had one)
//    genes/<chrom>.json    { id, name, type, strand, start, end, exons }
//    info.json             { genes_from, cytobands_from, types }
//
//  All optional: a missing file gives null, and the track draws a plain
//  chromosome (no bands) or says that genes aren't available.
// ─────────────────────────────────────────────────────────────────
const annotationCache = new Map();

// One annotation file, relative to the manifest's annotation folder
function annotationFile(manifest, path) {
  if (!manifest.annotation) return Promise.resolve(null);
  const url = new URL(path, new URL(manifest.annotation, manifest.baseUrl));
  if (!annotationCache.has(url.href)) annotationCache.set(url.href, fetchJson(url, { optional: true }));
  return annotationCache.get(url.href);
}

// Everything the chromosome track needs for one chromosome
export async function loadAnnotation(manifest, chrom) {
  const [cytobands, genes, info] = await Promise.all([
    annotationFile(manifest, "cytobands.json"),
    annotationFile(manifest, `genes/${chrom}.json`),
    annotationFile(manifest, "info.json"),
  ]);
  return { bands: cytobands?.[chrom] ?? null, genes, info };
}



/**
 * The samples with at least one COUNTED call overlapping the window
 * [lo, hi), in the chosen direction(s). This is what the samples panel
 * lists, and it changes as you zoom and move.
 *
 *   directions  ["gain", "loss"], ["gain"], ["loss"] or ["loh"]
 *
 *   overlaps means  start < hi  and  end > lo   (half-open on both)
 *
 *        lo                    hi
 *        [─────── window ───────)
 *     ■■■■■■■             ■■■■■■■■■■■     both overlap
 *                                 ■■■■   starts at hi → doesn't
 *
 * Returns one entry per sample, sorted so similar breakpoints sit
 * together:  [{ sample_id, inWindow: [indices], calls: [indices] }, ...]
 *
 *   inWindow  the counted calls overlapping the window
 *   calls     ALL of the sample's calls in these directions on the
 *             chromosome, filtered ones included (drawn outlined)
 */
export function membersInWindow(calls, lo, hi, directions = ["gain", "loss"]) {
  const wanted = new Set(directions);

  // ── 1. Who has a counted call in the window? ────────────────
  const inWindow = new Map();                    // sample_id → [indices]
  for (let i = 0; i < calls.start.length; i++) {
    if (!isCounted(calls, i) || !wanted.has(calls.direction[i])) continue;
    if (calls.start[i] < hi && calls.end[i] > lo) {
      const id = calls.sample_id[i];
      if (!inWindow.has(id)) inWindow.set(id, []);
      inWindow.get(id).push(i);
    }
  }

  // ── 2. All of their calls in these directions (for drawing) ──
  const members = [...inWindow.keys()].map((id) => ({ sample_id: id, inWindow: inWindow.get(id), calls: [] }));
  const byId = new Map(members.map((m) => [m.sample_id, m]));
  for (let i = 0; i < calls.start.length; i++) {
    const m = byId.get(calls.sample_id[i]);
    if (m && wanted.has(calls.direction[i])) m.calls.push(i);
  }

  // ── 3. Sort: losses above gains, then by where the first call in
  //       the window starts, then where it ends. Shared breakpoints
  //       line up as a column; broad events form a staircase.
  const firstIn = (m) => m.inWindow.reduce((best, i) => (calls.start[i] < calls.start[best] ? i : best));
  const order = { loss: 0, gain: 1, loh: 2 };
  members.sort((a, b) => {
    const ia = firstIn(a), ib = firstIn(b);
    return order[calls.direction[ia]] - order[calls.direction[ib]] ||
      calls.start[ia] - calls.start[ib] ||
      calls.end[ia] - calls.end[ib] ||
      a.sample_id.localeCompare(b.sample_id);
  });
  return members;
}

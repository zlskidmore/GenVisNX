// ═════════════════════════════════════════════════════════════════
//  landscape-data.js · Mutations → how high each window's peak is
// ═════════════════════════════════════════════════════════════════
//
//  Cut every chromosome into windows and count the mutations in each:
//
//      mutations     | || |      ||||||||||  |   |  |
//      windows     [    3   |    0   |   11   |  2  ]
//
//      height = mutations ÷ window length in Mb ÷ samples
//             = MUTATIONS PER Mb PER SAMPLE
//
//  Dividing by the samples lets you compare a cohort of 20 with one of
//  200. Dividing by Mb lets you compare one window size with another.
//
//  WINDOWS DON'T MOVE. They start at each chromosome's first base, not
//  at the edge of the screen, so panning never changes a height.
//
//  In R:  mut[, .N, by = .(chrom, window = pos %/% size)]
//
//  PURE: no page, no D3. Tested by  node --test web/mutation-landscape/test/
// ═════════════════════════════════════════════════════════════════

import { CLASSES, OTHER_GROUPS, classify, otherGroup } from "../../mutation/js/consequence.js";


// ─────────────────────────────────────────────────────────────────
//  1. Mutation types: what you can switch on and off
// ─────────────────────────────────────────────────────────────────
export const TYPES = [
  ...CLASSES.map((c) => ({ id: c.id, label: c.label, coding: true })),
  ...OTHER_GROUPS.map((g) => ({ id: g.id, label: g.label, coding: false })),
];
export const ALL_TYPES = TYPES.map((t) => t.id);
export const CODING_TYPES = TYPES.filter((t) => t.coding).map((t) => t.id);
export const NONCODING_TYPES = TYPES.filter((t) => !t.coding).map((t) => t.id);

// "missense_variant" → "missense"     "intron_variant" → "intron"
export const typeOf = (consequence) => classify(consequence) ?? otherGroup(consequence);

// The slider's steps: each about twice the one before
export const WINDOW_SIZES = [1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7];
export const DEFAULT_WINDOW = 1e6;

// 10000 → "10 kb"    2000000 → "2 Mb"
export const sizeText = (bp) => (bp >= 1e6 ? `${bp / 1e6} Mb` : `${bp / 1e3} kb`);


// ─────────────────────────────────────────────────────────────────
//  2. Which mutations count right now?
// ─────────────────────────────────────────────────────────────────
//
//  Two lists of 0s and 1s, so the counting loop below only has to look
//  a number up (it runs millions of times on every move of the slider):
//      kinds[k]    does consequence number k count?
//      who[s]      does sample number s count?
// ─────────────────────────────────────────────────────────────────
export function chooseMutations(landscape, samples, typeIds) {
  const wantedTypes = new Set(typeIds);
  const wantedSamples = new Set(samples);
  return {
    kinds: Uint8Array.from(landscape.consequences, (c) => Number(wantedTypes.has(typeOf(c)))),
    who: Uint8Array.from(landscape.samples, (s) => Number(wantedSamples.has(s))),
    nSamples: landscape.samples.filter((s) => wantedSamples.has(s)).length,
  };
}


// ─────────────────────────────────────────────────────────────────
//  3. Count them, window by window
// ─────────────────────────────────────────────────────────────────
//
//  The last window also takes what's left of the chromosome, so it's
//  one to two windows long. (A sliver of its own would turn a single
//  mutation into a huge rate.)
// ─────────────────────────────────────────────────────────────────
export function countWindows(landscape, chosen, size) {
  const { pos, kind, who } = landscape;
  const { kinds, who: people, nSamples } = chosen;

  const windows = new Map();                           // chrom → Uint32Array of counts
  let total = 0;
  let genome = 0;
  for (const c of landscape.chromosomes) {
    const n = Math.max(1, Math.floor(c.length / size));
    const counts = new Uint32Array(n);
    for (let i = c.start; i < c.start + c.count; i++) {
      if (kinds[kind[i]] && people[who[i]]) {
        counts[Math.min(n - 1, Math.floor(pos[i] / size))] += 1;
        total += 1;
      }
    }
    windows.set(c.chrom, { counts, length: c.length });
    genome += c.length;
  }

  const result = { size, windows, nSamples, total };
  result.average = nSamples ? total / (genome / 1e6) / nSamples : 0;   // over the whole genome
  result.maxIn = new Map();                            // the highest peak, per chromosome
  for (const chrom of windows.keys()) {
    result.maxIn.set(chrom, rate(result, chrom, highestIn(result, chrom, 0, Infinity)));
  }
  result.max = Math.max(...result.maxIn.values());     // …and of them all
  return result;
}

// Where window i starts and ends on its chromosome (zero-based, end excluded)
export function windowSpan(result, chrom, i) {
  const { counts, length } = result.windows.get(chrom);
  return [i * result.size, i === counts.length - 1 ? length : (i + 1) * result.size];
}

// Its height: mutations per Mb per sample
export function rate(result, chrom, i) {
  if (!result.nSamples) return 0;
  const [start, end] = windowSpan(result, chrom, i);
  return result.windows.get(chrom).counts[i] / ((end - start) / 1e6) / result.nSamples;
}

// The windows that touch [lo, hi) on a chromosome: [first, last]
function windowsIn(result, chrom, lo, hi) {
  const n = result.windows.get(chrom).counts.length;
  const clamp = (i) => Math.max(0, Math.min(n - 1, i));
  return [clamp(Math.floor(lo / result.size)), clamp(Math.ceil(hi / result.size) - 1)];
}

// The highest of them
export function highestIn(result, chrom, lo, hi) {
  const [first, last] = windowsIn(result, chrom, lo, hi);
  let best = first;
  for (let i = first; i <= last; i++) {
    if (rate(result, chrom, i) > rate(result, chrom, best)) best = i;
  }
  return best;
}


// ─────────────────────────────────────────────────────────────────
//  4. Windows → one height per pixel column
// ─────────────────────────────────────────────────────────────────
//
//  Zoomed out, hundreds of windows share a pixel: draw the HIGHEST, so a
//  narrow peak is never lost. Zoomed in, one window spans many pixels.
//
//  toPx(bp)        position on this chromosome → pixel
//  pxMin, pxMax    the pixels to fill
//  lo, hi          the part of the chromosome that's on screen
// ─────────────────────────────────────────────────────────────────
export function pixelHeights(result, chrom, toPx, pxMin, pxMax, lo, hi) {
  const heights = new Float32Array(Math.max(0, Math.ceil(pxMax - pxMin)));
  const [first, last] = windowsIn(result, chrom, lo, hi);
  for (let i = first; i <= last; i++) {
    const height = rate(result, chrom, i);
    if (height === 0) continue;
    const [start, end] = windowSpan(result, chrom, i);
    const from = Math.max(0, Math.floor(toPx(start) - pxMin));
    const to = Math.min(heights.length, Math.max(from + 1, Math.ceil(toPx(end) - pxMin)));
    for (let px = from; px < to; px++) heights[px] = Math.max(heights[px], height);
  }
  return heights;
}


// ─────────────────────────────────────────────────────────────────
//  5. One window in detail (for the readout and the table)
// ─────────────────────────────────────────────────────────────────

// The first place in landscape.pos (within one chromosome) at or after bp
function firstAtOrAfter(pos, from, to, bp) {
  while (from < to) {                                  // halve the search each time
    const mid = (from + to) >> 1;
    if (pos[mid] < bp) from = mid + 1; else to = mid;
  }
  return from;
}

export function windowDetail(landscape, chosen, result, chrom, i) {
  const c = landscape.chromosomes.find((info) => info.chrom === chrom);
  const [start, end] = windowSpan(result, chrom, i);
  const samples = new Set();
  const byType = {};
  let n = 0;
  for (let k = firstAtOrAfter(landscape.pos, c.start, c.start + c.count, start);
    k < c.start + c.count && landscape.pos[k] < end; k++) {
    if (!chosen.kinds[landscape.kind[k]] || !chosen.who[landscape.who[k]]) continue;
    n += 1;
    samples.add(landscape.who[k]);
    const type = typeOf(landscape.consequences[landscape.kind[k]]);
    byType[type] = (byType[type] ?? 0) + 1;
  }
  return { chrom, i, start, end, n, nSamples: samples.size, byType, rate: rate(result, chrom, i) };
}

// The k highest windows: the whole genome's, or one chromosome's part [lo, hi)
//   Keeps a short list as it goes. Sorting them all (300,000 at 10 kb)
//   would make the slider stutter.
export function topWindows(result, k, view = null) {
  const best = [];                                     // highest first, never more than k
  for (const [chrom, { counts }] of result.windows) {
    if (view && view.chrom !== chrom) continue;
    const [first, last] = view ? windowsIn(result, chrom, ...view.domain) : [0, counts.length - 1];
    for (let i = first; i <= last; i++) {
      const height = rate(result, chrom, i);
      const makesTheList = height > 0 && (best.length < k || height > best.at(-1).rate);
      if (!makesTheList) continue;
      const place = best.findIndex((b) => b.rate < height);
      best.splice(place === -1 ? best.length : place, 0, { chrom, i, rate: height });
      if (best.length > k) best.pop();
    }
  }
  return best;
}

// How many mutations of each type these samples have:  { missense: 414, … }
export function countTypes(landscape, who) {
  const byKind = new Float64Array(landscape.consequences.length);
  for (let i = 0; i < landscape.kind.length; i++) {
    if (who[landscape.who[i]]) byKind[landscape.kind[i]] += 1;
  }
  const counts = Object.fromEntries(ALL_TYPES.map((id) => [id, 0]));
  landscape.consequences.forEach((c, k) => { counts[typeOf(c)] += byKind[k]; });
  return counts;
}

// How many mutations each sample has:  Map sample → n
export function burdenPerSample(landscape) {
  const n = new Float64Array(landscape.samples.length);
  for (const s of landscape.who) n[s] += 1;
  return new Map(landscape.samples.map((sample, i) => [sample, n[i]]));
}

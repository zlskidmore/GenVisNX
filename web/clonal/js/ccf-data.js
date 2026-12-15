// ═════════════════════════════════════════════════════════════════
//  ccf-data.js · One subject's every-mutation CCFs: read, pick, thin
// ═════════════════════════════════════════════════════════════════
//
//  genvisnx-clonal writes, per subject (clonal_bundle.py §5b):
//
//    ccf/P1.json   { format, samples, mutation_id: [...], clone: [...], gene: [...] }
//    ccf/P1.bin    numbers: [ sample 1: one per mutation ][ sample 2: … ]
//
//  Two versions of the .bin, told apart by `format` in the .json:
//
//    format 2   2 bytes per CCF: CCF × 10,000 (0.01% steps); 65,535 = none
//    format 1   1 byte per CCF:  CCF × 100 (whole percents); 255 = none
//               (older files: still read, but every dot sits on a
//               1% grid, so re-run genvisnx-clonal for a smooth scatter)
//
//  This file turns that into something the scatter can draw, and picks
//  which dots to draw. PURE: no page, no D3, tested in Node.
// ═════════════════════════════════════════════════════════════════

import { quantile } from "../../shared/stats.js";


export const MAX_DOTS = 100_000;          // above this, an even sample per clone (and the note says so)

// Is there a CCF here? Missing ones are NaN (Not a Number), so this is
// R's !is.na(x)
export const hasCcf = (value) => !Number.isNaN(value);


// ─────────────────────────────────────────────────────────────────
//  1. JSON + numbers → { samples, n, ids, clone, gene, ccf(sample), precise }
// ─────────────────────────────────────────────────────────────────
//
//  ccf(sample) is that sample's CCFs as FRACTIONS (0.8437), one per
//  mutation (entry k is mutation k), NaN where there's none. Whatever
//  the file's format, the page sees the same thing.
//
//  Each sample is decoded the first time it's asked for, then kept:
//  switching between two samples doesn't decode again.
//
//  WHY A DataView FOR FORMAT 2: a 2-byte number can be stored either
//  way round ("endianness"). The engine writes the small byte first
//  (little-endian); getUint16(offset, true) reads it that way on any
//  machine, rather than trusting the machine's own order.
// ─────────────────────────────────────────────────────────────────
const FORMATS = {
  1: { bytes: 1, steps: 100, none: 255 },
  2: { bytes: 2, steps: 10_000, none: 65_535 },
};

export function parseCcf(index, buffer) {
  const n = index.mutation_id.length;
  const format = FORMATS[index.format ?? 1];
  if (!format) throw new Error(`The CCF file is format ${index.format}; this page reads 1 or 2. Update the app.`);

  const need = n * index.samples.length * format.bytes;
  if (buffer.byteLength !== need) {
    throw new Error(`The CCF file has ${buffer.byteLength} bytes; ${n} mutations × ${index.samples.length} samples `
      + `× ${format.bytes} needs ${need}.`);
  }

  // ── one stored number → a CCF fraction (or NaN) ─────────────────
  const view = new DataView(buffer);
  const read = format.bytes === 2
    ? (at) => view.getUint16(at * 2, true)              // little-endian
    : (at) => view.getUint8(at);
  const position = new Map(index.samples.map((s, i) => [s, i]));
  const decoded = new Map();                             // sample → Float32Array

  return {
    samples: index.samples,
    purity: index.purity ?? "assumed 1",
    precise: format.bytes === 2,                         // false: whole percents only
    n,
    ids: index.mutation_id,
    clone: index.clone,
    gene: index.gene,
    ccf(sample) {
      const i = position.get(sample);
      if (i === undefined) return null;
      if (!decoded.has(sample)) {
        const values = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const stored = read(i * n + k);
          values[k] = stored === format.none ? NaN : stored / format.steps;
        }
        decoded.set(sample, values);
      }
      return decoded.get(sample);
    },
  };
}


// ─────────────────────────────────────────────────────────────────
//  2. Which two samples: from the address if they're real, else the
//     first and last the fish placed (in time order)
// ─────────────────────────────────────────────────────────────────
//
//  order   fishOrder(fish): [{ sample, placed }] left to right
//  wanted  { x, y } from the address (either may be null)
//  Returns { x, y }; y is null with one sample (a strip, not a scatter)
// ─────────────────────────────────────────────────────────────────
export function choosePair(order, wanted = {}) {
  const all = order.map((o) => o.sample);
  const placed = order.filter((o) => o.placed).map((o) => o.sample);
  const pool = placed.length ? placed : all;
  if (all.length < 2) return { x: all[0] ?? null, y: null };

  const x = all.includes(wanted.x) ? wanted.x : pool[0];
  let y = all.includes(wanted.y) ? wanted.y : pool.at(-1);
  if (y === x) y = all.find((s) => s !== x);           // never the same sample twice
  return { x, y };
}


// ─────────────────────────────────────────────────────────────────
//  3. Which dots: all of them, or an even sample per clone
// ─────────────────────────────────────────────────────────────────
//
//  Under `limit` mutations: every index, 0 … n−1. Over it: each clone
//  keeps the same share (limit / n) of its own mutations, spread evenly
//  through its list, so no clone is thinned more than another, and the
//  same dots come back every time (no randomness).
//
//  Gene mutations are always kept: they're the labelled ones.
// ─────────────────────────────────────────────────────────────────
export function dotsToDraw(data, limit = MAX_DOTS) {
  const { n, clone, gene } = data;
  if (n <= limit) return Uint32Array.from({ length: n }, (_, i) => i);

  // ── each clone's mutations, in file order ───────────────────────
  const byClone = new Map();
  for (let i = 0; i < n; i++) {
    if (!byClone.has(clone[i])) byClone.set(clone[i], []);
    byClone.get(clone[i]).push(i);
  }

  // ── keep every step-th, plus every gene mutation ────────────────
  const share = limit / n;
  const keep = new Set();
  for (const list of byClone.values()) {
    const want = Math.max(1, Math.round(list.length * share));
    const step = list.length / want;
    for (let k = 0; k < want; k++) keep.add(list[Math.floor(k * step)]);
  }
  for (let i = 0; i < n; i++) if (gene[i]) keep.add(i);
  return Uint32Array.from([...keep].sort((a, b) => a - b));
}


// ─────────────────────────────────────────────────────────────────
//  4. One sample: a strip per clone, dots spread up and down
// ─────────────────────────────────────────────────────────────────
//
//  A steady "random" spread from the mutation's position k, so a dot
//  doesn't jump between redraws: a number from −0.5 to 0.5.
// ─────────────────────────────────────────────────────────────────
export function jitter(k) {
  const x = Math.sin(k * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}


// ─────────────────────────────────────────────────────────────────
//  5. Each clone in numbers, for the panel beside the scatter
// ─────────────────────────────────────────────────────────────────
//
//  For each clone: how many of its mutations are plotted, and the
//  middle and spread of their CCFs in each of the two samples. Like
//  this in R:
//
//      plotted |> group_by(clone) |>
//        summarise(n = n(), x_mid = median(x), x_lo = quantile(x, .25), …)
//
//  `lo` and `hi` are the 25th and 75th percentiles: the middle half of
//  the clone's mutations sit between them. A clone that holds together
//  has a narrow middle half; a wide one may be two clones in one.
//
//  data     parseCcf(…)
//  dots     the mutations drawn (dotsToDraw)
//  x, y     the two samples (y null: one sample)
//  clones   the clones in the order to list them (the tree's)
//  Returns  [{ clone, n, x: { mid, lo, hi }, y: { mid, lo, hi } | null }]
//           in `clones` order, then the outliers ("-1") if any; a clone
//           with no plotted mutation is left out. Only mutations with a
//           CCF in BOTH samples count: the ones the scatter can draw.
// ─────────────────────────────────────────────────────────────────
export function cloneSummary(data, dots, x, y, clones) {
  const cx = data.ccf(x);
  const cy = y ? data.ccf(y) : null;

  // ── each clone's CCFs, in two lists ─────────────────────────────
  const lists = new Map();                               // clone → { xs: [], ys: [] }
  for (const k of dots) {
    if (!hasCcf(cx[k]) || (cy && !hasCcf(cy[k]))) continue;
    const clone = data.clone[k];
    if (!lists.has(clone)) lists.set(clone, { xs: [], ys: [] });
    lists.get(clone).xs.push(cx[k]);
    if (cy) lists.get(clone).ys.push(cy[k]);
  }

  // ── middle and middle half of one list ──────────────────────────
  const spread = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return { mid: quantile(sorted, 0.5), lo: quantile(sorted, 0.25), hi: quantile(sorted, 0.75) };
  };

  return [...clones, "-1"]
    .filter((clone) => lists.has(clone))
    .map((clone) => {
      const { xs, ys } = lists.get(clone);
      return { clone, n: xs.length, x: spread(xs), y: cy ? spread(ys) : null };
    });
}

// quantile (R's quantile(), type 7) lives in shared/stats.js; it's
// passed on from here too, where the tests have always found it.
export { quantile };

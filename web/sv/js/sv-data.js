// ═════════════════════════════════════════════════════════════════
//  sv-data.js · From every event in the VCF to what the page shows
// ═════════════════════════════════════════════════════════════════
//
//      parseSvVcf()  →  every event, every carrier
//            │
//            ▼  buildSvView(events, cohortSamples)
//      the events with at least one carrier IN THE COHORT, each with
//      only those carriers, plus the numbers for the headline
//
//  Also here, so the plot and the panel can't disagree:
//    §1  TYPES         the four kinds of event, their names and order
//    §3  chromSummary / pairSummary   the zoomed views' headlines
//    §3b eventWindow   the zoom window that frames one event
//    §4  fusionName    which gene comes first in a fusion, if any
//    §5  formatting    sizes ("3.1 Mb") and positions ("chr9:130,854,000")
//
//  PURE: no page, no fetch. Tested by  node --test web/sv/test/
// ═════════════════════════════════════════════════════════════════

import { formatCount } from "../../shared/dom.js";
import { CHROM_INDEX } from "./genome.js";


// ─────────────────────────────────────────────────────────────────
//  1. The kinds of event
// ─────────────────────────────────────────────────────────────────
//
//  Legend order. The colour is the CSS class sv-<id> (index.html §1):
//  deletion blue and duplication red, as copy-number loss and gain are
//  everywhere else in the app.
// ─────────────────────────────────────────────────────────────────
export const TYPES = [
  { id: "BND", label: "Translocation", short: "Breakend" },
  { id: "DEL", label: "Deletion", short: "Deletion" },
  { id: "DUP", label: "Duplication", short: "Duplication" },
  { id: "INV", label: "Inversion", short: "Inversion" },
];
export const TYPE_BY_ID = Object.fromEntries(TYPES.map((t) => [t.id, t]));

// Is this event within one chromosome? (Every DEL / DUP / INV is, and
// a BND can be: newer Manta writes inversions as breakend pairs.)
export const isIntra = (event) => event.a.chrom === event.b.chrom;

// What to call it: "Translocation", or "Breakend pair" for a BND that
// stays on one chromosome
export function typeLabel(event) {
  if (event.type === "BND" && isIntra(event)) return "Breakend pair (same chromosome)";
  return TYPE_BY_ID[event.type]?.label ?? event.type;
}


// ─────────────────────────────────────────────────────────────────
//  2. Narrow to the cohort
// ─────────────────────────────────────────────────────────────────
//
//  cohortSamples   the VCF samples that pass the cohort filter
//  minSamples      drop events with fewer carriers than this IN THE
//                  COHORT (the "seen in at least N samples" filter)
//
//  An event stays if ANY of its carriers is in the cohort, and it
//  keeps only those carriers: its line gets thinner as the cohort
//  narrows, and disappears when no carrier is left. Like
//      events[, carriers := lapply(carriers, \(c) c[sample %in% keep])][lengths(carriers) > 0]
//  in data.table.
//
//  Returns
//    events        the drawable events, each with nSamples (its carriers here)
//    nSamples      the denominator: samples in the VCF AND the cohort
//    nCarriers     how many of them have at least one event
//    byType        { BND: 12, DEL: 40, … } events per type
//    topPair       the chromosome pair joined in the most samples, or null:
//                  { a: "chr9", b: "chr22", nSamples }
// ─────────────────────────────────────────────────────────────────
export function buildSvView(events, cohortSamples, { minSamples = 1 } = {}) {
  const keep = new Set(cohortSamples);
  const shown = [];
  for (const event of events) {
    const carriers = event.carriers.filter((c) => keep.has(c.sample));
    if (carriers.length && carriers.length >= minSamples) {
      shown.push({ ...event, carriers, nSamples: carriers.length });
    }
  }

  // ── how many samples have anything ───────────────────────────
  const anyone = new Set(shown.flatMap((e) => e.carriers.map((c) => c.sample)));

  // ── events per type ──────────────────────────────────────────
  const byType = Object.fromEntries(TYPES.map((t) => [t.id, 0]));
  for (const e of shown) byType[e.type] += 1;

  // ── the most recurrent translocation, by chromosome PAIR ─────
  //    Counted in SAMPLES, not records: three BCR-ABL1 records with
  //    slightly different breakpoints are still one story.
  const pairs = new Map();                              // "chr9|chr22" → Set of samples
  for (const e of shown.filter((x) => !isIntra(x))) {
    const [a, b] = orderedPair(e.a.chrom, e.b.chrom);
    const key = `${a}|${b}`;
    if (!pairs.has(key)) pairs.set(key, new Set());
    for (const c of e.carriers) pairs.get(key).add(c.sample);
  }
  let topPair = null;
  for (const [key, set] of pairs) {
    if (!topPair || set.size > topPair.nSamples) {
      const [a, b] = key.split("|");
      topPair = { a, b, nSamples: set.size };
    }
  }

  return { events: shown, nSamples: keep.size, nCarriers: anyone.size, byType, topPair };
}

// Two chromosomes in genome order: ("chr22", "chr9") → ["chr9", "chr22"]
export function orderedPair(a, b) {
  return CHROM_INDEX.get(a) <= CHROM_INDEX.get(b) ? [a, b] : [b, a];
}


// ─────────────────────────────────────────────────────────────────
//  3. One chromosome's events (the zoomed view's headline)
// ─────────────────────────────────────────────────────────────────
//
//  intra    events with BOTH breakpoints on this chromosome
//  inter    events with ONE breakpoint here, the other elsewhere
//  samples  how many samples carry any of them
// ─────────────────────────────────────────────────────────────────
export function chromSummary(events, chrom) {
  const intra = events.filter((e) => e.a.chrom === chrom && e.b.chrom === chrom);
  const inter = events.filter((e) => !isIntra(e) && (e.a.chrom === chrom || e.b.chrom === chrom));
  const samples = new Set([...intra, ...inter].flatMap((e) => e.carriers.map((c) => c.sample)));
  return { intra, inter, nSamples: samples.size };
}


// Two chromosomes unrolled together (the pair view's headline):
//   between   translocations joining the two
//   withinA   events with both ends on the first; withinB, the second
//   samples   how many samples carry a translocation between them
export function pairSummary(events, chromA, chromB) {
  const joins = (e) => (e.a.chrom === chromA && e.b.chrom === chromB) || (e.a.chrom === chromB && e.b.chrom === chromA);
  const between = events.filter(joins);
  const within = (chrom) => events.filter((e) => e.a.chrom === chrom && e.b.chrom === chrom);
  const samples = new Set(between.flatMap((e) => e.carriers.map((c) => c.sample)));
  return { between, withinA: within(chromA), withinB: within(chromB), nSamples: samples.size };
}


// ─────────────────────────────────────────────────────────────────
//  3b. The window that frames one event on one chromosome
// ─────────────────────────────────────────────────────────────────
//
//  Clicking a curve in the unrolled view zooms to it. Which window?
//
//    both ends here (a deletion, say)   from one breakpoint to the other,
//                                       plus 10% of the span each side
//                                       (at least 1 kb) so the ends aren't
//                                       on the very edge
//    one end here (a translocation)     100 kb around that breakpoint:
//                                       the far end is on another chromosome
//    no end here                        null
//
//  Returns [lo, hi] ZERO-based, like every view window (VCF positions
//  are one-based, hence the − 1). Not yet clamped to the chromosome:
//  main.js does that with clampView.
// ─────────────────────────────────────────────────────────────────
export const SINGLE_END_HALF_WIDTH = 50_000;

export function eventWindow(event, chrom) {
  const here = [event.a, event.b].filter((bp) => bp.chrom === chrom).map((bp) => bp.pos - 1);
  if (here.length === 0) return null;
  if (here.length === 1) return [here[0] - SINGLE_END_HALF_WIDTH, here[0] + SINGLE_END_HALF_WIDTH];

  const lo = Math.min(...here);
  const hi = Math.max(...here);
  const pad = Math.max(1_000, (hi - lo) * 0.1);
  return [lo - pad, hi + pad];
}


// ─────────────────────────────────────────────────────────────────
//  4. Fusions: which gene comes first?
// ─────────────────────────────────────────────────────────────────
//
//  A junction glues two pieces of DNA into one new molecule. Which
//  pieces, and which way round, is the event's `join` (sv-vcf.js §4):
//
//    join   the new molecule, read left to right
//    3to5   A's left piece (→)   then  B's right piece (→)
//    5to3   B's left piece (→)   then  A's right piece (→)
//    3to3   A's left piece (→)   then  B's left piece, reversed (←)
//    5to5   B's right piece (←)  then  A's right piece (→)
//
//  A gene is READ along the molecule if its strand agrees with its
//  piece's direction (+ gene on a → piece, − gene on a ← piece).
//    • both genes read left to right   →  the left one is the 5′ partner
//    • both read right to left         →  the right one is
//    • they disagree                   →  no fusion transcript; say so
//
//  Worked example, TMPRSS2-ERG: a deletion (3to5) on chr21 with ERG at
//  A and TMPRSS2 at B, both on the − strand. Both pieces run →, both
//  genes are −, so both read right to left: TMPRSS2 (the right piece)
//  comes first. TMPRSS2-ERG. ✓
//
//  geneA, geneB   { name, strand } of the gene at each breakpoint, or null
//  Returns        { name: "TMPRSS2–ERG", inFrame: true, five: "b", three: "a" }
//                 inFrame means "same direction", not a reading-frame
//                 check; five / three say which breakpoint holds the 5′
//                 and the 3′ partner (null when there's no fusion).
//                 Or null when either side has no gene.
// ─────────────────────────────────────────────────────────────────
const MOLECULE = {
  "3to5": [["a", +1], ["b", +1]],
  "5to3": [["b", +1], ["a", +1]],
  "3to3": [["a", +1], ["b", -1]],
  "5to5": [["b", -1], ["a", +1]],
};

export function fusionName(join, geneA, geneB) {
  if (!geneA || !geneB || !MOLECULE[join]) return null;
  const gene = { a: geneA, b: geneB };
  const [[left, dirL], [right, dirR]] = MOLECULE[join];

  // +1 when the gene reads left → right along the molecule
  const sense = (side, dir) => (gene[side].strand === "-" ? -1 : 1) * dir;
  const sL = sense(left, dirL);
  const sR = sense(right, dirR);

  if (sL === 1 && sR === 1) {
    return { name: `${gene[left].name}–${gene[right].name}`, inFrame: true, five: left, three: right };
  }
  if (sL === -1 && sR === -1) {
    return { name: `${gene[right].name}–${gene[left].name}`, inFrame: true, five: right, three: left };
  }
  return { name: `${geneA.name} / ${geneB.name}`, inFrame: false, five: null, three: null };
}


// ─────────────────────────────────────────────────────────────────
//  5. Words and numbers for people
// ─────────────────────────────────────────────────────────────────

// 3062000 → "3.06 Mb";  48200 → "48.2 kb";  612 → "612 bp"
export function formatSize(bp) {
  const n = Math.abs(bp);
  if (n >= 1e6) return `${(n / 1e6).toPrecision(3)} Mb`;
  if (n >= 1e3) return `${(n / 1e3).toPrecision(3)} kb`;
  return `${n} bp`;
}

// { chrom: "chr9", pos: 130854000 } → "chr9:130,854,000"
export const formatPosition = (bp) => `${bp.chrom}:${formatCount(bp.pos)}`;

// The size of an intrachromosomal event, from its two breakpoints
export const eventSpan = (event) => (isIntra(event) ? Math.abs(event.b.pos - event.a.pos) : null);

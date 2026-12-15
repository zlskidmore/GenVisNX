// ═════════════════════════════════════════════════════════════════
//  selection.js · The structural-variant module's cohort rule
// ═════════════════════════════════════════════════════════════════
//
//  Click an event on the circle, then "Select these samples" in the
//  side panel: that adds a RULE to the cohort (shared/cohort.js §13),
//  which every page then follows:
//
//      @sv:BND,chr9,130840112,chr22,23291005
//          └type┘└── end 1 ──────┘└── end 2 ───┘     one-based, as in the VCF
//
//      @sv:DEL,chr21,38380000,chr21,41510000,3,5
//                                         └┘└┘  only carriers with ≥ 3 split
//                                               reads and ≥ 5 read pairs
//                                               (the page's sr= and pr=)
//
//  "Select their subjects" writes the same rule as @sv.subjects:…, and
//  shared/selections.js widens it to every sample of those people. That
//  part isn't here: it works the same for any module's rule.
//
//  WHICH EVENT? Its TYPE and its TWO BREAKPOINTS, to the base. That is
//  how genvisnx-sv decides two samples share one event (sv_bundle.py
//  §4), so the rule means the same thing as the page's "N samples
//  share this exact event". The VCF ID would not do: each per-sample
//  VCF numbers its own records. The two ends are written in GENOME
//  ORDER (chr9 before chr22, then by position), so a translocation
//  read from either side gives the same text.
//
//  WHY THE READ MINIMUMS RIDE ALONG: they decide which carriers the
//  panel lists (sv-filters.js). With them in the rule, "Select these 6
//  samples" picks those 6, not the 8 that carry it with any support.
//
//  ALWAYS THE STUDY'S OWN DATA (sv-source.js), even if the SV page is
//  showing a VCF you opened: the other pages can't see that file. So
//  the page only offers the buttons for the study's own events.
// ═════════════════════════════════════════════════════════════════

import { CHROM_INDEX, CHROM_BY_NAME, shortName } from "./genome.js";
import { formatSize, isIntra, TYPE_BY_ID } from "./sv-data.js";
import { altReads } from "./sv-filters.js";
import { studySv } from "./sv-source.js";
import { formatCount } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Rule ⇄ args   (pure; tested)
// ─────────────────────────────────────────────────────────────────
//
//  A RULE, as the code sees it:
//
//      { type: "BND",
//        ends: [ { chrom: "chr9", pos: 130840112 },     in genome order
//                { chrom: "chr22", pos: 23291005 } ],
//        minSplit: 0, minPairs: 0 }                     0 = no minimum
// ─────────────────────────────────────────────────────────────────

// Two breakpoints in genome order: chromosome first, then position.
// Like R's  ends[order(chrom_index, pos), ]
export function endsInOrder(a, b) {
  const rank = (bp) => [CHROM_INDEX.get(bp.chrom), bp.pos];
  const [ra, rb] = [rank(a), rank(b)];
  const aFirst = ra[0] < rb[0] || (ra[0] === rb[0] && ra[1] <= rb[1]);
  const pick = (bp) => ({ chrom: bp.chrom, pos: bp.pos });
  return aFirst ? [pick(a), pick(b)] : [pick(b), pick(a)];
}

// An event (and the page's read filters) → the args for makeRuleText("sv", …)
//   The read minimums are written only when one of them is on, so the
//   usual rule stays five parts long.
export function svRuleArgs(event, { minSplit = 0, minPairs = 0 } = {}) {
  const [one, two] = endsInOrder(event.a, event.b);
  const args = [event.type, one.chrom, String(one.pos), two.chrom, String(two.pos)];
  return minSplit || minPairs ? [...args, String(minSplit), String(minPairs)] : args;
}

// …and back. Anything that isn't a rule we know → null:
//   a type we don't draw, a chromosome off chr1-22/X/Y, a position
//   that isn't a whole number ≥ 1, or read minimums that aren't ≥ 0.
const WHOLE = /^\d+$/;

export function parseSvRule(args) {
  if (args.length !== 5 && args.length !== 7) return null;
  const [type, chromA, posA, chromB, posB, splitText = "0", pairsText = "0"] = args;

  if (!Object.hasOwn(TYPE_BY_ID, type)) return null;
  if (!CHROM_BY_NAME.has(chromA) || !CHROM_BY_NAME.has(chromB)) return null;
  if (![posA, posB, splitText, pairsText].every((t) => WHOLE.test(t))) return null;
  if (Number(posA) < 1 || Number(posB) < 1) return null;

  return {
    type,
    ends: endsInOrder({ chrom: chromA, pos: Number(posA) }, { chrom: chromB, pos: Number(posB) }),
    minSplit: Number(splitText),
    minPairs: Number(pairsText),
  };
}


// ─────────────────────────────────────────────────────────────────
//  2. Who does a rule pick?   (pure; tested)
// ─────────────────────────────────────────────────────────────────

// Is this event the one the rule names? Same type, same two ends,
// whichever way round the event has them.
export function isRuleEvent(event, rule) {
  if (event.type !== rule.type) return false;
  const [one, two] = endsInOrder(event.a, event.b);
  const same = (x, y) => x.chrom === y.chrom && x.pos === y.pos;
  return same(one, rule.ends[0]) && same(two, rule.ends[1]);
}

// events: every event in the study (sv-vcf.js shape) → a Set of sample IDs
//
//   Every carrier of a matching event whose split reads and read pairs
//   reach the minimums (the same test as sv-filters.js applyFilters).
//   Usually one event matches; a multi-sample VCF could hold the same
//   SV twice, and then both records' carriers count.
export function samplesForSvRule(events, rule) {
  const found = new Set();
  for (const event of events) {
    if (!isRuleEvent(event, rule)) continue;
    for (const c of event.carriers) {
      if (altReads(c.sr) >= rule.minSplit && altReads(c.pr) >= rule.minPairs) found.add(c.sample);
    }
  }
  return found;
}

// The words on the banner item:
//   "SV t(9;22): chr9:130,840,112 · chr22:23,291,005"
//   "SV deletion, chr21:38,380,000–41,510,000 (3.13 Mb)"
//   …plus " (split reads ≥ 3, read pairs ≥ 5)" when those are on
export function svRuleLabel(rule) {
  const [one, two] = rule.ends;
  const event = { type: rule.type, a: one, b: two };
  const at = (bp) => `${bp.chrom}:${formatCount(bp.pos)}`;

  let text;
  if (!isIntra(event)) {
    // a translocation: its band-style name, then both ends
    text = `SV t(${shortName(one.chrom)};${shortName(two.chrom)}): ${at(one)} · ${at(two)}`;
  } else {
    // one chromosome: the kind, the span, the size
    const kind = rule.type === "BND" ? "breakend pair" : TYPE_BY_ID[rule.type].label.toLowerCase();
    text = `SV ${kind}, ${at(one)}–${formatCount(two.pos)} (${formatSize(two.pos - one.pos)})`;
  }

  const reads = [
    rule.minSplit && `split reads ≥ ${rule.minSplit}`,
    rule.minPairs && `read pairs ≥ ${rule.minPairs}`,
  ].filter(Boolean);
  return reads.length ? `${text} (${reads.join(", ")})` : text;
}


// ─────────────────────────────────────────────────────────────────
//  3. The evaluator (what shared/selections.js calls)
// ─────────────────────────────────────────────────────────────────
//
//  args  the rule's parts after "@sv:" (or "@sv.subjects:")
//  →     { label, samples: Set of sample IDs }, or null for a rule
//        that isn't shaped right
//
//  An event that isn't in the study's data (the data was rebuilt, say)
//  gives an EMPTY set with a label that says so, rather than null:
//  null would drop the rule, and the page would quietly show everyone.
// ─────────────────────────────────────────────────────────────────
export async function evaluateRule(args) {
  const rule = parseSvRule(args);
  if (!rule) return null;
  const { vcf } = await studySv();

  const found = vcf.events.some((event) => isRuleEvent(event, rule));
  return {
    label: found ? svRuleLabel(rule) : `${svRuleLabel(rule)}: not in this study's SVs`,
    samples: samplesForSvRule(vcf.events, rule),
  };
}

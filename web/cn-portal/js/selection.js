// ═════════════════════════════════════════════════════════════════
//  selection.js · The CN module's cohort rule: "samples with a call here"
// ═════════════════════════════════════════════════════════════════
//
//  The CN page's samples panel lists who has a call in the window you
//  are looking at. "Use these samples" turns that list into a cohort
//  RULE (see shared/cohort.js §13):
//
//      @cn:cnvkit,gain,chr8,100000000,101000000
//          └caller┘└dir┘└chr┘└─ start ─┘└── end ─┘     (bp, end not included)
//
//      direction   gain | loss | both | loh   (loh: copy-neutral LOH)
//
//  With a minimum size on (size-filter.js), it goes on the end, in bp:
//      @cn:cnvkit,gain,chr8,100000000,101000000,5000000
//
//  Any page can evaluate it, through shared/selections.js, which loads
//  this file only when a URL holds a CN rule. The answer is the set of
//  samples with a COUNTED call (isCounted: passed filter; gain, loss or loh)
//  in that direction overlapping the window, from that caller.
//
//  ONE ANSWER TO "WHO HAS A CALL HERE?"
//    samplesInWindow() asks membersInWindow() from data.js, the very
//    function that fills the samples panel. So "Use these samples"
//    gives exactly the samples the panel showed, never a near-copy.
//    Samples a caller failed on have no calls, so only profiled
//    samples can match.
// ═════════════════════════════════════════════════════════════════

import { loadManifest, membersInWindow } from "./data.js";
import { loadCountedCalls, sizeText } from "./size-filter.js";
import { studyFile } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. Rule ⇄ args (pure; tested in Node)
// ─────────────────────────────────────────────────────────────────
//
//  DIRECTIONS says which call directions each choice keeps, in the
//  samples panel's own words: Both / Losses / Gains, or CN-LOH on its
//  own (the page's CN-LOH view: kinds.js).
// ─────────────────────────────────────────────────────────────────
export const DIRECTIONS = {
  gain: ["gain"],
  loss: ["loss"],
  both: ["loss", "gain"],
  loh: ["loh"],
};

// ["cnvkit", "gain", "chr8", "100000000", "101000000"] → a rule, or null
//   if anything is off (wrong count, unknown direction, not whole
//   numbers, or an empty window).
export function parseCnRule(args) {
  if (args.length !== 5 && args.length !== 6) return null;
  const [caller, direction, chrom, startText, endText, minText] = args;
  const start = Number(startText);
  const end = Number(endText);
  if (!Object.hasOwn(DIRECTIONS, direction)) return null;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return null;
  const rule = { caller, direction, chrom, start, end };
  if (minText === undefined) return rule;               // no minimum size

  const minSize = Number(minText);
  return Number.isInteger(minSize) && minSize > 0 ? { ...rule, minSize } : null;
}

// The reverse: the args for makeRuleText("cn", …).
//   The window's ends are rounded OUTWARD to whole bases, so a window
//   on screen is never narrowed by rounding.
export function cnRuleArgs({ caller, direction, chrom, start, end, minSize = 0 }) {
  const args = [caller, direction, chrom, String(Math.floor(start)), String(Math.ceil(end))];
  return minSize ? [...args, String(minSize)] : args;
}

// "CNVkit gain in chr8:100.0–101.0 Mb" (enough decimals to tell the ends apart)
const WORDS = { gain: "gain", loss: "loss", both: "gain or loss", loh: "CN-LOH" };

export function cnRuleLabel(rule, callerLabel) {
  const digits = rule.end - rule.start < 1e6 ? 3 : 1;
  const mb = (bp) => (bp / 1e6).toFixed(digits);
  const size = rule.minSize ? ` (at least ${sizeText(rule.minSize)})` : "";
  return `${callerLabel} ${WORDS[rule.direction]}${size} in ${rule.chrom}:${mb(rule.start)}–${mb(rule.end)} Mb`;
}

// Who has a counted call of these directions in [start, end)?
export function samplesInWindow(calls, rule) {
  const members = membersInWindow(calls, rule.start, rule.end, DIRECTIONS[rule.direction]);
  return new Set(members.map((m) => m.sample_id));
}


// ─────────────────────────────────────────────────────────────────
//  2. Which CN data? (the manifest)
// ─────────────────────────────────────────────────────────────────
//
//  From the home page, the CN data is this study's, found next to this
//  file. The CN page has already loaded its manifest (perhaps another
//  one, via ?data=) and hands it over with useManifest(), so a rule is
//  evaluated against the same data the page is drawing.
// ─────────────────────────────────────────────────────────────────
const STUDY_MANIFEST = studyFile("cn").href;
let manifestPromise = null;

// The CN page already has its manifest: hand it over, so a rule never
// downloads it a second time
export function useManifest(manifest) {
  manifestPromise = Promise.resolve(manifest);
}

// The manifest to evaluate rules against (the study's, if no page gave one)
function currentManifest() {
  manifestPromise ??= loadManifest(STUDY_MANIFEST);
  return manifestPromise;
}


// ─────────────────────────────────────────────────────────────────
//  3. The evaluator (what shared/selections.js calls)
// ─────────────────────────────────────────────────────────────────
//
//  args  the rule's parts after "@cn:"
//  →     { label, samples: Set of sample IDs }, or null for a rule
//        that doesn't fit this data (unknown caller or chromosome)
// ─────────────────────────────────────────────────────────────────
export async function evaluateRule(args) {
  const rule = parseCnRule(args);
  if (!rule) return null;

  const manifest = await currentManifest();
  const caller = manifest.callers.find((c) => c.id === rule.caller);
  const known = manifest.chromosomes.some((c) => c.chrom === rule.chrom);
  if (!caller || !known) return null;

  const calls = await loadCountedCalls(manifest, rule.caller, rule.chrom, rule.minSize);
  return {
    label: cnRuleLabel(rule, caller.label),
    samples: samplesInWindow(calls, rule),
  };
}

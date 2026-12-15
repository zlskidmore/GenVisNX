// ═════════════════════════════════════════════════════════════════
//  state.js · Everything the page "remembers", in one place
// ═════════════════════════════════════════════════════════════════
//
//  THE IDEA
//    The whole view is described by one small object:
//
//      {
//        caller: "cnvkit",            which caller's calls are counted
//        kind:   "cn" | "loh",        gains & losses, or CN-LOH (kinds.js)
//        minSize: 5000000,            gains and losses shorter than this (bp)
//                                     aren't counted; 0 = count them all
//        chrom:  "chr7" | null,       null = whole-genome view
//        domain: [start, end] | null, visible window on that chromosome (bp)
//        show:   "both" | "gain" | "loss"   which calls the samples panel lists
//        sample: "S075" | null        whose log2 evidence is open
//        cohort: "tissue:primary" | ""     the home page's cohort filter, as
//                                          text ("" = every sample)
//      }
//
//    Drawing code never keeps its own copy of these. It reads the state
//    and draws. Anything that wants to change the view (a click, the
//    dropdown, zooming, the Back button) calls store.set({...}).
//    Then all subscribers redraw.
//
//    The samples panel lists the samples with calls in the visible
//    window, so the window (domain) IS the question: zoom in and the
//    list narrows to the samples with calls there.
//
//  THE URL
//    The state is also written into the address bar, e.g.
//      #cohort=tissue:primary&caller=cnvkit&view=loh&chr=chr7&x=138.500-142.300&show=loss&s=S075
//    so a link reopens the exact view, and Back/Forward work.
//    (x is in Mb with 3 decimals, i.e. to the nearest kb)
//
//    cohort= is read and written by the SHARED helpers in
//    shared/cohort.js, so every page spells it the same way. It's kept
//    as text here; cohort-view.js turns it into samples.
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. A tiny store: get / set / subscribe
// ─────────────────────────────────────────────────────────────────
export function createStore(initial) {
  let state = { ...initial };
  const subscribers = new Set();

  return {
    get: () => state,

    // patch = only the keys that change, e.g. { chrom: "chr7" }
    // how   = "push" (new Back-button entry), "replace" (update the
    //         current one, used while zooming), or "none"
    set(patch, how = "push") {
      const previous = state;
      state = { ...state, ...patch };
      for (const fn of subscribers) fn(state, previous, how);
    },

    subscribe(fn) {
      subscribers.add(fn);
    },
  };
}


// ─────────────────────────────────────────────────────────────────
//  2. State ⇄ URL hash
// ─────────────────────────────────────────────────────────────────
import { cohortTextFromHash, hashWithCohortText } from "../../shared/cohort.js";
import { sizeFromMb } from "./size-filter.js";

const MB = 1e6;

// The page's state → "#cohort=…&caller=cnvkit&chr=chr7&x=140.1-140.6"
// (only the parts that differ from the defaults)
export function stateToHash(state) {
  const parts = [`caller=${state.caller}`];
  if (state.kind === "loh") parts.push("view=loh");                  // "cn" is the default
  // always written, 0 included, so a link never depends on your own remembered size
  parts.push(`min=${state.minSize / MB}`);
  if (state.chrom) {
    parts.push(`chr=${state.chrom}`);
    if (state.domain) {
      const [a, b] = state.domain;
      parts.push(`x=${(a / MB).toFixed(3)}-${(b / MB).toFixed(3)}`);
    }
    if (state.show && state.show !== "both") parts.push(`show=${state.show}`);   // "both" is the default
    if (state.sample) parts.push(`s=${encodeURIComponent(state.sample)}`);
  }
  // the cohort goes first, written by the shared helper
  return hashWithCohortText("#" + parts.join("&"), state.cohort ?? "");
}

// Read the hash back. Anything missing or invalid falls back to a default,
// so a hand-edited or stale link never breaks the page.
// defaultMinSize: used when the hash has no min= (see size-filter.js §4)
export function hashToState(hash, manifest, defaultMinSize = 0) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const callerIds = manifest.callers.map((c) => c.id);

  // ── cohort (left as text; see cohort-view.js) ────────────────
  const cohort = cohortTextFromHash(hash);

  // ── caller ───────────────────────────────────────────────────
  const caller = callerIds.includes(params.get("caller")) ? params.get("caller") : callerIds[0];

  // ── minimum size (Mb in the address, bases here) ────────────
  const minSize = params.has("min") ? sizeFromMb(params.get("min")) : defaultMinSize;

  // ── gains & losses (default) or CN-LOH ───────────────────────
  const kind = params.get("view") === "loh" ? "loh" : "cn";

  // ── chromosome ───────────────────────────────────────────────
  const chromInfo = manifest.chromosomes.find((c) => c.chrom === params.get("chr"));
  if (!chromInfo) return { caller, kind, minSize, chrom: null, domain: null, show: "both", sample: null, cohort };

  // ── window (default: the whole chromosome) ───────────────────
  let domain = [0, chromInfo.length];
  const x = params.get("x")?.split("-").map((v) => Math.round(parseFloat(v) * MB));
  if (x && x.length === 2 && x.every(Number.isFinite) && x[0] < x[1]) {
    domain = [Math.max(0, x[0]), Math.min(chromInfo.length, x[1])];
  }
  // ── which calls to list: both (default), gain or loss ───────
  const show = ["gain", "loss"].includes(params.get("show")) ? params.get("show") : "both";

  // ── sample, e.g. "S075" (letters, digits, . _ - only) ─────────
  const sampleParam = params.get("s");
  const sample = sampleParam && /^[\w.-]+$/.test(sampleParam) ? sampleParam : null;

  return { caller, kind, minSize, chrom: chromInfo.chrom, domain, show, sample, cohort };
}

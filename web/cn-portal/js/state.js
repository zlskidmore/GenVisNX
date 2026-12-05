// ═════════════════════════════════════════════════════════════════
//  state.js · Everything the page "remembers", in one place
// ═════════════════════════════════════════════════════════════════
//
//  THE IDEA
//    The whole view is described by one small object:
//
//      {
//        caller: "cnvkit",            which caller's calls are counted
//        chrom:  "chr7" | null,       null = whole-genome view
//        domain: [start, end] | null, visible window on that chromosome (bp)
//        selection: { pos, direction }  the question being asked:
//                   | null               "who has a <direction> at <pos>?"
//        sample: "S075" | null        whose log2 evidence is open
//      }
//
//    Drawing code never keeps its own copy of these. It reads the state
//    and draws. Anything that wants to change the view (a click, the
//    dropdown, zooming, the Back button) calls store.set({...}).
//    Then all subscribers redraw.
//
//    The selection is a POSITION, not pixels: zooming and panning never
//    change the question, only how it's drawn.
//
//    The sample is separate from the selection: you can pick another
//    peak and keep looking at the same sample's evidence.
//
//  THE URL
//    The state is also written into the address bar, e.g.
//      #caller=cnvkit&chr=chr7&x=138.500-142.300&sel=loss@140312000&s=S075
//    so a link reopens the exact view, and Back/Forward work.
//    (x is in Mb with 3 decimals, i.e. to the nearest kb)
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
const MB = 1e6;

export function stateToHash(state) {
  const parts = [`caller=${state.caller}`];
  if (state.chrom) {
    parts.push(`chr=${state.chrom}`);
    if (state.domain) {
      const [a, b] = state.domain;
      parts.push(`x=${(a / MB).toFixed(3)}-${(b / MB).toFixed(3)}`);
    }
    if (state.selection) {
      // exact base pair, so a shared link asks exactly the same question
      parts.push(`sel=${state.selection.direction}@${state.selection.pos}`);
    }
    if (state.sample) parts.push(`s=${encodeURIComponent(state.sample)}`);
  }
  return "#" + parts.join("&");
}

// Read the hash back. Anything missing or invalid falls back to a default,
// so a hand-edited or stale link never breaks the page.
export function hashToState(hash, manifest) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const callerIds = manifest.callers.map((c) => c.id);

  // ── caller ───────────────────────────────────────────────────
  const caller = callerIds.includes(params.get("caller")) ? params.get("caller") : callerIds[0];

  // ── chromosome ───────────────────────────────────────────────
  const chromInfo = manifest.chromosomes.find((c) => c.chrom === params.get("chr"));
  if (!chromInfo) return { caller, chrom: null, domain: null, selection: null, sample: null };

  // ── window (default: the whole chromosome) ───────────────────
  let domain = [0, chromInfo.length];
  const x = params.get("x")?.split("-").map((v) => Math.round(parseFloat(v) * MB));
  if (x && x.length === 2 && x.every(Number.isFinite) && x[0] < x[1]) {
    domain = [Math.max(0, x[0]), Math.min(chromInfo.length, x[1])];
  }
  // ── selection, e.g. "loss@140312000" ─────────────────────────
  let selection = null;
  const match = /^(gain|loss)@(\d+)$/.exec(params.get("sel") ?? "");
  if (match && Number(match[2]) < chromInfo.length) {
    selection = { direction: match[1], pos: Number(match[2]) };
  }
  // ── sample, e.g. "S075" (letters, digits, . _ - only) ─────────
  const sampleParam = params.get("s");
  const sample = sampleParam && /^[\w.-]+$/.test(sampleParam) ? sampleParam : null;

  return { caller, chrom: chromInfo.chrom, domain, selection, sample };
}

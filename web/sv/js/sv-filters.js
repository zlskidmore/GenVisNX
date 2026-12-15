// ═════════════════════════════════════════════════════════════════
//  sv-filters.js · Paring the events down: type, reads, recurrence, size
// ═════════════════════════════════════════════════════════════════
//
//  THE FILTERS (all in the address, so a link keeps them)
//
//    types=DEL,BND   which kinds of event          (absent = all four)
//    sr=3            split reads ≥ 3               the reads that SPAN the
//                                                  junction itself (FORMAT/SR)
//    pr=5            read pairs ≥ 5                the pairs that ENCOMPASS it,
//                                                  one read each side (FORMAT/PR)
//    n=2             seen in at least 2 samples    (of the cohort)
//    size=100000     at least 100 kb               deletions, duplications,
//                                                  inversions; translocations
//                                                  have no size and always pass
//
//  READS ARE PER SAMPLE
//    Each carrier has its own reads. A carrier stays only if ITS split
//    reads AND read pairs reach the minimums; an event with no carrier
//    left is gone. So "sr=3" means "drawn only where some sample has 3
//    split reads", not "3 across the cohort". Missing reads ("." in the
//    VCF, e.g. an IMPRECISE call has no split reads) count as 0.
//
//  ORDER (main.js)
//    applyFilters (type, size, reads)  →  buildSvView (cohort, n=)
//    n= must come after the cohort: "2 samples" means 2 IN THE COHORT.
//
//  PURE: no page. Tested by  node --test web/sv/test/
// ═════════════════════════════════════════════════════════════════

import { TYPES, isIntra } from "./sv-data.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings
// ─────────────────────────────────────────────────────────────────
export const ALL_TYPES = TYPES.map((t) => t.id);

export const DEFAULT_FILTERS = {
  types: ALL_TYPES,
  minSplit: 0,
  minPairs: 0,
  minSamples: 1,
  minSize: 0,
};

// The address's names for each setting
const KEYS = { minSplit: "sr", minPairs: "pr", minSamples: "n", minSize: "size" };


// ─────────────────────────────────────────────────────────────────
//  2. Address ⇄ filters
// ─────────────────────────────────────────────────────────────────

// get(key) → the address's value, or null.  Junk → the default.
export function filtersFrom(get) {
  const whole = (key, min) => {
    const value = Number(get(key));
    return get(key) !== null && Number.isInteger(value) && value >= min ? value : null;
  };
  const typesText = get("types");
  return {
    // "" = none chosen; absent = all
    types: typesText === null ? ALL_TYPES : ALL_TYPES.filter((id) => typesText.split(",").includes(id)),
    minSplit: whole("sr", 0) ?? 0,
    minPairs: whole("pr", 0) ?? 0,
    minSamples: whole("n", 1) ?? 1,
    minSize: whole("size", 0) ?? 0,
  };
}

// The address parts for these filters; defaults are left out
export function filtersToParts(filters) {
  const parts = [];
  if (filters.types.length !== ALL_TYPES.length) parts.push(`types=${filters.types.join(",")}`);
  for (const [name, key] of Object.entries(KEYS)) {
    if (filters[name] !== DEFAULT_FILTERS[name]) parts.push(`${key}=${filters[name]}`);
  }
  return parts;
}

// The address keys these filters own (so other settings are left alone)
export const FILTER_KEYS = ["types", ...Object.values(KEYS)];

// Is any filter away from its default?
export const filtersOn = (filters) => filtersToParts(filters).length > 0;


// ─────────────────────────────────────────────────────────────────
//  3. Applying them (before the cohort; n= is buildSvView's job)
// ─────────────────────────────────────────────────────────────────

// A carrier's alt-read count: [ref, alt] → alt, missing → 0
export const altReads = (pair) => pair?.[1] ?? 0;

// How far apart the breakpoints are; Infinity for a translocation
export const eventSize = (event) => (isIntra(event) ? Math.abs(event.b.pos - event.a.pos) : Infinity);

export function applyFilters(events, filters) {
  const types = new Set(filters.types);
  const out = [];
  for (const event of events) {
    if (!types.has(event.type)) continue;
    if (eventSize(event) < filters.minSize) continue;

    // each carrier on its own reads
    const carriers = event.carriers.filter((c) =>
      altReads(c.sr) >= filters.minSplit && altReads(c.pr) >= filters.minPairs);
    if (carriers.length) out.push(carriers.length === event.carriers.length ? event : { ...event, carriers });
  }
  return out;
}

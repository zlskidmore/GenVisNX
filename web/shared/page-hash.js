// ═════════════════════════════════════════════════════════════════
//  page-hash.js · A page's settings, in the address bar
// ═════════════════════════════════════════════════════════════════
//
//      …/mutation-network/#gene=TP53&genes=50&cohort=tissue:primary
//
//  Used by the mutation pages and the Clonal page (all of
//  setHashParams), and by the SV page (only hashParam: it writes its
//  hash with its own rules, in sv/js/main.js setHash).
//
//  Keeping them in the address means Back undoes a change and a link
//  reproduces the view. A setting at its default is left OUT (null),
//  so links stay short.
// ═════════════════════════════════════════════════════════════════

import { cohortTextFromHash, hashWithCohortText } from "./cohort.js";

// One setting from the address, or null
export function hashParam(key) {
  const part = location.hash.replace(/^#/, "").split("&").find((p) => p.startsWith(`${key}=`));
  return part ? decodeURIComponent(part.slice(key.length + 1)) : null;
}

// Change some settings and keep the rest; null removes one.
//   setHashParams({ gene: "TP53", genes: null })
//   setHashParams({}, "tissue:primary")          a new cohort
export function setHashParams(changes, cohortText) {
  location.hash = changedHash(changes, cohortText);
}

// The same, but with no Back step and no redraw: for dragging, where the
// page has already drawn the change
export function replaceHashParams(changes) {
  history.replaceState(null, "", location.pathname + location.search + changedHash(changes));
}

// The address's hash after some changes
function changedHash(changes, cohortText = cohortTextFromHash(location.hash)) {
  const kept = location.hash.replace(/^#/, "").split("&")
    .filter((p) => p && !p.startsWith("cohort=") && !(p.split("=")[0] in changes));
  const changed = Object.entries(changes)
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
  const parts = [...changed, ...kept];
  return hashWithCohortText(parts.length ? "#" + parts.join("&") : "", cohortText);
}

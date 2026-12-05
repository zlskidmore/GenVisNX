// ═════════════════════════════════════════════════════════════════
//  main.js · The home page: wires the cohort to what's on screen
// ═════════════════════════════════════════════════════════════════
//
//      cohort.json ──► summarise() ──► renderTiles()
//            │
//            └──────► startNav()   (the sidebar)
//
//  For now the page shows the WHOLE cohort. The next branches add the
//  sample table and the filter; summarise() already takes a list of
//  rows, so the tiles won't need to change when that happens.
// ═════════════════════════════════════════════════════════════════

import { APP_ROOT, loadCohort, summarise } from "../shared/cohort.js";
import { startNav } from "../shared/nav.js";
import { renderTiles } from "./tiles.js";


// ─────────────────────────────────────────────────────────────────
//  1. Page elements
// ─────────────────────────────────────────────────────────────────
const el = {
  nav: document.querySelector("#app-nav"),
  cohort: document.querySelector("#cohort-name"),
  badge: document.querySelector("#synthetic-badge"),
  tiles: document.querySelector("#tiles"),
  error: document.querySelector("#error"),
};


// ─────────────────────────────────────────────────────────────────
//  2. Start
// ─────────────────────────────────────────────────────────────────
async function start() {
  startNav(el.nav, "home");                 // the sidebar loads on its own

  const cohort = await loadCohort();        // same fetch the sidebar uses

  // ── title ────────────────────────────────────────────────────
  el.cohort.textContent = cohort.cohort;
  el.badge.hidden = !cohort.synthetic;
  document.title = `${cohort.cohort} · GenVisNX`;

  // ── tiles ────────────────────────────────────────────────────
  const summary = summarise(cohort);
  renderTiles(el.tiles, summary, cohort.attributes, (href) => new URL(href, APP_ROOT));
}

start().catch((error) => {
  console.error(error);
  el.cohort.textContent = "";
  el.error.hidden = false;
  el.error.textContent = `Couldn't load the cohort: ${error.message}`;
});

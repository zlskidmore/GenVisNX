// ═════════════════════════════════════════════════════════════════
//  main.js · The home page: wires the cohort filter to what's on screen
// ═════════════════════════════════════════════════════════════════
//
//  THE LOOP
//    The address bar is the ONE place the filter lives, like the CN
//    page's state. Nothing on the page keeps its own copy.
//
//      click a filter button ─► onChange(newFilter)
//                                  │  writes #cohort=… into the URL
//                                  ▼
//                         "hashchange" event ◄── Back / Forward too
//                                  │
//                                  ▼
//                               draw()
//                    reads the filter from the URL, then:
//                      rowsMatching() ─► tiles, filter bar, table,
//                                        banner, sidebar links
//
//    Because every change goes through the URL, Back undoes a click,
//    and a copied link reopens the same cohort.
// ═════════════════════════════════════════════════════════════════

import {
  APP_ROOT, loadCohort, summarise, rowsMatching, isFiltered, describeFilter,
  filterToText, textToFilter, cohortTextFromHash, hashWithCohortText,
} from "../shared/cohort.js";
import { startNav } from "../shared/nav.js";
import { renderTiles } from "./tiles.js";
import { renderFilterBar } from "./filter-bar.js";
import { renderSampleTable } from "./sample-table.js";


// ─────────────────────────────────────────────────────────────────
//  1. Page elements
// ─────────────────────────────────────────────────────────────────
const el = {
  nav: document.querySelector("#app-nav"),
  cohort: document.querySelector("#cohort-name"),
  badge: document.querySelector("#synthetic-badge"),
  banner: document.querySelector("#filter-banner"),
  bannerText: document.querySelector("#filter-text"),
  clear: document.querySelector("#clear-filter"),
  tiles: document.querySelector("#tiles"),
  filters: document.querySelector("#filters"),
  tableTitle: document.querySelector("#table-title"),
  table: document.querySelector("#table"),
  error: document.querySelector("#error"),
};


// ─────────────────────────────────────────────────────────────────
//  2. Changing the filter = changing the URL
// ─────────────────────────────────────────────────────────────────
//
//  Setting location.hash adds a Back-button entry and fires
//  "hashchange", which redraws. So this function never draws itself.
// ─────────────────────────────────────────────────────────────────
function setFilter(cohort, filter) {
  location.hash = hashWithCohortText(location.hash, filterToText(filter, cohort));
}


// ─────────────────────────────────────────────────────────────────
//  3. Draw everything for the filter in the URL
// ─────────────────────────────────────────────────────────────────
function draw(cohort, whole, nav) {
  // ── a. URL → filter → rows ───────────────────────────────────
  const cohortText = cohortTextFromHash(location.hash);
  const filter = textToFilter(cohortText, cohort);
  const rows = rowsMatching(cohort, filter);
  const summary = summarise(cohort, rows);

  // ── b. links (sidebar, "Open →") carry the same filter ───────
  //    filterToText gives the tidy form, even if the URL had junk
  const tidyText = filterToText(filter, cohort);
  nav.setCohort(tidyText);
  const resolve = (href) => {
    const url = new URL(href, APP_ROOT);
    url.hash = hashWithCohortText("", tidyText);
    return url;
  };

  // ── c. the banner: what's filtered, in words ─────────────────
  el.banner.hidden = !isFiltered(filter);
  el.bannerText.textContent = describeFilter(filter, cohort);

  // ── d. tiles, filter buttons, table ──────────────────────────
  renderTiles(el.tiles, summary, whole, cohort.attributes, resolve);
  renderFilterBar(el.filters, cohort, filter, (next) => setFilter(cohort, next));
  el.tableTitle.textContent = isFiltered(filter)
    ? `Samples in this cohort (${rows.length.toLocaleString("en-US")} of ${whole.samples.toLocaleString("en-US")})`
    : `All samples (${rows.length.toLocaleString("en-US")})`;
  renderSampleTable(el.table, cohort, rows);
}


// ─────────────────────────────────────────────────────────────────
//  4. Start
// ─────────────────────────────────────────────────────────────────
async function start() {
  const nav = startNav(el.nav, "home");     // the sidebar loads on its own
  const cohort = await loadCohort();        // same fetch the sidebar uses

  // ── title ────────────────────────────────────────────────────
  el.cohort.textContent = cohort.cohort;
  el.badge.hidden = !cohort.synthetic;
  document.title = `${cohort.cohort} · GenVisNX`;

  // ── the whole cohort's numbers never change: compute once ────
  const whole = summarise(cohort);

  // ── draw now, and again whenever the URL's filter changes ────
  el.clear.addEventListener("click", () => setFilter(cohort, {}));
  window.addEventListener("hashchange", () => draw(cohort, whole, nav));
  draw(cohort, whole, nav);
}

start().catch((error) => {
  console.error(error);
  el.cohort.textContent = "";
  el.error.hidden = false;
  el.error.textContent = `Couldn't load the cohort: ${error.message}`;
});

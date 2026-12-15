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
//                    reads the cohort from the URL (fields, and any
//                    module selections: shared/selections.js), then:
//                      rowsMatching() ─► overview, filter cards, table,
//                                        "Filtered view" banner,
//                                        sidebar links
//
//    Because every change goes through the URL, Back undoes a click,
//    and a copied link reopens the same cohort.
// ═════════════════════════════════════════════════════════════════

import {
  loadCohort, summarise, rowsMatching, isFiltered,
  filterToText, joinCohortText, cohortTextFromHash, hashWithCohortText,
} from "../shared/cohort.js";
import { resolveCohortText } from "../shared/selections.js";
import { appUrl } from "../shared/study.js";
import { renderCohortBanner } from "../shared/cohort-banner.js";
import { startNav } from "../shared/nav.js";
import { renderOverview } from "./overview.js";
import { renderFilterBar } from "./filter-bar.js";
import { renderGeneCard } from "./gene-card.js";
import { renderSampleTable } from "./sample-table.js";
import { formatCount } from "../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Page elements
// ─────────────────────────────────────────────────────────────────
const el = {
  nav: document.querySelector("#app-nav"),
  cohort: document.querySelector("#cohort-name"),
  badge: document.querySelector("#synthetic-badge"),
  banner: document.querySelector("#cohort-banner"),
  overview: document.querySelector("#overview"),
  filters: document.querySelector("#filters"),
  geneFilter: document.querySelector("#gene-filter"),
  geneCard: document.querySelector("#gene-card"),
  tableCount: document.querySelector("#table-count"),
  table: document.querySelector("#table"),
  error: document.querySelector("#error"),
};


// ─────────────────────────────────────────────────────────────────
//  2. Changing the filter = changing the URL
// ─────────────────────────────────────────────────────────────────
//
//  Setting location.hash adds a Back-button entry and fires
//  "hashchange", which redraws. So this function never draws itself.
//
//  ruleTexts: the module selections to keep. Left out (the filter
//  cards, a field's × in the banner), the current ones stay; the
//  banner passes a new list when a selection is removed or cleared.
// ─────────────────────────────────────────────────────────────────
let currentRuleTexts = [];

function setFilter(cohort, filter, ruleTexts = currentRuleTexts) {
  const text = joinCohortText(filterToText(filter, cohort), ruleTexts);
  location.hash = hashWithCohortText(location.hash, text);
}


// ─────────────────────────────────────────────────────────────────
//  3. Draw everything for the cohort in the URL
// ─────────────────────────────────────────────────────────────────
//
//  draw() waits for module selections to be evaluated (that may load a
//  CN calls file), so two quick URL changes could finish out of order.
//  Each draw takes a ticket; a draw whose ticket is no longer the
//  latest stops before touching the page.
// ─────────────────────────────────────────────────────────────────
let latestDraw = 0;

async function draw(cohort, whole, nav) {
  const ticket = ++latestDraw;

  // ── a. URL → filter (+ rules) → rows ─────────────────────────
  const { filter, rules, ruleTexts, tidyText } =
    await resolveCohortText(cohort, cohortTextFromHash(location.hash));
  if (ticket !== latestDraw) return;                 // a newer URL took over
  currentRuleTexts = ruleTexts;

  const rows = rowsMatching(cohort, filter);
  const summary = summarise(cohort, rows);

  // ── b. links (sidebar, module names) carry the same cohort ───────
  //    tidyText is the cleaned-up form, even if the URL had junk
  nav.setCohort(tidyText);
  const resolve = (href) => {
    const url = appUrl(href);
    url.hash = hashWithCohortText("", tidyText);
    return url;
  };

  // ── c. the "Filtered view" banner (hidden when nothing is) ───
  renderCohortBanner(el.banner, {
    cohort, filter, rules,
    nSamples: rows.length,
    nTotal: whole.samples,
    onChange: (next, nextRuleTexts) => setFilter(cohort, next, nextRuleTexts),
  });

  // ── d. overview strip, filter cards, table ───────────────────
  renderOverview(el.overview, summary, whole, resolve);
  renderFilterBar(el.filters, cohort, filter, (next) => setFilter(cohort, next));

  // the "Mutated genes" card: its button ADDS a rule, keeping the filter
  el.geneFilter.hidden = !cohort.modules.some((m) => m.id === "mut");
  renderGeneCard(el.geneCard, { cohort, filter, ruleTexts },
    (ruleText) => setFilter(cohort, filter, [...ruleTexts, ruleText]));

  // The count lives at the right end of the "Samples" heading, and
  // ONLY there: set from the same rows the table draws, every time,
  // so it can never be stale or shown twice.
  el.tableCount.textContent = isFiltered(filter)
    ? `${formatCount(rows.length)} of ${formatCount(whole.samples)} samples`
    : `${formatCount(rows.length)} samples`;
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
  //    (draw is async now: the first one is awaited so a failure
  //    reaches start()'s error message; later ones log to the console)
  window.addEventListener("hashchange", () => draw(cohort, whole, nav).catch(console.error));
  await draw(cohort, whole, nav);
}

start().catch((error) => {
  console.error(error);
  el.cohort.textContent = "";
  el.error.hidden = false;
  el.error.textContent = error.message;
});

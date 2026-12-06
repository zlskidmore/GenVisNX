// ═════════════════════════════════════════════════════════════════
//  nav.js · The sidebar every page shares
// ═════════════════════════════════════════════════════════════════
//
//      ┌──────────────┐
//      │ GenVisNX     │   the app's name; links home
//      │              │
//      │ ● Cohort     │   the home page: choose who you're looking at
//      │              │
//      │ MODULES      │
//      │ ○ Copy number│   one link per module in cohort.json
//      │              │
//      │ (☀ ☾)        │   the light / dark switch (shared/theme.js)
//      └──────────────┘
//
//  The list of modules comes from cohort.json, not from this file, so
//  a new module appears here as soon as the engine writes it into the
//  cohort. A module with no data for this cohort isn't listed.
//
//  THE COHORT TRAVELS WITH YOU
//    Every link carries the current cohort filter in its hash
//    (#cohort=tissue:primary), so moving between pages keeps it.
//    The page tells the sidebar when the filter changes: startNav()
//    returns { setCohort(text) } for that.
//
//  USE IT on any page:
//      <nav id="app-nav" class="app-nav" aria-label="GenVisNX"></nav>
//      <script type="module">
//        import { startNav } from "../shared/nav.js";
//        startNav(document.querySelector("#app-nav"), "cn");   // "home" on the home page
//      </script>
// ═════════════════════════════════════════════════════════════════

import { APP_ROOT, cohortTextFromHash, hashWithCohortText, loadCohort } from "./cohort.js";
import { createThemeToggle } from "./theme.js";


// ─────────────────────────────────────────────────────────────────
//  0. Icons (Font Awesome 6, the same set the website uses)
// ─────────────────────────────────────────────────────────────────
//
//  Each page loads Font Awesome's stylesheet in its <head>; an icon is
//  then just <i class="fa-solid fa-dna"></i>. Browse the free icons at
//  https://fontawesome.com/search?ic=free
//
//  Keyed by module id (from cohort.json). A module not listed here gets
//  the generic cube, so a new module still has an icon.
// ─────────────────────────────────────────────────────────────────
const ICONS = {
  home: "fa-users",               // the cohort: a group of people
  cn: "fa-chart-column",          // copy number: the recurrence bars
  mut: "fa-dna",                  // mutations
  sv: "fa-circle-nodes",          // structural variants: breakpoints joined by lines
};
const DEFAULT_ICON = "fa-cube";


// ─────────────────────────────────────────────────────────────────
//  1. Draw the sidebar
// ─────────────────────────────────────────────────────────────────
//
//  container   the <nav> element
//  current     "home", or the id of the module this page is ("cn")
//  modules     [{ id, label, href }] from cohort.json
//  cohortText  the filter as text ("tissue:primary"), or "" for everyone
// ─────────────────────────────────────────────────────────────────
export function renderNav(container, current, modules, cohortText = "") {
  // a page's address, plus #cohort=… when a filter is on
  const withCohort = (path) => {
    const url = new URL(path, APP_ROOT);
    url.hash = hashWithCohortText("", cohortText);
    return url;
  };
  const home = withCohort("index.html");

  // ── one link; aria-current tells screen readers (and the CSS)
  //    which page you're on ────────────────────────────────────
  //    The icon is decoration (aria-hidden): the label says it all.
  const link = (href, label, isCurrent, id) => {
    const icon = document.createElement("i");
    icon.className = `fa-solid ${ICONS[id] ?? DEFAULT_ICON} app-nav-icon`;
    icon.setAttribute("aria-hidden", "true");

    const a = document.createElement("a");
    a.href = href;
    a.append(icon, label);
    a.className = "app-nav-link";
    if (isCurrent) a.setAttribute("aria-current", "page");
    return a;
  };

  // ── the app's name ───────────────────────────────────────────
  const brand = document.createElement("a");
  brand.href = home;
  brand.className = "app-nav-brand";
  brand.textContent = "GenVisNX";

  // ── the home page ────────────────────────────────────────────
  const cohortLink = link(home, "Cohort", current === "home", "home");

  // ── the modules ──────────────────────────────────────────────
  const heading = document.createElement("p");
  heading.className = "app-nav-heading";
  heading.textContent = "Modules";

  const list = document.createElement("ul");
  list.className = "app-nav-list";
  for (const module of modules) {
    const item = document.createElement("li");
    item.append(link(withCohort(module.href), module.label, current === module.id, module.id));
    list.append(item);
  }

  // ── the light / dark switch (shared/theme.js) ────────────────
  const toggle = createThemeToggle();

  container.replaceChildren(brand, cohortLink, heading, list, toggle);
}


// ─────────────────────────────────────────────────────────────────
//  2. Load the cohort, then draw
// ─────────────────────────────────────────────────────────────────
//
//  If cohort.json can't be loaded, the sidebar still draws, with only
//  the home link, so a page never loses its way back.
//
//  The filter starts as whatever is in this page's address, and the
//  page can change it later with setCohort(text).
// ─────────────────────────────────────────────────────────────────
export function startNav(container, current) {
  let modules = [];
  let cohortText = cohortTextFromHash(location.hash);
  const draw = () => renderNav(container, current, modules, cohortText);

  draw();                                            // something on screen at once
  loadCohort()
    .then((cohort) => {
      modules = cohort.modules;
      draw();
    })
    .catch((error) => {
      console.warn("Sidebar: couldn't load the cohort; showing the home link only.", error);
    });

  return {
    setCohort(text) {
      cohortText = text;
      draw();
    },
  };
}

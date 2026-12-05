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
//      └──────────────┘
//
//  The list of modules comes from cohort.json, not from this file, so
//  a new module appears here as soon as the engine writes it into the
//  cohort. A module with no data for this cohort isn't listed.
//
//  USE IT on any page:
//      <nav id="app-nav" class="app-nav" aria-label="GenVisNX"></nav>
//      <script type="module">
//        import { startNav } from "../shared/nav.js";
//        startNav(document.querySelector("#app-nav"), "cn");   // "home" on the home page
//      </script>
// ═════════════════════════════════════════════════════════════════

import { APP_ROOT, loadCohort } from "./cohort.js";


// ─────────────────────────────────────────────────────────────────
//  1. Draw the sidebar
// ─────────────────────────────────────────────────────────────────
//
//  container  the <nav> element
//  current    "home", or the id of the module this page is ("cn")
//  modules    [{ id, label, href }] from cohort.json
// ─────────────────────────────────────────────────────────────────
export function renderNav(container, current, modules) {
  const home = new URL("index.html", APP_ROOT);

  // ── one link; aria-current tells screen readers (and the CSS)
  //    which page you're on ────────────────────────────────────
  const link = (href, label, isCurrent) => {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = label;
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
  const cohortLink = link(home, "Cohort", current === "home");

  // ── the modules ──────────────────────────────────────────────
  const heading = document.createElement("p");
  heading.className = "app-nav-heading";
  heading.textContent = "Modules";

  const list = document.createElement("ul");
  list.className = "app-nav-list";
  for (const module of modules) {
    const item = document.createElement("li");
    item.append(link(new URL(module.href, APP_ROOT), module.label, current === module.id));
    list.append(item);
  }

  container.replaceChildren(brand, cohortLink, heading, list);
}


// ─────────────────────────────────────────────────────────────────
//  2. Load the cohort, then draw
// ─────────────────────────────────────────────────────────────────
//
//  If cohort.json can't be loaded, the sidebar still draws, with only
//  the home link, so a page never loses its way back.
// ─────────────────────────────────────────────────────────────────
export async function startNav(container, current) {
  renderNav(container, current, []);                 // something on screen at once
  try {
    const cohort = await loadCohort();
    renderNav(container, current, cohort.modules);
  } catch (error) {
    console.warn("Sidebar: couldn't load the cohort; showing the home link only.", error);
  }
}

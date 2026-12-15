// ═════════════════════════════════════════════════════════════════
//  mutation-page.js · What the mutation pages have in common
// ═════════════════════════════════════════════════════════════════
//
//  The Oncoprint, Mutation network and Mutation landscape read the
//  same data and follow the same cohort; the first two also end in the
//  same lollipop plot. Only the picture in the middle differs, so a page
//  gives this file ONE function that draws it:
//
//      const page = startMutationPage({
//        navId: "mut",
//        hint: "Click a gene…",
//        draw({ samples, loaded, view, animate, isCurrent }) { … },   may be async; view: the cohort
//      });
//      page.openGene("TP53")        a click on a gene: its lollipop plot
//
//  THE FLOW
//    load the data once (mutation-source.js)  →  (on every address change)  pick the cohort's
//    samples  →  the page's draw()  →  the lollipop plot
//
//  THE HTML IT EXPECTS
//    #app-nav  #cohort-banner  #filter-strip  #source  #vcf-file
//    #headline  #chart
//    #lollipop-section    leave it out for a page with no lollipop plot
// ═════════════════════════════════════════════════════════════════

import { createLollipopSection } from "./lollipop-section.js";
import { loadStudyMutations, loadVcfFromFile } from "./mutation-source.js";
import { setHashParams } from "../../shared/page-hash.js";
import { renderCohortBanner } from "../../shared/cohort-banner.js";
import {
  cohortTextFromHash, filterToText, hashWithCohortText, isFiltered,
  joinCohortText, loadCohort, rowsMatching, splitCohortText,
} from "../../shared/cohort.js";
import { make } from "../../shared/dom.js";
import { renderFilterStrip } from "../../shared/filter-strip.js";
import { startNav } from "../../shared/nav.js";
import { resolveCohortText } from "../../shared/selections.js";
import { appUrl } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. Which samples: the VCF's, narrowed by the cohort
// ─────────────────────────────────────────────────────────────────
//
//  The page shows every sample IN THE VCF that's also in the cohort.
//  A sample with no mutations is still kept: it was sequenced, so
//  it belongs in the denominator ("TP53 in 42% of samples").
//
//  Samples the sample sheet doesn't know (your own VCF, say) can't be
//  filtered, so with an unknown VCF and a cohort we keep the ones we
//  CAN match and say how many we dropped.
//
//  Returns
//    samples   VCF samples that pass the filter
//    view      everything the banner and the filter strip need:
//              cohort, filter, rules, tidyText, and `within`, the
//              cohort.json rows that are in this VCF (the strip's
//              chips count only those)
//              null if cohort.json can't be loaded
// ─────────────────────────────────────────────────────────────────
async function cohortSamples(vcfSamples, cohortText) {
  let cohort;
  try {
    cohort = await loadCohort();
  } catch (error) {
    console.warn("Mutations: no cohort.json, so no cohort filter.", error);
    return { samples: vcfSamples, view: null };
  }

  const { filter, rules, tidyText } = await resolveCohortText(cohort, cohortText);
  const inVcf = new Set(vcfSamples);
  const within = cohort.samples.sample_id.flatMap((id, i) => (inVcf.has(id) ? [i] : []));
  const view = {
    cohort, filter, rules, tidyText, within,
    filtered: isFiltered(filter),
    nTotal: cohort.samples.sample_id.length,
  };
  if (!view.filtered) return { samples: vcfSamples, view: { ...view, nSamples: view.nTotal } };

  const keep = new Set(rowsMatching(cohort, filter).map((i) => cohort.samples.sample_id[i]));
  return {
    samples: vcfSamples.filter((s) => keep.has(s)),
    view: { ...view, nSamples: keep.size },
  };
}


// ─────────────────────────────────────────────────────────────────
//  2. The page
// ─────────────────────────────────────────────────────────────────
export function startMutationPage({ navId, hint, draw }) {
  const el = {
    nav: document.querySelector("#app-nav"),
    banner: document.querySelector("#cohort-banner"),
    strip: document.querySelector("#filter-strip"),
    source: document.querySelector("#source"),
    file: document.querySelector("#vcf-file"),
    headline: document.querySelector("#headline"),
    chart: document.querySelector("#chart"),
  };
  const nav = startNav(el.nav, navId);
  const lollipopSection = document.querySelector("#lollipop-section");      // null: this page has none
  const lollipop = lollipopSection && createLollipopSection(lollipopSection, { hint });
  let loaded = null;                                  // the data, once loaded (mutation-source.js)

  // ── a. draw everything, for what the address says now ────────
  //    animate: true when the ADDRESS changed, so the plot moves to
  //    the new picture. A first drawing or a resize just draws.
  //
  //    Two quick clicks can overlap (the cohort is resolved
  //    asynchronously), so each render takes a ticket; a render whose
  //    ticket is stale stops before drawing.
  let latestRender = 0;

  async function render({ animate = false } = {}) {
    if (!loaded) return;
    const ticket = ++latestRender;
    const { samples, view } = await cohortSamples(loaded.vcf.samples, cohortTextFromHash(location.hash));
    if (ticket !== latestRender) return;              // a newer address took over
    nav.setCohort(view?.tidyText ?? "");
    renderBanner(view, samples.length);
    renderStrip(view);
    el.source.textContent = loaded.name;

    // a page may leave samples out (hypermutated ones, say); draw() then
    // returns the ones it kept, and the lollipop plot counts the same
    const shown = await draw({ samples, loaded, view, animate, isCurrent: () => ticket === latestRender }) ?? samples;
    if (ticket !== latestRender) return;
    await lollipop?.render({
      vcfFile: loaded, samples: shown, view, animate, isCurrent: () => ticket === latestRender,
    });
  }

  // ── b. the cohort: its banner, its pinned filters ────────────
  // ── A cohort change from this page: keep the rules, swap the fields ─
  function changeCohort(view, nextFilter, ruleTexts = splitCohortText(view.tidyText).ruleTexts) {
    setHashParams({}, joinCohortText(filterToText(nextFilter, view.cohort), ruleTexts));
  }

  // ── The "Home" link, carrying the current cohort ─────────────────
  function homeHref(view) {
    const home = appUrl("index.html");
    home.hash = hashWithCohortText("", view?.tidyText ?? "");
    return home;
  }

  // ── The pinned filters, right above the plot ────────────────────
  //    Changing one rewrites the URL, and the hashchange redraws THIS
  //    page in place: no page load, so the plot can move to the new
  //    cohort instead of reappearing.
  function renderStrip(view) {
    if (!view) {
      el.strip.hidden = true;
      return;
    }
    renderFilterStrip(el.strip, {
      cohort: view.cohort,
      filter: view.filter,
      within: view.within,
      homeHref: homeHref(view),
      onChange: (next) => changeCohort(view, next),
    });
  }

  // ── The "Filtered view" banner (shared with every page) ─────────
  function renderBanner(view, nShown) {
    if (!view?.filtered) {
      renderCohortBanner(el.banner, { filter: {} });     // no filter: hidden
      return;
    }
    renderCohortBanner(el.banner, {
      cohort: view.cohort,
      filter: view.filter,
      rules: view.rules,
      nSamples: view.nSamples,
      nTotal: view.nTotal,
      note: `Mutations: ${nShown} of ${loaded.vcf.samples.length} samples in ${loaded.name}.`,
      changeHref: homeHref(view),
      onChange: (next, ruleTexts) => changeCohort(view, next, ruleTexts),
    });
  }

  // ── c. start ─────────────────────────────────────────────────
  async function load(promise) {
    el.headline.textContent = "Reading the mutations…";
    try {
      loaded = await promise;
      lollipop?.setGenes(loaded.geneNames);            // every gene with a variant
      await render();
    } catch (error) {
      console.error(error);
      el.headline.replaceChildren(make("span", "error", error.message));
    }
  }

  el.file.addEventListener("change", () => {
    if (el.file.files[0]) load(loadVcfFromFile(el.file.files[0]));
  });
  window.addEventListener("hashchange", () => render({ animate: true }));

  // redraw when the page changes width (the plot fills the column)
  let lastWidth = 0;
  new ResizeObserver(() => {
    if (el.chart.clientWidth !== lastWidth) {
      lastWidth = el.chart.clientWidth;
      render();
    }
  }).observe(el.chart);

  load(loadStudyMutations());

  return { openGene: lollipop?.open };
}

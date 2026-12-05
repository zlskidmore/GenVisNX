// ═════════════════════════════════════════════════════════════════
//  main.js · The mutation page: load a VEP VCF, draw the oncoprint
// ═════════════════════════════════════════════════════════════════
//
//  The files, by job:
//    consequence.js      VEP terms → the six classes (and their colours)
//    vcf.js              VEP-annotated VCF → a long table of mutations
//    oncoprint-data.js   that table → gene order, sample order, bar counts
//    oncoprint-plot.js   drawing it (D3)
//    main.js             this file: loading, the cohort, the controls
//
//  WHAT'S IN THE ADDRESS BAR
//    #genes=20            how many genes to show
//    #cohort=…            the cohort from the home page (same as every page)
//    ?vcf=data/…/x.vcf    a different VCF, relative to web/  (optional)
//
//  THE FLOW
//    load the VCF once  →  (on every hash change)  pick the cohort's
//    samples  →  buildOncoprint  →  draw + text
// ═════════════════════════════════════════════════════════════════

import { parseVcf } from "./vcf.js";
import { CLASSES } from "./consequence.js";
import { buildOncoprint } from "./oncoprint-data.js";
import { createOncoprint } from "./oncoprint-plot.js";
import { startNav } from "../../shared/nav.js";
import {
  APP_ROOT, cohortTextFromHash, filterToText, hashWithCohortText, isFiltered,
  joinCohortText, loadCohort, rowsMatching, splitCohortText,
} from "../../shared/cohort.js";
import { resolveCohortText } from "../../shared/selections.js";
import { renderCohortBanner } from "../../shared/cohort-banner.js";
import { renderFilterStrip } from "../../shared/filter-strip.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings and the page's elements
// ─────────────────────────────────────────────────────────────────
const DEMO_VCF = "data/demo/mutations.vep.vcf";      // relative to web/
const GENE_CHOICES = [10, 20, 30, 50];
const DEFAULT_GENES = 20;

const el = {
  nav: document.querySelector("#app-nav"),
  banner: document.querySelector("#cohort-banner"),
  strip: document.querySelector("#filter-strip"),
  source: document.querySelector("#source"),
  file: document.querySelector("#vcf-file"),
  genes: document.querySelector("#genes"),
  legend: document.querySelector("#legend"),
  headline: document.querySelector("#headline"),
  chart: document.querySelector("#chart"),
  note: document.querySelector("#note"),
};

const nav = startNav(el.nav, "mut");
const plot = createOncoprint(el.chart);


// ─────────────────────────────────────────────────────────────────
//  2. The page's own settings in the hash (genes=)
// ─────────────────────────────────────────────────────────────────
//  hashWithCohortText / cohortTextFromHash look after cohort=; these
//  two look after genes= and leave everything else alone.
function genesFromHash() {
  const part = location.hash.replace(/^#/, "").split("&").find((p) => p.startsWith("genes="));
  const n = Number(part?.slice(6));
  return GENE_CHOICES.includes(n) ? n : DEFAULT_GENES;
}

function setHash({ genes = genesFromHash(), cohort = cohortTextFromHash(location.hash) }) {
  const others = location.hash.replace(/^#/, "").split("&")
    .filter((p) => p && !p.startsWith("genes=") && !p.startsWith("cohort="));
  const parts = genes === DEFAULT_GENES ? others : [`genes=${genes}`, ...others];
  location.hash = hashWithCohortText(parts.length ? "#" + parts.join("&") : "", cohort);
}


// ─────────────────────────────────────────────────────────────────
//  3. Loading a VCF: from the server, or from a file you pick
// ─────────────────────────────────────────────────────────────────
//
//  A .vcf.gz is unzipped in the browser (DecompressionStream). VEP's
//  bgzip output is several gzip blocks in a row; modern browsers read
//  those too, but if one doesn't, unzip it first (gunzip -k).
// ─────────────────────────────────────────────────────────────────
async function readText(blobOrResponse, name) {
  if (!name.endsWith(".gz")) return blobOrResponse.text();
  const stream = (blobOrResponse.body ?? blobOrResponse.stream())
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

async function loadFromServer(path) {
  const url = new URL(path, APP_ROOT);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
  return { name: path.split("/").pop(), vcf: parseVcf(await readText(response, path)) };
}

async function loadFromFile(file) {
  return { name: file.name, vcf: parseVcf(await readText(file, file.name)) };
}


// ─────────────────────────────────────────────────────────────────
//  4. Which samples: the VCF's, narrowed by the cohort
// ─────────────────────────────────────────────────────────────────
//
//  The x-axis is every sample IN THE VCF that's also in the cohort.
//  A sample with no mutations is still a column: it was sequenced, so
//  it belongs in the denominator ("TP53 in 42% of samples").
//
//  Samples the sample sheet doesn't know (your own VCF, say) can't be
//  filtered, so with an unknown VCF and a cohort we keep the ones we
//  CAN match and say how many we dropped.
//
//  Returns
//    samples   the x-axis: VCF samples that pass the filter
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
//  5. Drawing the page
// ─────────────────────────────────────────────────────────────────
let loaded = null;                                    // { name, vcf } once loaded

//  animate: true when the COHORT or the gene count changed (a URL
//  change), so the plot moves to the new picture. A first drawing or
//  a resize just draws: there's nothing to move from.
//
//  Two quick clicks can overlap (the cohort is resolved asynchronously),
//  so each render takes a ticket; a render whose ticket is stale stops
//  before drawing, as the home page does.
let latestRender = 0;

async function render({ animate = false } = {}) {
  if (!loaded) return;
  const ticket = ++latestRender;
  const nGenes = genesFromHash();
  el.genes.value = String(nGenes);

  // ── a. the cohort ──────────────────────────────────────────────
  const { samples, view } = await cohortSamples(loaded.vcf.samples, cohortTextFromHash(location.hash));
  if (ticket !== latestRender) return;                // a newer URL took over
  nav.setCohort(view?.tidyText ?? "");
  renderBanner(view, samples.length);
  renderStrip(view);

  // ── b. the numbers, then the picture ───────────────────────────
  const op = buildOncoprint(samples, loaded.vcf.mutations, nGenes);
  renderText(op);
  //  An empty cohort still draws (every column leaves), so the plot
  //  can grow back from nothing when the cohort widens again.
  plot.draw(op, { animate });
}

// ── A cohort change from this page: keep the rules, swap the fields ─
function changeCohort(view, nextFilter, ruleTexts = splitCohortText(view.tidyText).ruleTexts) {
  setHash({ cohort: joinCohortText(filterToText(nextFilter, view.cohort), ruleTexts) });
}

// ── The "Home" link, carrying the current cohort ─────────────────
function homeHref(view) {
  const home = new URL("index.html", APP_ROOT);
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

// ── The headline: the one sentence a reader should take away ────
function renderText(op) {
  const n = op.samples.length;
  if (n === 0) {
    el.headline.textContent = "No samples in this VCF are in the chosen cohort.";
  } else if (op.genes.length === 0) {
    el.headline.textContent = `None of the ${n} samples has a coding mutation.`;
  } else {
    const top = op.genes[0];
    const pct = Math.round((100 * top.nSamples) / n);
    el.headline.innerHTML = `<em>${top.gene}</em> is the most recurrent gene: mutated in `
      + `<strong>${top.nSamples} of ${n}</strong> samples (${pct}%).`;
  }

  // what was read but not drawn, so nothing disappears silently
  const s = loaded.vcf.skipped;
  el.source.textContent = loaded.name;
  el.note.textContent =
    `${op.nMutations} coding mutations in ${op.nMutated} of ${n} samples. `
    + `Not shown: ${s.filtered} filtered record${s.filtered === 1 ? "" : "s"} (FILTER not PASS), `
    + `${s.notCoding} non-coding or synonymous call${s.notCoding === 1 ? "" : "s"}`
    + (s.noAnnotation ? `, ${s.noAnnotation} call${s.noAnnotation === 1 ? "" : "s"} with no matching CSQ entry` : "")
    + ".";
}

// ── The legend: built from CLASSES, so it can't disagree with the plot
function renderLegend() {
  el.legend.replaceChildren(
    ...CLASSES.map((c) => {
      const item = document.createElement("span");
      item.innerHTML = `<span class="swatch mut-${c.id}"></span>${c.label}`;
      return item;
    }),
    Object.assign(document.createElement("span"), {
      innerHTML: `<span class="swatch multi"><span></span></span>2+ in one gene`,
    }),
  );
}


// ─────────────────────────────────────────────────────────────────
//  6. Start
// ─────────────────────────────────────────────────────────────────
async function load(promise) {
  el.headline.textContent = "Reading the VCF…";
  try {
    loaded = await promise;
    await render();
  } catch (error) {
    console.error(error);
    el.headline.innerHTML = `<span class="error">${error.message}</span>`;
  }
}

renderLegend();
el.genes.replaceChildren(...GENE_CHOICES.map((n) => new Option(`${n} genes`, String(n))));
el.genes.addEventListener("change", () => setHash({ genes: Number(el.genes.value) }));
el.file.addEventListener("change", () => {
  if (el.file.files[0]) load(loadFromFile(el.file.files[0]));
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

load(loadFromServer(new URLSearchParams(location.search).get("vcf") ?? DEMO_VCF));

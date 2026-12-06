// ═════════════════════════════════════════════════════════════════
//  main.js · The mutation page: load a VEP VCF, draw the oncoprint
// ═════════════════════════════════════════════════════════════════
//
//  The files, by job:
//    consequence.js      VEP terms → the six classes (and their colours)
//    vcf.js              VEP-annotated VCF → a long table of variants
//    oncoprint-data.js   that table → gene order, sample order, bar counts
//    oncoprint-plot.js   drawing it (D3)
//    gene-model.js       one gene from the GTF-derived files; the x-axis
//    lollipop-data.js    one gene's variants → sites (one per position)
//    lollipop-plot.js    drawing them on the gene (D3)
//    site-panel.js       the side panel for a clicked site
//    main.js             this file: loading, the cohort, the controls
//
//  WHAT'S IN THE ADDRESS BAR
//    #genes=20            how many genes to show
//    #gene=TP53           the gene in the lollipop plot (click one in the oncoprint)
//    #scale=true          the lollipop's true-scale axis (default: introns compressed)
//    #cohort=…            the cohort from the home page (same as every page)
//    ?vcf=data/…/x.vcf    a different VCF, relative to web/  (optional)
//
//  THE FLOW
//    load the VCF once  →  (on every hash change)  pick the cohort's
//    samples  →  buildOncoprint  →  draw + text
//                       →  the gene's model  →  buildLollipop  →  draw + text
// ═════════════════════════════════════════════════════════════════

import { parseVcf } from "./vcf.js";
import { CLASSES } from "./consequence.js";
import { buildOncoprint } from "./oncoprint-data.js";
import { createOncoprint } from "./oncoprint-plot.js";
import { buildAxis, geneFromTable, normalizeChrom } from "./gene-model.js";
import { buildLollipop } from "./lollipop-data.js";
import { createLollipop } from "./lollipop-plot.js";
import { renderSitePanel } from "./site-panel.js";
import { startNav } from "../../shared/nav.js";
import {
  APP_ROOT, cohortTextFromHash, fieldValue, filterFields, filterToText, hashWithCohortText,
  isFiltered, joinCohortText, loadCohort, rowsMatching, splitCohortText,
} from "../../shared/cohort.js";
import { loadPins, pinnedFields } from "../../shared/pins.js";
import { resolveCohortText } from "../../shared/selections.js";
import { renderCohortBanner } from "../../shared/cohort-banner.js";
import { renderFilterStrip } from "../../shared/filter-strip.js";
import { formatCount } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings and the page's elements
// ─────────────────────────────────────────────────────────────────
const DEMO_VCF = "data/demo/mutations.vep.vcf";      // relative to web/
//  The gene files the CN page's track uses, made from the GTF by
//  cn-portal/tools/make_annotation.py (one JSON per chromosome).
const GENE_FILES = new URL("cn-portal/data/annotation/GRCh38/genes/", APP_ROOT);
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
  // ── the lollipop section ──
  lolliSection: document.querySelector("#lollipop-section"),
  geneForm: document.querySelector("#gene-form"),
  gene: document.querySelector("#gene"),
  geneList: document.querySelector("#gene-list"),
  scale: document.querySelector("#scale"),
  lolliLegend: document.querySelector("#lollipop-legend"),
  lolliHeadline: document.querySelector("#lollipop-headline"),
  lolliBody: document.querySelector("#lollipop-body"),
  lollipop: document.querySelector("#lollipop"),
  panel: document.querySelector("#site-panel"),
  lolliNote: document.querySelector("#lollipop-note"),
};

const nav = startNav(el.nav, "mut");
const plot = createOncoprint(el.chart, {
  // a click on a gene opens its lollipop plot (and scrolls to it)
  onGeneClick: (gene) => {
    scrollToLollipop = true;
    setHash({ gene });
  },
});
const lolliPlot = createLollipop(el.lollipop, { onSelect: (site) => selectSite(site.key) });


// ─────────────────────────────────────────────────────────────────
//  2. The page's own settings in the hash (genes=, gene=, scale=)
// ─────────────────────────────────────────────────────────────────
//  hashWithCohortText / cohortTextFromHash look after cohort=; these
//  look after the page's own three and leave everything else alone.
//  A setting at its default is left OUT of the URL, so links stay short.
const OWN_KEYS = ["genes", "gene", "scale"];

// One of this page's own settings from the address, or null
function hashParam(key) {
  const part = location.hash.replace(/^#/, "").split("&").find((p) => p.startsWith(`${key}=`));
  return part ? decodeURIComponent(part.slice(key.length + 1)) : null;
}

// How many genes to show (one of GENE_CHOICES)
function genesFromHash() {
  const n = Number(hashParam("genes"));
  return GENE_CHOICES.includes(n) ? n : DEFAULT_GENES;
}
// The gene whose lollipop is open ("TP53"), or null for none
const geneFromHash = () => hashParam("gene") || null;
// The lollipop's x-axis: true = every base the same width; false (the
// default, so absent from the address) = introns squeezed
const trueScaleFromHash = () => hashParam("scale") === "true";

// Write the page's settings into the address. Anything left out keeps
// its current value; Back then steps through the changes.
function setHash({
  genes = genesFromHash(), gene = geneFromHash(), trueScale = trueScaleFromHash(),
  cohort = cohortTextFromHash(location.hash),
}) {
  const others = location.hash.replace(/^#/, "").split("&")
    .filter((p) => p && !p.startsWith("cohort=") && !OWN_KEYS.some((k) => p.startsWith(`${k}=`)));
  const own = [
    genes !== DEFAULT_GENES && `genes=${genes}`,
    gene && `gene=${encodeURIComponent(gene)}`,
    trueScale && "scale=true",
  ].filter(Boolean);
  const parts = [...own, ...others];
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

// The demo VCF (or any path), fetched from the server
async function loadFromServer(path) {
  const url = new URL(path, APP_ROOT);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
  return { name: path.split("/").pop(), vcf: parseVcf(await readText(response, path)) };
}

// A VCF you picked with "Open a VCF…": read in the browser, never uploaded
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
  plot.draw(op, { animate, selectedGene: geneFromHash() });

  // ── c. the lollipop plot, for the chosen gene ─────────────────
  await renderLollipop(samples, view, { animate, ticket });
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
//  5b. The lollipop plot: one gene, below the oncoprint
// ─────────────────────────────────────────────────────────────────
//
//  The gene's chromosome comes from the VCF (any variant annotated to
//  that SYMBOL); its structure from that chromosome's gene file. Both
//  files are fetched once and kept.
// ─────────────────────────────────────────────────────────────────
const geneTables = new Map();                         // chrom → Promise of the parsed file
let lolli = null;                                     // what's drawn: { gene, lp, model, axis, view }
let selectedKey = null;                               // the clicked site (kept across cohort changes)
let scrollToLollipop = false;                         // set by an oncoprint click

// The gene's exons and coding region, from the annotation files the CN
// page's tools make; { model } or { error } that the page can show
async function loadGeneModel(gene) {
  const hit = loaded.vcf.variants.find((v) => v.gene === gene);
  if (!hit) return { error: `${gene} has no variants in ${loaded.name}.` };
  const chrom = normalizeChrom(hit.chrom);

  if (!geneTables.has(chrom)) {
    geneTables.set(chrom, fetch(new URL(`${chrom}.json`, GENE_FILES))
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null));
  }
  const table = await geneTables.get(chrom);
  if (!table) {
    return { error: `No gene annotation for ${chrom}. Make it from the GTF with `
      + `cn-portal/tools/make_annotation.py (see web/mutation/demo/make_demo.py, RUN IT).` };
  }
  const model = geneFromTable(table, gene, chrom);
  return model ? { model } : { error: `${gene} isn't in the gene annotation for ${chrom}.` };
}

// Draw (or hide) the lollipop plot for the gene in the address
async function renderLollipop(samples, view, { animate, ticket }) {
  const gene = geneFromHash();
  el.gene.value = gene ?? "";
  for (const button of el.scale.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String((button.value === "true") === trueScaleFromHash()));
  }

  // ── a. no gene yet: the hint ──────────────────────────────────
  if (!gene) {
    lolli = null;
    el.lolliBody.hidden = true;
    el.lolliLegend.replaceChildren();
    el.lolliNote.textContent = "";
    el.lolliHeadline.textContent = "Click a gene in the oncoprint (its name, row or bar), or type one above, "
      + "to see where its variants fall.";
    return;
  }

  // ── b. the gene's structure ───────────────────────────────────
  const { model, error } = await loadGeneModel(gene);
  if (ticket !== latestRender) return;
  if (error) {
    lolli = null;
    el.lolliBody.hidden = true;
    el.lolliLegend.replaceChildren();
    el.lolliNote.textContent = "";
    el.lolliHeadline.innerHTML = `<span class="error">${error}</span>`;
    return;
  }

  // ── c. a NEW gene starts with nothing selected, and doesn't morph
  //       out of the old one (different keys); same gene: animate
  if (lolli?.gene !== gene) selectedKey = null;
  const lp = buildLollipop(loaded.vcf.variants, model, samples);
  const axis = buildAxis(model, { mode: trueScaleFromHash() ? "true" : "compressed" });
  lolli = { gene, lp, model, axis, view };

  el.lolliBody.hidden = false;
  renderLollipopText(lp, model);
  renderLollipopLegend(lp);
  if (!lp.sites.some((s) => s.key === selectedKey)) selectedKey = null;   // gone from this cohort
  lolliPlot.draw(lp, model, axis, { animate, selectedKey });
  renderPanel();

  if (scrollToLollipop) {
    scrollToLollipop = false;
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.lolliSection.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }
}

// ── A click on a lollipop: remember it, ring it, fill the panel ──
function selectSite(key) {
  if (!lolli) return;
  selectedKey = key;
  lolliPlot.draw(lolli.lp, lolli.model, lolli.axis, { selectedKey });
  renderPanel();
}

// Fill the side panel with the clicked lollipop's site (or a hint)
function renderPanel() {
  const site = lolli?.lp.sites.find((s) => s.key === selectedKey) ?? null;
  renderSitePanel(el.panel, site, {
    gene: lolli?.gene,
    nSamples: lolli?.lp.nSamples ?? 0,
    describe: describerFor(lolli?.view),
    onClose: () => selectSite(null),
  });
}

//  Words for a sample in the panel: the values of your PINNED category
//  filters ("Subtype A · primary"), the same fields the strip shows.
function describerFor(view) {
  if (!view) return () => [];
  const fields = pinnedFields(filterFields(view.cohort), loadPins()).filter((f) => f.type !== "numeric");
  const row = new Map(view.cohort.samples.sample_id.map((id, i) => [id, i]));
  return (sample) => (row.has(sample)
    ? fields.map((f) => fieldValue(view.cohort, f.key, row.get(sample))).filter((v) => v !== null)
    : []);
}

// ── The lollipop's sentence ─────────────────────────────────────
function renderLollipopText(lp, model) {
  const n = lp.nSamples;
  const pct = (k) => (n ? Math.round((100 * k) / n) : 0);
  const name = `<em>${model.name}</em>`;
  const nUp = lp.sites.filter((s) => s.side === "up").length;

  if (n === 0) {
    el.lolliHeadline.textContent = "No samples in this VCF are in the chosen cohort.";
  } else if (lp.top) {
    el.lolliHeadline.innerHTML = `${name}: ${lp.nProtein} protein-changing mutation${lp.nProtein === 1 ? "" : "s"} `
      + `at ${nUp} position${nUp === 1 ? "" : "s"}, in <strong>${lp.nCarriers} of ${n}</strong> samples (${pct(lp.nCarriers)}%). `
      + `The most recurrent is <strong>${lp.top.label || `${lp.top.chrom}:${formatCount(lp.top.pos)}`}</strong> `
      + `(${lp.top.nSamples} sample${lp.top.nSamples === 1 ? "" : "s"}).`;
  } else if (lp.topOther) {
    el.lolliHeadline.innerHTML = `${name} has no protein-changing mutations here, but `
      + `<strong>${lp.nOther}</strong> variant${lp.nOther === 1 ? "" : "s"} below the gene; the most recurrent, at `
      + `<strong>${lp.topOther.chrom}:${formatCount(lp.topOther.pos)}</strong>, is in ${lp.topOther.nSamples} of ${n} samples `
      + `(${pct(lp.topOther.nSamples)}%).`;
  } else {
    el.lolliHeadline.innerHTML = `None of the ${n} samples has a variant in ${name}.`;
  }

  el.lolliNote.textContent = `Above the gene: protein-changing variants, coloured by class. `
    + `Below: the other ${lp.nOther} variant${lp.nOther === 1 ? "" : "s"} in the gene and 2 kb either side `
    + `(intron, UTR, synonymous, promoter). Stick length and head area: samples at that position. `
    + (trueScaleFromHash() ? "True scale: every base the same width."
      : "Introns are drawn shorter than they are, so the exons get the room.");
}

// ── The lollipop's legend: only the classes this gene has ───────
function renderLollipopLegend(lp) {
  const present = new Set(lp.sites.map((s) => s.classId).filter(Boolean));
  const item = (className, label) => {
    const span = document.createElement("span");
    span.innerHTML = `<span class="swatch round ${className}"></span>${label}`;
    return span;
  };
  el.lolliLegend.replaceChildren(
    ...CLASSES.filter((c) => present.has(c.id)).map((c) => item(`mut-${c.id}`, c.label)),
    item("nc", "Not protein-changing (below)"),
  );
}


// ─────────────────────────────────────────────────────────────────
//  6. Start
// ─────────────────────────────────────────────────────────────────
async function load(promise) {
  el.headline.textContent = "Reading the VCF…";
  try {
    loaded = await promise;
    // the gene box offers every gene with a variant in this VCF
    const genes = [...new Set(loaded.vcf.variants.map((v) => v.gene))].sort();
    el.geneList.replaceChildren(...genes.map((g) => new Option(g)));
    await render();
  } catch (error) {
    console.error(error);
    el.headline.innerHTML = `<span class="error">${error.message}</span>`;
  }
}

renderLegend();
el.genes.replaceChildren(...GENE_CHOICES.map((n) => new Option(`${n} genes`, String(n))));
el.genes.addEventListener("change", () => setHash({ genes: Number(el.genes.value) }));
el.geneForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setHash({ gene: el.gene.value.trim() || null });
});
el.gene.addEventListener("change", () => setHash({ gene: el.gene.value.trim() || null }));
el.scale.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) setHash({ trueScale: button.value === "true" });
});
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

// ═════════════════════════════════════════════════════════════════
//  lollipop-section.js · The "Lollipop plot" section, for any page
// ═════════════════════════════════════════════════════════════════
//
//  Two pages end in a lollipop plot: the Oncoprint and the Mutation
//  network. This file is that whole section: its controls, the plot,
//  the sentence above it and the side panel. The page only says WHICH
//  samples; the gene comes from the address (#gene=TP53).
//
//  USE IT
//      <section id="lollipop-section" class="page-section"></section>
//
//      const lollipop = createLollipopSection(section, { hint });
//      lollipop.setGenes(["KRAS", "TP53"])     what the Gene box offers
//      lollipop.render({ … })                  on every address change
//      lollipop.open("TP53")                   a click on a gene
//
//  THE LEGEND IS A SET OF SWITCHES: a class switched off leaves the plot,
//  its counts and the "Use these samples" buttons (#classes=missense,other;
//  "other" is everything below the gene; left out = all of them).
//
//  SEVERAL GENES (any of / all of / none of) are chosen on the Cohort
//  page: home/gene-card.js.
//
//  Styles: mutation/mutation.css §3.
// ═════════════════════════════════════════════════════════════════

import { CLASSES } from "./consequence.js";
import { buildAxis, geneFromTable, viewFromText, viewToText } from "./gene-model.js";
import { buildLollipop } from "./lollipop-data.js";
import { createOverview } from "./lollipop-overview.js";
import { LAYOUT, createLollipop } from "./lollipop-plot.js";
import { hashParam, setHashParams } from "../../shared/page-hash.js";
import {
  ALL_CLASSES, geneArgs, samplesForGene, siteArgs,
} from "./selection.js";
import { renderSitePanel } from "./site-panel.js";
import { useSamplesButton } from "./use-samples.js";
import { APP_ROOT } from "../../shared/cohort.js";
import { formatCount, make, reducedMotion } from "../../shared/dom.js";
import { pinnedDescriber } from "../../shared/pins.js";
import { annotationPath } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. The section's HTML
// ─────────────────────────────────────────────────────────────────
const TEMPLATE = `
  <header class="section-head">
    <h2 id="lollipop-title">Lollipop plot</h2>
  </header>

  <div class="controls">
    <form id="gene-form" role="search">
      <label for="gene">Gene</label>
      <input id="gene" list="gene-list" autocomplete="off" spellcheck="false" placeholder="TP53">
      <datalist id="gene-list"></datalist>
    </form>
    <div id="scale" class="toggle" role="group" aria-label="Gene axis">
      <button type="button" value="false" aria-pressed="true" title="Exons get most of the width">Introns compressed</button>
      <button type="button" value="true" aria-pressed="false" title="Every base the same width">True scale</button>
    </div>
    <button id="lollipop-reset" class="reset-zoom" type="button" hidden>Reset zoom</button>
    <div id="lollipop-legend" class="legend class-switches" role="group"
         aria-label="Variant classes in this gene: click one to hide or show it"></div>
  </div>

  <div class="with-help">
    <button type="button" class="help-button" popovertarget="help-lollipop" aria-label="How to read the lollipop plot">?</button>
    <p id="lollipop-headline" class="headline"></p>
    <p id="use-samples" class="use-row" hidden></p>
  </div>
  <div id="lollipop-body" class="lollipop-body" hidden>
    <div class="lollipop-main">
    <div id="lollipop" role="img"
         aria-label="Lollipop plot: the gene's exons and introns across, a stick at each position with variants, its length and head size the number of samples; protein-changing above the gene, others below"></div>
    <div id="lollipop-overview" title="The whole gene. Slide the box or pull its edges; click outside it to reset"></div>
    </div>
    <aside id="site-panel" class="site-panel" aria-live="polite" aria-label="The selected position"></aside>
  </div>
  <p id="lollipop-note" class="note"></p>

  <!-- the "?" opens this (shared/help.css) -->
  <div id="help-lollipop" class="help" popover>
    <button type="button" class="close" popovertarget="help-lollipop" popovertargetaction="hide">Close (Esc)</button>
    <h2>The lollipop plot</h2>
    <p>Where one gene's mutations fall. Each <b>lollipop</b> is a position: the taller its stick and the
      bigger its head, the more samples have a mutation there. A tall one is a <b>hotspot</b>, which often
      marks a change that helps the tumour.</p>
    <ul>
      <li><b>Above the gene</b>: mutations that change the protein, coloured by type.</li>
      <li><b>Below, in grey</b>: the rest (introns, UTRs, synonymous), up to 2 kb beyond the gene, so
        promoter mutations show too.</li>
      <li><b>The gene</b>: tall blocks are coding exons, short blocks UTRs, the line between them introns.
        Exon 1 is at the 5′ end, which is on the right for a gene on the − strand.</li>
    </ul>

    <h3>Introns compressed, or true scale?</h3>
    <p>Most of a gene is intron, so to scale its exons are slivers. <b>Compressed</b> gives exons most of
      the width; <b>true scale</b> makes every base equally wide, so distances can be compared.</p>

    <h3>Using it</h3>
    <ul>
      <li><b>Hover</b> a lollipop for its mutations; <b>click</b> it for VEP's details and the samples that
        have it.</li>
      <li><b>Zoom in:</b> drag across the plot. Slide the box on the strip below to move along the gene.</li>
      <li><b>Zoom out:</b> double-click the plot, or click Reset zoom.</li>
      <li><b>Use these samples:</b> the buttons above the plot, or in a clicked lollipop's details, make
        those samples the cohort on every page. Undo it in the banner at the top. "Without" counts only
        samples with mutation data.</li>
      <li><b>Mutation types:</b> click one in the legend to hide it (struck through = hidden). Hidden types leave the
        plot, its counts, and the samples the buttons pick, so you can select, say, only truncating
        mutations. Synonymous and other non-coding variants are never counted as "mutated".</li>
      <li><b>Several genes:</b> on the Cohort page, the "Mutated genes" card picks samples with a mutation
        in any of (OR), all of (AND) or none of (NOT) a list of genes.</li>
      <li><b>Another gene:</b> type it in the Gene box, or click it in the plot above.</li>
    </ul>
  </div>
`;


//  The gene files the CN page's track uses, made from the GTF by
//  cn-portal/tools/make_annotation.py (one JSON per chromosome).
const GENE_FILES = new URL(`${annotationPath()}genes/`, APP_ROOT);

// The gene whose lollipop is open ("TP53"), or null for none
export const geneFromHash = () => hashParam("gene") || null;
// The x-axis: true = every base the same width; false (the default,
// so absent from the address) = introns squeezed
const trueScaleFromHash = () => hashParam("scale") === "true";
// The part of the gene on screen: #region=7668000-7669000 (absent = all of it)
const viewFromHash = (axis) => viewFromText(hashParam("region"), axis);

// The classes shown: the protein-changing ones (consequence.js) plus
// "other", everything below the gene. #classes=missense,nonsense
// (absent = all of them; "none" = none, so it can't look like absent)
const KINDS = [...ALL_CLASSES, "other"];
function classesFromHash() {
  const text = hashParam("classes");
  if (text === null || text === "") return KINDS;
  return text === "none" ? [] : text.split(",").filter((id) => KINDS.includes(id));
}
const classesToHash = (ids) => (ids.length === KINDS.length ? null
  : ids.length === 0 ? "none" : KINDS.filter((id) => ids.includes(id)).join(","));

// Is a variant shown? (its class, or "other" for one below the gene)
const kindOf = (variant) => variant.classId ?? "other";


// ─────────────────────────────────────────────────────────────────
//  2. The section
// ─────────────────────────────────────────────────────────────────
//
//  hint   the sentence shown before a gene is chosen
//
//  A gene's chromosome comes from the mutations (any variant annotated
//  to that SYMBOL); its structure from that chromosome's gene file. Each
//  file is fetched once and kept.
// ─────────────────────────────────────────────────────────────────
export function createLollipopSection(section, { hint }) {
  section.innerHTML = TEMPLATE;
  const el = {
    form: section.querySelector("#gene-form"),
    gene: section.querySelector("#gene"),
    geneList: section.querySelector("#gene-list"),
    scale: section.querySelector("#scale"),
    legend: section.querySelector("#lollipop-legend"),
    headline: section.querySelector("#lollipop-headline"),
    use: section.querySelector("#use-samples"),
    body: section.querySelector("#lollipop-body"),
    plot: section.querySelector("#lollipop"),
    overview: section.querySelector("#lollipop-overview"),
    reset: section.querySelector("#lollipop-reset"),
    panel: section.querySelector("#site-panel"),
    note: section.querySelector("#lollipop-note"),
  };
  const zoomTo = (region) => setHashParams({ region: viewToText(region) });
  const plot = createLollipop(el.plot, { onSelect: (site) => selectSite(site.key), onZoom: zoomTo });

  //  Dragging the overview's box: the plot follows on every movement; the
  //  address catches up when you let go (so Back undoes the whole drag)
  const overview = createOverview(el.overview, {
    margin: LAYOUT,
    onWindow(region, done) {
      if (!drawn) return;
      drawn.region = region;
      drawPlot();
      if (done) zoomTo(region);
    },
  });

  const geneTables = new Map();        // chrom → Promise of the parsed file
  let loaded = null;                   // the data (mutation-source.js)
  let drawn = null;                    // what's drawn: { gene, lp, model, axis, view, region }
  let selectedKey = null;              // the clicked site (kept across cohort changes)
  let scrollWhenDrawn = false;         // set by a click on a gene

  // The gene's exons and coding region, from the annotation files the CN
  // page's tools make; { model } or { error } that the page can show
  async function loadGeneModel(gene) {
    const chrom = loaded.chromOf(gene);
    if (!chrom) return { error: `${gene} has no variants in ${loaded.name}.` };

    if (!geneTables.has(chrom)) {
      geneTables.set(chrom, fetch(new URL(`${chrom}.json`, GENE_FILES))
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null));
    }
    const table = await geneTables.get(chrom);
    if (!table) {
      return { error: `No gene annotation for ${chrom}. Make it from the GTF with `
        + `cn-portal/tools/make_annotation.py (README.md, §3b).` };
    }
    const model = geneFromTable(table, gene, chrom);
    return model ? { model } : { error: `${gene} isn't in the gene annotation for ${chrom}.` };
  }

  // The gene's model, plus every variant in and around it
  async function loadGene(gene) {
    const { model, error } = await loadGeneModel(gene);
    if (error) return { error };
    try {
      return { model, variants: await loaded.variantsIn(model.chrom, model.start, model.end) };
    } catch (problem) {
      console.error(problem);
      return { error: `Couldn't load the variants in ${gene}: ${problem.message}` };
    }
  }

  // Draw (or hide) the lollipop plot for the gene in the address
  //   isCurrent()   false once a newer render has started: stop, don't draw
  async function render({ vcfFile, samples, view, animate, isCurrent }) {
    loaded = vcfFile;
    const gene = geneFromHash();
    el.gene.value = gene ?? "";
    for (const button of el.scale.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String((button.value === "true") === trueScaleFromHash()));
    }

    // ── a. no gene yet: the hint ──────────────────────────────────
    if (!gene) {
      drawn = null;
      el.body.hidden = true;
      el.reset.hidden = true;
      el.use.hidden = true;
      el.legend.replaceChildren();
      el.note.textContent = "";
      el.headline.textContent = hint;
      return;
    }

    // ── b. the gene's structure ───────────────────────────────────
    //       …and the variants in it (from a prepared folder, that's a
    //       fetch, which can fail: say so rather than draw nothing)
    const { model, error, variants } = await loadGene(gene);
    if (!isCurrent()) return;
    if (error) {
      drawn = null;
      el.body.hidden = true;
      el.reset.hidden = true;
      el.use.hidden = true;
      el.legend.replaceChildren();
      el.note.textContent = "";
      el.headline.innerHTML = `<span class="error">${error}</span>`;
      return;
    }

    // ── c. a NEW gene starts with nothing selected, and doesn't morph
    //       out of the old one (different keys); same gene: animate
    if (drawn?.gene !== gene) selectedKey = null;
    //     Only the classes switched on in the legend; the legend itself
    //     offers every class the gene has, so one switched off can come back
    const shown = new Set(classesFromHash());
    const lp = buildLollipop(variants.filter((v) => shown.has(kindOf(v))), model, samples);
    const axis = buildAxis(model, { mode: trueScaleFromHash() ? "true" : "compressed" });
    drawn = { gene, lp, model, axis, view, region: viewFromHash(axis) };   // view: the cohort's; region: the zoom

    el.body.hidden = false;
    renderText(lp, model);
    renderUse(gene, view);
    renderLegend(variants, model, samples);
    if (!lp.sites.some((s) => s.key === selectedKey)) selectedKey = null;   // gone from this cohort
    drawPlot({ animate });
    renderPanel();

    if (scrollWhenDrawn) {
      scrollWhenDrawn = false;
      section.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    }
  }

  // ── The plot, and the whole gene under it ────────────────────────
  function drawPlot({ animate = false } = {}) {
    const { lp, model, axis, region } = drawn;
    plot.draw(lp, model, axis, { animate, selectedKey, view: region });
    overview.draw(lp, model, axis, region);
    el.reset.hidden = !region;
  }

  // ── A click on a lollipop: remember it, ring it, fill the panel ──
  function selectSite(key) {
    if (!drawn) return;
    selectedKey = key;
    drawPlot();
    renderPanel();
  }

  // Fill the side panel with the clicked lollipop's site (or a hint)
  function renderPanel() {
    const site = drawn?.lp.sites.find((s) => s.key === selectedKey) ?? null;
    renderSitePanel(el.panel, site, {
      gene: drawn?.gene,
      nSamples: drawn?.lp.nSamples ?? 0,
      describe: pinnedDescriber(drawn?.view),        // "Subtype A · primary" (shared/pins.js)
      useButton: site && canSelect(drawn.view) ? siteButton(site) : null,
      onClose: () => selectSite(null),
    });
  }

  // ── "Use these samples": make them the cohort, on every page ────
  //    Needs the study's own data (the other pages can't see a VCF you
  //    opened) and its sample sheet.
  const canSelect = (view) => Boolean(loaded.isStudy && view);

  //  The protein-changing classes switched on in the legend: the ones a
  //  gene rule counts ("other" never does: synonymous isn't "mutated")
  const ruleClasses = () => classesFromHash().filter((id) => id !== "other");

  // the whole gene: with a protein-changing mutation, or without
  function renderUse(gene, view) {
    el.use.hidden = !canSelect(view);
    if (el.use.hidden) return;
    const classes = ruleClasses();
    if (!classes.length) {
      el.use.replaceChildren("Switch on a protein-changing type in the legend to select samples.");
      return;
    }
    const kind = classes.length === ALL_CLASSES.length ? "" : " (of the types shown)";
    const button = (has, words) => useSamplesButton({
      view, args: geneArgs(gene, has, classes), samples: samplesForGene(loaded.vcf, gene, has, classes),
      words: (n) => `${formatCount(n)} ${words}`,
    });
    el.use.replaceChildren("Use these samples on every page:",
      button(true, `with ${gene} mutated${kind}`), button(false, "without"));
  }


  // one lollipop
  function siteButton(site) {
    const carriers = site.alleles.flatMap((a) => a.carriers.map((c) => c.sample));
    return useSamplesButton({
      view: drawn.view, args: siteArgs(drawn.gene, site), samples: new Set(carriers),
      words: (n) => `Use ${n === 1 ? "this sample" : `these ${formatCount(n)} samples`}`,
    });
  }

  // ── The lollipop's sentence ─────────────────────────────────────
  function renderText(lp, model) {
    const n = lp.nSamples;
    // k of the n samples, as a whole-number percent (the "%" is added where it's written)
    const percentOf = (k) => (n ? Math.round((100 * k) / n) : 0);
    const name = `<em>${model.name}</em>`;
    const nUp = lp.sites.filter((s) => s.side === "up").length;

    if (n === 0) {
      el.headline.textContent = "No samples in this VCF are in the chosen cohort.";
    } else if (lp.top) {
      el.headline.innerHTML = `${name}: ${lp.nProtein} protein-changing mutation${lp.nProtein === 1 ? "" : "s"} `
        + `at ${nUp} position${nUp === 1 ? "" : "s"}, in <strong>${lp.nCarriers} of ${n}</strong> samples (${percentOf(lp.nCarriers)}%). `
        + `The most recurrent is <strong>${lp.top.label || `${lp.top.chrom}:${formatCount(lp.top.pos)}`}</strong> `
        + `(${lp.top.nSamples} sample${lp.top.nSamples === 1 ? "" : "s"}).`;
    } else if (lp.topOther) {
      el.headline.innerHTML = `${name} has no protein-changing mutations here, but `
        + `<strong>${lp.nOther}</strong> variant${lp.nOther === 1 ? "" : "s"} below the gene; the most recurrent, at `
        + `<strong>${lp.topOther.chrom}:${formatCount(lp.topOther.pos)}</strong>, is in ${lp.topOther.nSamples} of ${n} samples `
        + `(${percentOf(lp.topOther.nSamples)}%).`;
    } else {
      el.headline.innerHTML = `None of the ${n} samples has a variant in ${name}.`;
    }

    el.note.textContent = `Above the gene: protein-changing variants, coloured by class. `
      + (classesFromHash().includes("other")
        ? `Below: the other ${lp.nOther} variant${lp.nOther === 1 ? "" : "s"} in the gene and 2 kb either side `
          + "(intron, UTR, synonymous, promoter). "
        : "Below: hidden (switch on \"Not protein-changing\" in the legend). ")
      + `Stick length and head area: samples at that position. `
      + (trueScaleFromHash() ? "True scale: every base the same width."
        : "Introns are drawn shorter than they are, so the exons get the room.")
      + " Drag across the plot to zoom in; double-click to zoom out.";
  }

  // ── The lollipop's legend: a switch per class this gene has ─────
  //    Built from ALL the gene's variants (in this cohort), so a class
  //    switched off stays in the legend and can be switched back on.
  //    On = the coloured dot; off = a hollow dot, struck through (not colour alone).
  function renderLegend(variants, model, samples) {
    const all = buildLollipop(variants, model, samples);
    const present = new Set(all.sites.map((s) => s.classId).filter(Boolean));
    const shown = new Set(classesFromHash());
    const item = (id, className, label) => {
      const button = make("button", "class-switch");
      button.type = "button";
      button.value = id;
      button.setAttribute("aria-pressed", String(shown.has(id)));
      button.title = shown.has(id) ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`;
      button.innerHTML = `<span class="swatch round ${className}"></span>${label}`;
      return button;
    };
    el.legend.replaceChildren(
      ...CLASSES.filter((c) => present.has(c.id)).map((c) => item(c.id, `mut-${c.id}`, c.label)),
      item("other", "nc", "Not protein-changing (below)"),
    );
  }

  //  A click on a switch flips that class; the address keeps the choice,
  //  so it holds for the next gene and comes back with the page.
  el.legend.addEventListener("click", (event) => {
    const button = event.target.closest("button.class-switch");
    if (!button) return;
    const on = classesFromHash();
    const next = on.includes(button.value) ? on.filter((id) => id !== button.value) : [...on, button.value];
    setHashParams({ classes: classesToHash(next) });
  });

  // ── the controls: they only rewrite the address ──────────────
  //    (another gene starts zoomed out: region is the old gene's)
  const chooseGene = () => {
    const gene = el.gene.value.trim() || null;
    if (gene !== geneFromHash()) setHashParams({ gene, region: null });
  };
  el.reset.addEventListener("click", () => zoomTo(null));
  el.form.addEventListener("submit", (event) => { event.preventDefault(); chooseGene(); });
  el.gene.addEventListener("change", chooseGene);
  el.scale.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button) setHashParams({ scale: button.value === "true" ? "true" : null });
  });

  return {
    render,
    setGenes(genes) { el.geneList.replaceChildren(...genes.map((g) => new Option(g))); },
    open(gene) {
      // already open: the address won't change, so scroll there now
      if (gene === geneFromHash()) {
        section.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
        return;
      }
      scrollWhenDrawn = true;
      setHashParams({ gene, region: null });
    },
  };
}

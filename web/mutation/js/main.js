// ═════════════════════════════════════════════════════════════════
//  main.js · The Oncoprint page
// ═════════════════════════════════════════════════════════════════
//
//  The files, by job:
//    consequence.js       VEP terms → the six classes (and their colours)
//    vcf.js               VEP-annotated VCF → a long table of variants
//    oncoprint-data.js    that table → gene order, sample order, bar counts
//    oncoprint-plot.js    drawing it (D3)
//    main.js              this file: the oncoprint's controls and words
//
//  Shared with the Mutation network page (../../mutation-network/):
//    mutation-page.js     loading the VCF, the cohort, when to redraw
//    shared/page-hash.js  settings in the address bar
//    lollipop-section.js  the lollipop plot, its controls and side panel
//      gene-model.js        one gene from the GTF-derived files; the x-axis
//      lollipop-data.js     one gene's variants → sites (one per position)
//      lollipop-plot.js     drawing them on the gene (D3)
//      site-panel.js        the side panel for a clicked site
//
//  WHAT'S IN THE ADDRESS BAR
//    #genes=20            how many genes to show
//    #gene=TP53           the gene in the lollipop plot (click one in the oncoprint)
//    #scale=true          the lollipop's true-scale axis (default: introns compressed)
//    #cohort=…            the cohort from the home page (same as every page)
//    ?vcf=data/…/x.vcf    a different VCF, relative to web/  (optional)
// ═════════════════════════════════════════════════════════════════

import { CLASSES } from "./consequence.js";
import { geneFromHash } from "./lollipop-section.js";
import { startMutationPage } from "./mutation-page.js";
import { buildOncoprint } from "./oncoprint-data.js";
import { createOncoprint } from "./oncoprint-plot.js";
import { hashParam, setHashParams } from "../../shared/page-hash.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings and the page's elements
// ─────────────────────────────────────────────────────────────────
const GENE_CHOICES = [10, 20, 30, 50];
const DEFAULT_GENES = 20;

const el = {
  genes: document.querySelector("#genes"),
  legend: document.querySelector("#legend"),
  headline: document.querySelector("#headline"),
  chart: document.querySelector("#chart"),
  note: document.querySelector("#note"),
};

// How many genes to show (one of GENE_CHOICES)
function genesFromHash() {
  const n = Number(hashParam("genes"));
  return GENE_CHOICES.includes(n) ? n : DEFAULT_GENES;
}


// ─────────────────────────────────────────────────────────────────
//  2. Words and legend
// ─────────────────────────────────────────────────────────────────
// ── The headline: the one sentence a reader should take away ────
function renderText(op, loaded) {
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
//  3. Start
// ─────────────────────────────────────────────────────────────────
renderLegend();
el.genes.replaceChildren(...GENE_CHOICES.map((n) => new Option(`${n} genes`, String(n))));
el.genes.addEventListener("change", () => {
  const n = Number(el.genes.value);
  setHashParams({ genes: n === DEFAULT_GENES ? null : n });
});

const plot = createOncoprint(el.chart, { onGeneClick: (gene) => page.openGene(gene) });

const page = startMutationPage({
  navId: "mut",
  hint: "Click a gene in the oncoprint (its name, row or bar), or type one above, "
    + "to see where its variants fall.",
  draw({ samples, loaded, animate }) {
    const nGenes = genesFromHash();
    el.genes.value = String(nGenes);
    const op = buildOncoprint(samples, loaded.vcf.mutations, nGenes);
    renderText(op, loaded);
    //  An empty cohort still draws (every column leaves), so the plot
    //  can grow back from nothing when the cohort widens again.
    plot.draw(op, { animate, selectedGene: geneFromHash() });
  },
});

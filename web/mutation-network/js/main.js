// ═════════════════════════════════════════════════════════════════
//  main.js · The Mutation network page
// ═════════════════════════════════════════════════════════════════
//
//  The files, by job:
//    network-data.js      mutations → genes (bubbles) and pairs (lines)
//    fisher.js            the test: more or less overlap than chance?
//    network-plot.js      the force diagram (D3)
//    words.js             p-values and odds ratios as text
//    main.js              this file: the controls, the words, the table
//
//  Everything else is the Oncoprint page's (../../mutation/js/): the VCF,
//  the cohort and the lollipop plot. Start with mutation-page.js there.
//
//  WHAT'S IN THE ADDRESS BAR
//    #genes=30     how many genes
//    #shared=6     samples two genes must share to get a line
//                  (left out = the page chooses)
//    #lines=chance what a line means (left out = shared samples)
//    #cutoff=fdr05 how strict the chance mode is
//    #hyper=no     leave out hypermutated samples
//    #gene=TP53    the gene in the lollipop plot (click a bubble)
//    #cohort=…     the cohort from the home page (same as every page)
// ═════════════════════════════════════════════════════════════════

import { geneFromHash } from "../../mutation/js/lollipop-section.js";
import { startMutationPage } from "../../mutation/js/mutation-page.js";
import { hashParam, setHashParams } from "../../shared/page-hash.js";
import { make, plural } from "../../shared/dom.js";
import { buildNetwork, CUTOFFS, DEFAULT_CUTOFF, hypermutated } from "./network-data.js";
import { createNetwork } from "./network-plot.js";
import { oddsText, pText } from "./words.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings and the page's elements
// ─────────────────────────────────────────────────────────────────
const GENE_CHOICES = [10, 20, 30, 50];
const DEFAULT_GENES = 30;
const TABLE_ROWS = 50;                  // the chance mode's table: the strongest pairs

const el = {
  genes: document.querySelector("#genes"),
  mode: document.querySelector("#mode"),
  sharedControl: document.querySelector("#shared-control"),
  shared: document.querySelector("#shared"),
  sharedValue: document.querySelector("#shared-value"),
  cutoffControl: document.querySelector("#cutoff-control"),
  cutoff: document.querySelector("#cutoff"),
  noHyper: document.querySelector("#no-hyper"),
  noHyperText: document.querySelector("#no-hyper-text"),
  legend: document.querySelector("#legend"),
  headline: document.querySelector("#headline"),
  chart: document.querySelector("#chart"),
  note: document.querySelector("#note"),
  table: document.querySelector("#pairs"),
  tableTitle: document.querySelector("#pairs-title"),
};

function genesFromHash() {
  const n = Number(hashParam("genes"));
  return GENE_CHOICES.includes(n) ? n : DEFAULT_GENES;
}

// The slider's number, or null for "let the page choose"
function sharedFromHash() {
  const n = Number(hashParam("shared"));
  return Number.isInteger(n) && n >= 1 ? n : null;
}


// What a line means: "shared" or "chance"
const modeFromHash = () => (hashParam("lines") === "chance" ? "chance" : "shared");
// How strict the chance mode is (an id in CUTOFFS)
const cutoffFromHash = () => CUTOFFS.find((c) => c.id === hashParam("cutoff"))?.id ?? DEFAULT_CUTOFF;
const leaveOutHyper = () => hashParam("hyper") === "no";


// ─────────────────────────────────────────────────────────────────
//  2. Words
// ─────────────────────────────────────────────────────────────────
const samplesWord = (n) => plural(n, "sample");

function renderSharedText(net) {
  const pair = net.pairs[0];
  const top = net.nodes[0];
  if (net.nSamples === 0) {
    el.headline.textContent = "No samples in this VCF are in the chosen cohort.";
  } else if (!top) {
    el.headline.textContent = `None of the ${net.nSamples} samples has a coding mutation.`;
  } else if (!pair) {
    el.headline.textContent = "No two of these genes are mutated in the same sample.";
  } else {
    el.headline.innerHTML = `<em>${pair.a}</em> and <em>${pair.b}</em> are mutated together most often: in `
      + `<strong>${pair.shared} of ${net.nSamples}</strong> samples, where chance alone would give `
      + `about ${Math.round(pair.expected)}.`;
  }

  const alone = net.nodes.filter((d) => d.degree === 0).length;
  el.note.textContent =
    `${net.nodes.length} most recurrent genes; ${net.links.length} of the ${net.pairs.length} pairs that share `
    + `a sample have a line (${samplesWord(net.minShared)} or more`
    + `${sharedFromHash() === null ? ", chosen to keep the picture readable" : ""}). `
    + (alone ? `${alone} gene${alone === 1 ? " has" : "s have"} no line. ` : "")
    + POSITION_NOTE;
}

// ── the same, for the chance mode ───────────────────────────────
function renderChanceText(net) {
  const best = net.tests[0];
  const cutoff = CUTOFFS.find((c) => c.id === cutoffFromHash());
  const count = (direction) => net.links.filter((l) => l.direction === direction).length;
  const describe = (t) => `<em>${t.a}</em> and <em>${t.b}</em> share <strong>${t.shared}</strong> `
    + `sample${t.shared === 1 ? "" : "s"}, where chance alone would give about ${t.expected.toFixed(1)}`;

  if (net.nSamples === 0) {
    el.headline.textContent = "No samples in this VCF are in the chosen cohort.";
  } else if (!best) {
    el.headline.textContent = "No pair to test: fewer than two of these genes are mutated in 5% of samples.";
  } else if (net.links.length === 0) {
    el.headline.innerHTML = `No pair stands out from chance at ${cutoff.label.replace("<", "&lt;")}. `
      + `The strongest: ${describe(best)} (FDR ${pText(best.fdr)}).`;
  } else {
    el.headline.innerHTML = `<strong>${count("more")}</strong> pair${count("more") === 1 ? "" : "s"} of genes overlap `
      + `more than chance, <strong>${count("less")}</strong> less. The strongest: ${describe(best)}.`
      // uncorrected: 5% of the tests can pass by luck, so say how many
      + (cutoff.id === "p05" ? ` But with ${net.tests.length} tests, luck alone could draw up to about `
        + `${Math.round(0.05 * net.tests.length)} lines.` : "");
  }

  el.note.textContent =
    `Exploratory. Fisher's exact test on the ${net.tests.length} pairs of genes each mutated in at least 5% of `
    + `the ${samplesWord(net.nSamples)}; FDR by Benjamini–Hochberg. `
    + "It assumes every sample is equally easy to mutate, so hypermutated samples and mixed disease types can "
    + "make unrelated genes look linked. Changing the number of genes changes how many tests are corrected for. "
    + POSITION_NOTE;
}

const POSITION_NOTE =
  "Where a bubble sits isn't a measurement: bubbles push each other apart, bigger ones harder, "
  + "and lines pull them together. Protein-changing mutations only.";


// ─────────────────────────────────────────────────────────────────
//  3. The legend: two real bubbles, and what the lines mean
// ─────────────────────────────────────────────────────────────────
//  The bubbles are drawn with the plot's own scale, so you can hold
//  one up against the picture.
function renderLegend(radius, mode) {
  const sizes = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter((n) => radius(n) >= 3 && radius(n) <= 26).slice(-2);
  const bubbles = sizes.map((n) => {
    const r = radius(n);
    const item = make("span", "size-key");
    item.innerHTML = `<svg width="${2 * r}" height="${2 * r}" aria-hidden="true">`
      + `<circle class="bubble" cx="${r}" cy="${r}" r="${r}"/></svg>${samplesWord(n)}`;
    return item;
  });
  const line = (className, words) => {
    const item = make("span", `size-key ${className}`);
    item.innerHTML = `<svg width="29" height="8" aria-hidden="true"><line class="shown" x1="0" x2="29" y1="4" y2="4" stroke-width="4"/></svg>`;
    item.append(words);
    return item;
  };
  el.legend.replaceChildren(...bubbles, ...(mode === "chance"
    ? [line("more", "more overlap than chance"), line("less", "less (thicker: stronger evidence)")]
    : [line("", "mutated in the same samples (thicker: more)")]));
}


// ─────────────────────────────────────────────────────────────────
//  4. The same thing as a table
//     shared: every pair with a line
//     chance: the strongest pairs, whether or not they passed
// ─────────────────────────────────────────────────────────────────
function renderTable(net, mode) {
  const row = (cell, values) => {
    const tr = make("tr");
    tr.append(...values.map((v) => make(cell, "", String(v))));
    return tr;
  };
  const head = make("thead");
  const body = make("tbody");
  const columns = ["Gene", "Gene", "Samples with both", "Expected by chance"];
  const start = (l) => [l.a, l.b, l.shared, l.expected.toFixed(1)];

  if (mode === "chance") {
    const strongest = net.tests.slice(0, TABLE_ROWS);
    head.append(row("th", [...columns, "Odds ratio", "p", "FDR"]));
    body.append(...strongest.map((l) => row("td", [...start(l), oddsText(l.odds), pText(l.p), pText(l.fdr)])));
    el.tableTitle.textContent = `Show the ${strongest.length} strongest pairs as a table`;
  } else {
    head.append(row("th", columns));
    body.append(...net.links.map((l) => row("td", start(l))));
    el.tableTitle.textContent = "Show the lines as a table";
  }
  el.table.replaceChildren(head, body);
}


// ─────────────────────────────────────────────────────────────────
//  5. Start
// ─────────────────────────────────────────────────────────────────
el.genes.replaceChildren(...GENE_CHOICES.map((n) => new Option(`${n} genes`, String(n))));
el.genes.addEventListener("change", () => {
  const n = Number(el.genes.value);
  // a different set of genes: let the page choose the lines again
  setHashParams({ genes: n === DEFAULT_GENES ? null : n, shared: null });
});

// While dragging, only the number changes; letting go changes the
// address (one Back step per drag, not one per pixel)
el.shared.addEventListener("input", () => { el.sharedValue.textContent = samplesWord(Number(el.shared.value)); });
el.shared.addEventListener("change", () => setHashParams({ shared: el.shared.value }));

el.mode.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) setHashParams({ lines: button.value === "chance" ? "chance" : null });
});
el.cutoff.replaceChildren(...CUTOFFS.map((c) => new Option(c.label, c.id)));
el.cutoff.addEventListener("change", () => {
  setHashParams({ cutoff: el.cutoff.value === DEFAULT_CUTOFF ? null : el.cutoff.value });
});
el.noHyper.addEventListener("change", () => setHashParams({ hyper: el.noHyper.checked ? "no" : null }));

const plot = createNetwork(el.chart, { onGeneClick: (gene) => page.openGene(gene) });

const page = startMutationPage({
  navId: "mut-network",
  hint: "Click a bubble, or type a gene above, to see where its variants fall.",
  draw({ samples, loaded, animate }) {
    const nGenes = genesFromHash();
    const mode = modeFromHash();

    // ── a. the samples: the cohort, perhaps less the hypermutated ─
    const hyper = hypermutated(loaded.vcf.samples, loaded.vcf.mutations);
    const nHyper = samples.filter((s) => hyper.has(s)).length;
    const shown = leaveOutHyper() ? samples.filter((s) => !hyper.has(s)) : samples;

    // ── b. the numbers ─────────────────────────────────────────────
    const net = buildNetwork(shown, loaded.vcf.mutations, {
      nGenes, mode, minShared: sharedFromHash(), cutoff: cutoffFromHash(),
    });

    // ── c. the controls, to match the address ──────────────────────
    for (const button of el.mode.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.value === mode));
    }
    el.sharedControl.hidden = mode === "chance";
    el.cutoffControl.hidden = mode !== "chance";
    el.cutoff.value = cutoffFromHash();
    el.noHyper.checked = leaveOutHyper();
    el.noHyper.disabled = nHyper === 0 && !leaveOutHyper();   // nothing to leave out
    el.noHyperText.textContent = `Leave out hypermutated samples (${nHyper})`;

    el.genes.value = String(nGenes);
    el.shared.max = String(net.maxShared);
    el.shared.value = String(net.minShared);
    el.sharedValue.textContent = samplesWord(net.minShared);

    // ── d. the words, the table, the picture ───────────────────────
    if (mode === "chance") renderChanceText(net); else renderSharedText(net);
    renderTable(net, mode);
    const { radius } = plot.draw(net, { animate, selectedGene: geneFromHash(), mode });
    renderLegend(radius, mode);
    return shown;                                     // so the lollipop plot counts the same samples
  },
});

// ═════════════════════════════════════════════════════════════════
//  main.js · The Mutation landscape page: wiring
// ═════════════════════════════════════════════════════════════════
//
//  READ THIS FILE FIRST.
//
//    landscape-data.js    mutations → a height per window (pure, tested)
//    landscape-plot.js    the plot (D3)
//    ../mutation/js/      loading and the cohort: shared
//                         with the other mutation pages
//    ../cn-portal/js/     the chromosome track: shared with Copy number
//
//  THE ADDRESS HOLDS EVERY SETTING (a default is left out)
//    #window=100000                  the slider, in bp (left out = 1 Mb)
//    #types=missense,nonsense        the mutation types (left out = all)
//    #hyper=no                       leave out hypermutated samples
//    #chrom=chr7&from=…&to=…         the part on screen (left out = the genome)
//
//  TWO WAYS TO REDRAW
//    the address changes  →  draw()        everything (and Back undoes it)
//    you're dragging      →  redraw()      the slider, or a pan: only the
//                                          plot, on every movement; the
//                                          address catches up when you let go
// ═════════════════════════════════════════════════════════════════

import {
  ALL_TYPES, CODING_TYPES, DEFAULT_WINDOW, NONCODING_TYPES, TYPES, WINDOW_SIZES,
  burdenPerSample, chooseMutations, countTypes, countWindows, highestIn, sizeText, topWindows, windowDetail,
} from "./landscape-data.js";
import { createLandscape } from "./landscape-plot.js";
import { createChromTrack } from "../../cn-portal/js/chrom-track.js";
import { loadAnnotation } from "../../cn-portal/js/data.js";
import { mb } from "../../cn-portal/js/format.js";
import { startMutationPage } from "../../mutation/js/mutation-page.js";
import { regionArgs, samplesInRegion } from "../../mutation/js/selection.js";
import { useSamplesButton } from "../../mutation/js/use-samples.js";
import { hashParam, replaceHashParams, setHashParams } from "../../shared/page-hash.js";
import { farOutliers } from "../../mutation-network/js/network-data.js";
import { formatCount, make, plural } from "../../shared/dom.js";
import { annotationPath, APP_ROOT } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. The page's parts, and the settings in the address
// ─────────────────────────────────────────────────────────────────
const el = Object.fromEntries([
  "window", "window-value", "types", "no-hyper", "no-hyper-text", "back", "reset-zoom", "use-samples",
  "headline", "chart", "track", "readout", "note", "peaks",
].map((id) => [id, document.getElementById(id)]));

const TABLE_ROWS = 20;

// Genes and cytobands for the track: the Copy number page's files
const ANNOTATION = { annotation: annotationPath(), baseUrl: APP_ROOT };

const windowFromHash = () => {
  const size = Number(hashParam("window"));
  return WINDOW_SIZES.includes(size) ? size : DEFAULT_WINDOW;
};

// "missense,nonsense" → those two. "" = none; left out = all.
const typesFromHash = () => {
  const text = hashParam("types");
  return text === null ? ALL_TYPES : ALL_TYPES.filter((id) => text.split(",").includes(id));
};
const typesToHash = (ids) => (ids.length === ALL_TYPES.length ? null : ids.join(","));

const leaveOutHyper = () => hashParam("hyper") === "no";

// null = the whole genome, or { chrom, domain: [from, to] }
function viewFromHash(chromosomes) {
  const info = chromosomes.find((c) => c.chrom === hashParam("chrom"));
  if (!info) return null;
  const from = Math.max(0, Number(hashParam("from")) || 0);
  const to = Math.min(info.length, Number(hashParam("to")) || info.length);
  return { chrom: info.chrom, domain: to > from ? [from, to] : [0, info.length] };
}

// A chromosome's length in bases, and "is all of it in view?"
const lengthOf = (chrom) => now.landscape.chromosomes.find((c) => c.chrom === chrom).length;
const isWhole = ({ chrom, domain }) => domain[0] <= 0 && domain[1] >= lengthOf(chrom);

// …and back. A whole chromosome leaves out from and to.
const viewToHash = (view) => ({
  chrom: view?.chrom ?? null,
  from: view && !isWhole(view) ? Math.round(view.domain[0]) : null,
  to: view && !isWhole(view) ? Math.round(view.domain[1]) : null,
});

// Moving: write the view into the address; the hashchange (heard in
// mutation-page.js) redraws.
//   goTo(null)          the whole genome
//   openChrom("chr7")   all of chr7
const goTo = (view) => setHashParams(viewToHash(view));
const openChrom = (chrom) => goTo(chrom && { chrom, domain: [0, lengthOf(chrom)] });


// ─────────────────────────────────────────────────────────────────
//  2. What's on screen
// ─────────────────────────────────────────────────────────────────
//
//  landscape   every mutation        mutations   the protein-changing ones, in full
//  samples     those that count      chosen      which mutations count
//  result      the counts            view        the part on screen
// ─────────────────────────────────────────────────────────────────
let now = null;

// The counts for a window size. Kept until the samples or types change,
// so going back to a size you've just seen costs nothing.
function countsFor(size) {
  if (!now.counts.has(size)) now.counts.set(size, countWindows(now.landscape, now.chosen, size));
  return now.counts.get(size);
}

function redraw({ animate = false } = {}) {
  drawTrack();                                        // before the plot, whose frames it follows
  plot.update({ result: now.result, chromosomes: now.landscape.chromosomes, view: now.view }, { animate });
}


// ─────────────────────────────────────────────────────────────────
//  3. The plot and the chromosome track
// ─────────────────────────────────────────────────────────────────
const plot = createLandscape(el.chart, {
  onChooseChrom: openChrom,
  onFrame: (frame) => track.drawWindow(frame),
  onHover(where) {
    showGuides(where?.bp ?? null);
    if (where) showWindow(where); else showIdle();
  },
});

const track = createChromTrack(el.track, el.readout, {
  onWindow: (domain) => goTo({ chrom: now.view.chrom, domain }),
  onPan(domain, phase) {
    now.view = { chrom: now.view.chrom, domain };
    redraw();
    if (phase === "end") {
      replaceHashParams(viewToHash(now.view));
      renderText();
    }
  },
  onHover: (bp) => showGuides(bp),
  onReadoutIdle: () => showIdle(),
});

function showGuides(bp) {
  plot.showGuide(bp);
  track.showGuide(bp);
}

// ── The track: shown for one chromosome, its genes fetched once ──
const annotations = new Map();                        // chrom → { bands, genes, genesMissing }
let trackKey = null;                                  // what the track has now

function drawTrack() {
  const chrom = now.view?.chrom ?? null;
  const key = chrom && `${chrom}|${el.chart.clientWidth}`;
  if (key === trackKey) return;
  trackKey = key;
  if (!chrom) return track.setData(null);

  const chromInfo = now.landscape.chromosomes.find((c) => c.chrom === chrom);
  track.setData({ chromInfo, ...(annotations.get(chrom) ?? { bands: null, genes: null, genesMissing: false }) });
  if (annotations.has(chrom)) return;
  loadAnnotation(ANNOTATION, chrom).then(({ bands, genes }) => {
    annotations.set(chrom, { bands, genes, genesMissing: !genes });
    if (trackKey === key) track.setData({ chromInfo, ...annotations.get(chrom) });
  }).catch((error) => console.error(error));
}


// ─────────────────────────────────────────────────────────────────
//  4. The readout: the window under the pointer
// ─────────────────────────────────────────────────────────────────
//
//      chr8:112–113 Mb
//      1.90 mutations per Mb per sample · 4.1× average
//      304 mutations, in 121 of 160 samples
//      Between genes    210
//      Intron            94
//      Protein-changing: CSMD3 (9 samples)
// ─────────────────────────────────────────────────────────────────
const decimals = (size) => (size >= 1e6 ? 0 : size >= 1e5 ? 1 : 2);
const spanText = (d) => `${d.chrom}:${mb(d.start, decimals(now.result.size))}–${mb(d.end, decimals(now.result.size))} Mb`;
const rateText = (r) => (r === 0 ? "0" : r >= 10 ? r.toFixed(0) : r >= 0.1 ? r.toFixed(1 + (r < 1)) : r.toPrecision(2));
const times = (d) => (now.result.average ? d.rate / now.result.average : 0);
const timesText = (d) => `${times(d) >= 10 ? Math.round(times(d)) : times(d).toFixed(1)}×`;

let hoveredKey = null;                                // don't rebuild it for every pixel

function showWindow({ chrom, lo, hi }) {
  const i = highestIn(now.result, chrom, lo, hi);
  const key = `${chrom}|${i}`;
  if (key === hoveredKey) return;
  hoveredKey = key;
  const d = windowDetail(now.landscape, now.chosen, now.result, chrom, i);

  // ── the title and the numbers ───────────────────────────────────
  const parts = [make("div", "readout-title", spanText(d))];
  const rateLine = make("p", "readout-rate");
  rateLine.append(make("strong", null, rateText(d.rate)), " per Mb per sample");
  parts.push(rateLine);
  if (d.n) parts.push(make("p", "readout-line", `${timesText(d)} the genome average`));
  parts.push(make("p", "readout-line", `${plural(d.n, "mutation")} in ${d.nSamples} of ${plural(now.result.nSamples, "sample")}`));

  // ── by type, commonest first ────────────────────────────────────
  const table = make("table");
  const body = make("tbody");
  for (const type of TYPES.filter((t) => d.byType[t.id]).sort((a, b) => d.byType[b.id] - d.byType[a.id])) {
    const row = make("tr");
    const name = make("th", null, type.label);
    name.scope = "row";
    row.append(name, make("td", "num", formatCount(d.byType[type.id])));
    body.append(row);
  }
  table.append(body);
  parts.push(table);

  // ── the genes whose protein changes ─────────────────────────────
  const genes = genesIn(d);
  if (genes.length) {
    const line = make("p", "readout-note", "Protein-changing: ");
    genes.slice(0, 4).forEach(([gene, samples], k) => {
      line.append(k ? ", " : "", make("em", null, gene), ` (${samples.size})`);
    });
    parts.push(line);
  }
  // ── several windows in one pixel: say which this is ─────────────
  if (hi - lo > now.result.size) {
    parts.push(make("p", "readout-note", `One pixel covers ${mb(hi - lo, 1)} Mb; this is its highest window.`));
  }
  el.readout.replaceChildren(...parts);
  el.readout.classList.add("active");
}

// [[gene, Set of samples], …] with a protein-changing mutation in a window
function genesIn({ chrom, start, end }) {
  const shown = new Set(now.samples);
  const types = new Set(typesFromHash());
  const genes = new Map();
  for (const m of now.mutations) {
    if (m.chrom.replace(/^(chr)?/i, "chr") !== chrom || m.pos <= start || m.pos > end) continue;
    if (!shown.has(m.sample) || !types.has(m.classId)) continue;
    if (!genes.has(m.gene)) genes.set(m.gene, new Set());
    genes.get(m.gene).add(m.sample);
  }
  return [...genes].sort((a, b) => b[1].size - a[1].size);
}

function showIdle() {
  hoveredKey = null;
  el.readout.classList.remove("active");
  el.readout.replaceChildren(
    make("div", "readout-title muted", "Hover the plot"),
    make("p", "readout-note", now?.view
      ? "Drag across the track to zoom in, or click a gene."
      : "Click a chromosome's number to open it."),
  );
}


// ─────────────────────────────────────────────────────────────────
//  5. Words and the table
// ─────────────────────────────────────────────────────────────────
function renderText() {
  const { result, view, landscape } = now;
  renderUse();
  const size = sizeText(result.size);
  const [top] = topWindows(result, 1, view);

  // ── The headline ────────────────────────────────────────────────
  if (result.nSamples === 0) {
    el.headline.textContent = "No samples with mutation data are in the chosen cohort.";
  } else if (typesFromHash().length === 0) {
    el.headline.textContent = "No mutation type is switched on.";
  } else if (!top) {
    el.headline.textContent = "No mutations of these types here.";
  } else {
    const d = windowDetail(landscape, now.chosen, result, top.chrom, top.i);
    const where = view && !isWhole(view) ? "In this part, the" : view ? `On ${view.chrom}, the` : "The";
    el.headline.innerHTML = `${where} highest mutation burden is at <strong>${spanText(d)}</strong>: `
      + `${rateText(d.rate)} mutations per Mb per sample, <strong>${timesText(d)}</strong> the genome average.`;
  }

  // ── The note ────────────────────────────────────────────────────
  el.note.textContent = `${plural(result.total, "mutation")} in ${plural(result.nSamples, "sample")}, counted in `
    + `${size} windows. A peak isn't proof of a driver: the rate varies along every genome, and a long gene collects `
    + "more mutations. With exome data, peaks also show where the genes are, since nothing else was sequenced. "
    + "The average counts every base, sequenced or not.";

  // ── The table: the highest windows, each a click away ───────────
  const row = (cells, tag) => {
    const tr = make("tr");
    tr.append(...cells.map((text) => make(tag, null, String(text))));
    return tr;
  };
  const head = make("thead");
  head.append(row(["Window", "Per Mb per sample", "× average", "Mutations", "Samples"], "th"));
  const body = make("tbody");
  for (const { chrom, i } of topWindows(result, TABLE_ROWS, view)) {
    const d = windowDetail(landscape, now.chosen, result, chrom, i);
    const tr = row(["", rateText(d.rate), timesText(d), formatCount(d.n), d.nSamples], "td");
    const open = make("button", "link-button", spanText(d));
    open.type = "button";
    open.addEventListener("click", () => {            // the window, with two more either side
      const room = 2 * (d.end - d.start);
      goTo({ chrom, domain: [Math.max(0, d.start - room), Math.min(lengthOf(chrom), d.end + room)] });
    });
    tr.firstChild.append(open);
    body.append(tr);
  }
  el.peaks.replaceChildren(head, body);
}

// ── "Use these samples": those with a mutation in the part on screen ─
//    Only once zoomed in: on a whole chromosome that's nearly everybody.
//    And only for the study's own data, which the other pages can see.
function renderUse() {
  const { view, landscape, cohort, isStudy } = now;
  const types = typesFromHash();
  el["use-samples"].replaceChildren();
  if (!view || isWhole(view) || !types.length || !cohort || !isStudy) return;

  const region = { chrom: view.chrom, start: Math.floor(view.domain[0]), end: Math.ceil(view.domain[1]), types };
  el["use-samples"].append(useSamplesButton({
    view: cohort, args: regionArgs(region), samples: samplesInRegion(landscape, region),
    words: (n) => `Use the ${plural(n, "sample")} with a mutation here`,
  }));
}


// ─────────────────────────────────────────────────────────────────
//  6. The controls: they show the address, and change it
// ─────────────────────────────────────────────────────────────────
function renderControls(nHyper) {
  el.window.value = WINDOW_SIZES.indexOf(now.result.size);
  showWindowSize(now.result.size);
  el["no-hyper"].checked = leaveOutHyper();
  el["no-hyper"].disabled = nHyper === 0 && !leaveOutHyper();
  el["no-hyper-text"].textContent = `Leave out hypermutated samples (${nHyper})`;
  el.back.hidden = !now.view;
  el["reset-zoom"].hidden = !now.view || isWhole(now.view);

  // ── mutation types: how many of each, and which are on ──────────
  const on = typesFromHash();
  for (const button of el.types.querySelectorAll("button[data-type]")) {
    const id = button.dataset.type;
    button.setAttribute("aria-pressed", String(on.includes(id)));
    button.querySelector(".n").textContent = formatCount(now.typeCounts[id]);
  }
  for (const button of el.types.querySelectorAll("button[data-set]")) {
    button.setAttribute("aria-pressed", String(TYPE_SETS[button.dataset.set].join() === on.join()));
  }
}

function showWindowSize(size) {
  el["window-value"].textContent = sizeText(size);
  el.window.setAttribute("aria-valuetext", sizeText(size));
}

// ── The window slider: the plot morphs as you drag ───────────────
el.window.max = WINDOW_SIZES.length - 1;
const sliderSize = () => WINDOW_SIZES[Number(el.window.value)];
el.window.addEventListener("input", () => {
  showWindowSize(sliderSize());
  if (!now) return;
  now.result = countsFor(sliderSize());
  redraw({ animate: true });
  renderText();
});
el.window.addEventListener("change", () => {
  setHashParams({ window: sliderSize() === DEFAULT_WINDOW ? null : sliderSize() });
});

// ── Mutation types: three shortcuts, then one button each ────────
const TYPE_SETS = { All: ALL_TYPES, "Protein-changing": CODING_TYPES, "Not protein-changing": NONCODING_TYPES };
const shortcuts = make("div", "toggle");
for (const label of Object.keys(TYPE_SETS)) {
  const button = make("button", null, label);
  button.type = "button";
  button.dataset.set = label;
  shortcuts.append(button);
}
el.types.append(shortcuts, ...TYPES.map((t) => {
  const button = make("button", "type-chip", `${t.label} `);
  button.type = "button";
  button.dataset.type = t.id;
  button.append(make("span", "n"));
  return button;
}));
el.types.addEventListener("click", (event) => {
  const { type, set } = event.target.closest("button")?.dataset ?? {};
  if (set) setHashParams({ types: typesToHash(TYPE_SETS[set]) });
  if (type) {
    const on = typesFromHash();
    const next = ALL_TYPES.filter((id) => (id === type ? !on.includes(id) : on.includes(id)));
    setHashParams({ types: typesToHash(next) });
  }
});

el["no-hyper"].addEventListener("change", () => setHashParams({ hyper: el["no-hyper"].checked ? "no" : null }));
el.back.addEventListener("click", () => openChrom(null));
el["reset-zoom"].addEventListener("click", () => openChrom(now.view.chrom));
document.addEventListener("keydown", (event) => {     // Esc: back to the genome
  if (event.key !== "Escape" || !now?.view) return;
  if (event.target.closest?.("select, input, textarea")) return;
  if (document.querySelector(".help:popover-open")) return;     // Esc is for closing the help
  openChrom(null);
});


// ─────────────────────────────────────────────────────────────────
//  7. Start
// ─────────────────────────────────────────────────────────────────
showIdle();

startMutationPage({
  navId: "mut-landscape",
  async draw({ samples, loaded, view, animate, isCurrent }) {
    const landscape = await loaded.landscape();
    if (!isCurrent()) return;

    // ── a. the samples: the cohort, perhaps less the hypermutated ─
    const hyper = farOutliers(burdenPerSample(landscape));
    const nHyper = samples.filter((s) => hyper.has(s)).length;
    const shown = leaveOutHyper() ? samples.filter((s) => !hyper.has(s)) : samples;

    // ── b. count again only if who or what counts has changed ─────
    const key = `${shown.join()}|${typesFromHash().join()}`;
    if (now?.landscape !== landscape || now.key !== key) {
      const chosen = chooseMutations(landscape, shown, typesFromHash());
      now = {
        landscape, key, chosen, samples: shown, mutations: loaded.vcf.mutations,
        counts: new Map(), typeCounts: countTypes(landscape, chosen.who),
      };
    }
    now.result = countsFor(windowFromHash());
    now.view = viewFromHash(landscape.chromosomes);
    now.cohort = view;                                // who's in it, and its filters
    now.isStudy = Boolean(loaded.isStudy);

    // ── c. draw ───────────────────────────────────────────────────
    showIdle();
    renderControls(nHyper);
    renderText();
    redraw({ animate });
  },
});

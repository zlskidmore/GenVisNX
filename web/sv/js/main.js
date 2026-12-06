// ═════════════════════════════════════════════════════════════════
//  main.js · The structural-variant page: load an SV VCF, draw the circle
// ═════════════════════════════════════════════════════════════════
//
//  The files, by job:
//    genome.js             the 24 chromosomes and their lengths (GRCh38)
//    sv-vcf.js             SV VCF → one event per structural variant
//    sv-data.js            events → what the cohort shows; type names; fusions
//    circos-geometry.js    where a base goes on the circle, or unrolled (pure maths)
//    circos-plot.js        drawing it (D3): roll, unroll, zoom, pan
//    sv-gene-track.js      genes and exons under the zoomed-in chromosome
//    breakpoint-genes.js   which gene (and exon) a breakpoint falls in
//    sv-panel.js           the side panel for the hovered / clicked event
//    main.js               this file: loading, the cohort, the controls
//
//  WHAT'S IN THE ADDRESS BAR
//    #chrom=chr3          the unrolled chromosome (click one on the circle)
//    #win=60000000-61000000   the part of it in view, zero-based bp
//                         (drag across the ideogram to zoom; absent = all of it)
//    #pair=chr9,chr22     two chromosomes unrolled together, one above the
//                         other (click a translocation's chord on the circle)
//    #cohort=…            the cohort from the home page (same as every page)
//    ?vcf=data/…/x.vcf    a different VCF, relative to web/  (optional)
//
//  THE FLOW
//    load the VCF once  →  (on every hash change)  pick the cohort's
//    samples  →  buildSvView  →  draw + text
//    hover / click a curve  →  look up its genes  →  the side panel
// ═════════════════════════════════════════════════════════════════

import { parseSvVcf } from "./sv-vcf.js";
import {
  buildSvView, chromSummary, eventWindow, isIntra, orderedPair, pairSummary, TYPES,
} from "./sv-data.js";
import { createCircos } from "./circos-plot.js";
import { clampView } from "./circos-geometry.js";
import { createGeneLookup } from "./breakpoint-genes.js";
import { renderSvPanel } from "./sv-panel.js";
import { CHROM_BY_NAME, normalizeChrom } from "./genome.js";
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
const DEMO_VCF = "data/demo/sv.vcf";                  // relative to web/
//  The gene and cytoband files the CN page's track uses, made from the
//  GTF by cn-portal/tools/make_annotation.py. Both are optional here.
const ANNOTATION = new URL("cn-portal/data/annotation/GRCh38/", APP_ROOT);

const el = {
  nav: document.querySelector("#app-nav"),
  banner: document.querySelector("#cohort-banner"),
  strip: document.querySelector("#filter-strip"),
  source: document.querySelector("#source"),
  file: document.querySelector("#vcf-file"),
  wholeGenome: document.querySelector("#whole-genome"),
  zoomOut: document.querySelector("#zoom-out"),
  zoomAll: document.querySelector("#zoom-all"),
  legend: document.querySelector("#legend"),
  headline: document.querySelector("#headline"),
  body: document.querySelector("#circos-body"),
  chart: document.querySelector("#circos"),
  panel: document.querySelector("#sv-panel"),
  note: document.querySelector("#note"),
};

const nav = startNav(el.nav, "sv");
const lookupGenes = createGeneLookup(new URL("genes/", ANNOTATION));
const plot = createCircos(el.chart, {
  onHover: (event) => {
    hovered = event;
    renderPanel();
  },
  onSelect: (event) => {
    const letGo = event.key === selectedKey;                       // a second click lets go
    selectedKey = letGo ? null : event.key;
    redrawSelection();
    // In the unrolled view, a click also zooms to the event (zoomToEvent, §5c)
    if (!letGo) zoomToEvent(event);
  },
  onChrom: (chrom) => setHash({ chrom: chrom === chromFromHash() ? null : chrom, win: null }),
  onView: (view) => setHash({ win: view }),
  getGenes: (chrom) => lookupGenes.table(chrom),
});


// ─────────────────────────────────────────────────────────────────
//  2. The page's own settings in the hash (chrom=, win=, pair=)
// ─────────────────────────────────────────────────────────────────
//  hashWithCohortText / cohortTextFromHash look after cohort=; these
//  look after chrom=, win= and pair= and leave everything else alone. A
//  setting at its default (the whole circle, the whole chromosome) is
//  left OUT of the URL, so links stay short.

// One of this page's settings from the address, or null
function hashParam(key) {
  const part = location.hash.replace(/^#/, "").split("&").find((p) => p.startsWith(`${key}=`));
  return part ? decodeURIComponent(part.slice(key.length + 1)) : null;
}

// The unrolled chromosome ("chr3"), or null for the whole circle
const chromFromHash = () => normalizeChrom(hashParam("chrom") ?? "");

// The zoomed-in view of that chromosome, [lo, hi], or null for all of it.
// "60000000-61000000" → [60000000, 61000000], kept on the chromosome.
function winFromHash() {
  const chrom = chromFromHash();
  const m = /^(\d+)-(\d+)$/.exec(hashParam("win") ?? "");
  if (!chrom || !m) return null;
  const length = CHROM_BY_NAME.get(chrom).length;
  const view = clampView([Number(m[1]), Number(m[2])], length);
  return view[0] === 0 && view[1] === length ? null : view;
}

// The two chromosomes unrolled together, in genome order (top, bottom),
// or null. "chr22,chr9" → ["chr9", "chr22"]. chrom= wins if both are set.
function pairFromHash() {
  if (chromFromHash()) return null;
  const [a, b] = (hashParam("pair") ?? "").split(",").map((c) => normalizeChrom(c));
  return a && b && a !== b ? orderedPair(a, b) : null;
}

// Write the page's settings into the address; Back steps through them.
// Pass only what changes: setHash({ win }), setHash({ chrom: "chr3" }), …
//   • a new chromosome starts with all of it in view (win left out)
//   • a chromosome and a pair can't both be on: setting one drops the other
function setHash(changes) {
  const next = {
    chrom: chromFromHash(), win: winFromHash(), pair: pairFromHash(),
    cohort: cohortTextFromHash(location.hash), ...changes,
  };
  if ("chrom" in changes && changes.chrom !== chromFromHash() && !("win" in changes)) next.win = null;
  if (next.chrom && "chrom" in changes) next.pair = null;
  if (next.pair && "pair" in changes) next.chrom = next.win = null;

  const { chrom, pair, cohort } = next;
  let { win } = next;
  if (win && chrom && win[0] <= 0 && win[1] >= CHROM_BY_NAME.get(chrom).length) win = null;
  const mine = ["cohort=", "chrom=", "win=", "pair="];
  const others = location.hash.replace(/^#/, "").split("&")
    .filter((p) => p && !mine.some((key) => p.startsWith(key)));
  const parts = [
    chrom && `chrom=${chrom}`,
    chrom && win && `win=${Math.round(win[0])}-${Math.round(win[1])}`,
    !chrom && pair && `pair=${pair.join(",")}`,
    ...others,
  ].filter(Boolean);
  location.hash = hashWithCohortText(parts.length ? "#" + parts.join("&") : "", cohort);
}


// ─────────────────────────────────────────────────────────────────
//  3. Loading: the VCF (server or your disk), and the cytobands
// ─────────────────────────────────────────────────────────────────
//
//  A .vcf.gz is unzipped in the browser (DecompressionStream), as on
//  the mutation page.
// ─────────────────────────────────────────────────────────────────
async function readText(blobOrResponse, name) {
  if (!name.endsWith(".gz")) return blobOrResponse.text();
  const stream = (blobOrResponse.body ?? blobOrResponse.stream())
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

async function loadFromServer(path) {
  const response = await fetch(new URL(path, APP_ROOT));
  if (!response.ok) {
    throw new Error(`Couldn't load ${path} (${response.status}). `
      + "Make the demo with: python3 web/sv/demo/make_demo.py");
  }
  return { name: path.split("/").pop(), vcf: parseSvVcf(await readText(response, path)) };
}

// A VCF you picked with "Open a VCF…": read in the browser, never uploaded
async function loadFromFile(file) {
  return { name: file.name, vcf: parseSvVcf(await readText(file, file.name)) };
}

// The cytobands for the ideogram, or null (the ring is then plain)
const cytobandsPromise = fetch(new URL("cytobands.json", ANNOTATION))
  .then((r) => (r.ok ? r.json() : null))
  .catch(() => null);


// ─────────────────────────────────────────────────────────────────
//  4. Which samples: the VCF's, narrowed by the cohort
// ─────────────────────────────────────────────────────────────────
//
//  The same rule as the mutation page: every sample IN THE VCF that's
//  also in the cohort. A sample with no events still counts in the
//  denominator ("in 12 of 140 samples"): it was sequenced, and
//  nothing was found.
//
//  Returns { samples, view } (view: what the banner and the strip
//  need; null if cohort.json can't be loaded)
// ─────────────────────────────────────────────────────────────────
async function cohortSamples(vcfSamples, cohortText) {
  let cohort;
  try {
    cohort = await loadCohort();
  } catch (error) {
    console.warn("SVs: no cohort.json, so no cohort filter.", error);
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
let loaded = null;                    // { name, vcf } once loaded
let cytobands = null;
let current = null;                   // { sv, view }: what's drawn
let hovered = null;                   // the event under the pointer
let selectedKey = null;               // the clicked event (kept across cohort changes)

//  Two quick clicks can overlap (the cohort is resolved asynchronously),
//  so each render takes a ticket; a stale one stops before drawing.
let latestRender = 0;

async function render({ animate = false } = {}) {
  if (!loaded) return;
  const ticket = ++latestRender;
  const chrom = chromFromHash();
  const win = winFromHash();
  const pair = pairFromHash();
  el.wholeGenome.hidden = !chrom && !pair;
  el.zoomOut.hidden = el.zoomAll.hidden = !chrom;           // zooming is for one chromosome
  el.zoomOut.disabled = el.zoomAll.disabled = !win;

  // ── a. the cohort ──────────────────────────────────────────────
  const { samples, view } = await cohortSamples(loaded.vcf.samples, cohortTextFromHash(location.hash));
  if (ticket !== latestRender) return;
  nav.setCohort(view?.tidyText ?? "");
  renderBanner(view, samples.length);
  renderStrip(view);

  // ── b. the numbers, then the picture ───────────────────────────
  const sv = buildSvView(loaded.vcf.events, samples);
  current = { sv, view };
  if (!sv.events.some((e) => e.key === selectedKey)) selectedKey = null;   // gone from this cohort
  if (hovered && !sv.events.some((e) => e.key === hovered.key)) hovered = null;

  renderText(sv, chrom, win, pair);
  renderLegend(chrom);
  plot.draw({ events: sv.events, cytobands }, { chrom, view: win, pair, selectedKey, animate });
  renderPanel();
}

// ── A click on a curve: redraw only the highlight and the panel ──
function redrawSelection() {
  if (!current) return;
  plot.draw({ events: current.sv.events, cytobands },
    { chrom: chromFromHash(), view: winFromHash(), pair: pairFromHash(), selectedKey });
  renderPanel();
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
    renderCohortBanner(el.banner, { filter: {} });
    return;
  }
  renderCohortBanner(el.banner, {
    cohort: view.cohort,
    filter: view.filter,
    rules: view.rules,
    nSamples: view.nSamples,
    nTotal: view.nTotal,
    note: `Structural variants: ${nShown} of ${loaded.vcf.samples.length} samples in ${loaded.name}.`,
    changeHref: homeHref(view),
    onChange: (next, ruleTexts) => changeCohort(view, next, ruleTexts),
  });
}


// ─────────────────────────────────────────────────────────────────
//  5b. The headline and the note
// ─────────────────────────────────────────────────────────────────
//  The headline is the one sentence a reader should take away; the
//  note says what was read but NOT drawn, so nothing disappears
//  silently.
function renderText(sv, chrom, win, pair) {
  const n = sv.nSamples;
  const pct = (k) => (n ? Math.round((100 * k) / n) : 0);
  const plural = (k, word) => `${formatCount(k)} ${word}${k === 1 ? "" : "s"}`;

  if (n === 0) {
    el.headline.textContent = "No samples in this VCF are in the chosen cohort.";
  } else if (chrom) {
    // ── one chromosome, unrolled ──
    const s = chromSummary(sv.events, chrom);
    el.headline.innerHTML = `<strong>${chrom}</strong>: ${plural(s.intra.length, "event")} within the chromosome `
      + `and ${plural(s.inter.length, "translocation")} to others (dotted), `
      + `in <strong>${s.nSamples} of ${n}</strong> samples (${pct(s.nSamples)}%).`;
    if (win) {
      // zoomed in: how many of those have a breakpoint in view
      const inView = (bp) => bp.chrom === chrom && bp.pos - 1 >= win[0] && bp.pos - 1 < win[1];
      const k = [...s.intra, ...s.inter].filter((e) => inView(e.a) || inView(e.b)).length;
      el.headline.innerHTML += ` In view, ${chrom}:${formatCount(win[0] + 1)}–${formatCount(win[1])}: `
        + `<strong>${plural(k, "event")}</strong> with a breakpoint here.`;
    }
  } else if (pair) {
    // ── two chromosomes, one above the other ──
    const [a, b] = pair;
    const s = pairSummary(sv.events, a, b);
    el.headline.innerHTML = `<strong>${a}</strong> (top) and <strong>${b}</strong> (bottom): `
      + `${plural(s.between.length, "translocation")} between them, in `
      + `<strong>${s.nSamples} of ${n}</strong> samples (${pct(s.nSamples)}%). `
      + `Events within each are drawn on its outside: ${s.withinA.length} above ${a}, `
      + `${s.withinB.length} below ${b}. Click a chromosome to unroll it alone.`;
  } else if (sv.events.length === 0) {
    el.headline.textContent = `None of the ${n} samples has a structural variant.`;
  } else {
    // ── the whole genome ──
    const top = sv.topPair
      ? ` The most common translocation joins <strong>${sv.topPair.a} and ${sv.topPair.b}</strong>: `
        + `in ${sv.topPair.nSamples} of ${n} samples (${pct(sv.topPair.nSamples)}%).`
      : "";
    el.headline.innerHTML = `${plural(sv.events.length, "structural variant")} in `
      + `<strong>${sv.nCarriers} of ${n}</strong> samples.${top}`;
  }

  const s = loaded.vcf.skipped;
  const left = [
    s.filtered && plural(s.filtered, "filtered call") + " (FILTER not PASS)",
    s.insertions && plural(s.insertions, "insertion") + " (one breakpoint: nothing to connect)",
    s.offGenome && plural(s.offGenome, "call") + " off chr1-22, X, Y",
    s.unknownType && plural(s.unknownType, "call") + " of another type",
  ].filter(Boolean);
  el.source.textContent = loaded.name;
  el.note.textContent = "Line colour: the kind of event. Line width: how many samples share that exact event. "
    + (left.length ? `Not shown: ${left.join(", ")}.` : "");
}

// ── The legend: built from TYPES, so it can't disagree with the plot
function renderLegend(chrom) {
  const item = (swatchClass, label) => {
    const span = document.createElement("span");
    span.innerHTML = `<span class="swatch line ${swatchClass}"></span>${label}`;
    return span;
  };
  el.legend.replaceChildren(
    ...TYPES.map((t) => item(`sv-${t.id}`, t.label)),
    ...(chrom ? [item("dotted", `From ${chrom} to another chromosome`)] : []),
  );
}


// ─────────────────────────────────────────────────────────────────
//  5c. The side panel: the hovered event, else the clicked one
// ─────────────────────────────────────────────────────────────────
//
//  The genes at both breakpoints are looked up the first time an event
//  is shown (each chromosome's file is fetched once), and kept by
//  event key. While they load the panel says "looking up…"; when they
//  arrive, the panel is redrawn if it still shows that event.
// ─────────────────────────────────────────────────────────────────
const genesByKey = new Map();         // event key → { a, b } | null (no files) | Promise

function genesFor(event) {
  const known = genesByKey.get(event.key);
  if (known !== undefined && !(known instanceof Promise)) return known;
  if (known === undefined) {
    const promise = Promise.all([
      lookupGenes(event.a.chrom, event.a.pos),
      lookupGenes(event.b.chrom, event.b.pos),
    ]).then(([a, b]) => {
      genesByKey.set(event.key, a || b ? { a, b } : null);
      if (shownEvent()?.key === event.key) renderPanel();
    });
    genesByKey.set(event.key, promise);
  }
  return undefined;                                   // still loading
}

// The event the panel should show: what's under the pointer wins
function shownEvent() {
  if (hovered) return hovered;
  return current?.sv.events.find((e) => e.key === selectedKey) ?? null;
}

function renderPanel() {
  const event = shownEvent();
  renderSvPanel(el.panel, event, {
    nSamples: current?.sv.nSamples ?? 0,
    genes: event ? genesFor(event) : undefined,
    pinned: event !== null && event.key === selectedKey,
    onZoom: zoomToBreakpoint,
    describe: describerFor(current?.view),
    onClose: () => {
      selectedKey = null;
      redrawSelection();
    },
  });
}

//  "Zoom to" a breakpoint from the panel: unroll its chromosome and
//  show the gene it's in (a little either side), or 100 kb around it
//  when it isn't in a gene.
function zoomToBreakpoint(bp, gene) {
  const length = CHROM_BY_NAME.get(bp.chrom).length;
  const base = bp.pos - 1;
  const view = gene
    ? [gene.start - (gene.end - gene.start) * 0.08 - 500, gene.end + (gene.end - gene.start) * 0.08 + 500]
    : [base - 50_000, base + 50_000];
  setHash({ chrom: bp.chrom, win: clampView(view, length) });
}

//  Clicking a curve zooms in to it:
//
//    where you are       what you clicked          where you go
//    the circle          a translocation's chord   its two chromosomes, unrolled
//                                                  together (pair=)
//    the circle          an event within one       that chromosome, unrolled and
//                                                  zoomed to the event
//    one chromosome      any curve                 the event's window on it: both
//                                                  ends, or 100 kb around the one
//                                                  end here (sv-data.js §3b)
//    a pair              any curve                 nowhere: it's already in view,
//                                                  and the click pins it
function zoomToEvent(event) {
  const chrom = chromFromHash();
  if (pairFromHash()) return;

  if (!chrom && !isIntra(event)) {
    setHash({ pair: orderedPair(event.a.chrom, event.b.chrom) });
    return;
  }
  const target = chrom ?? event.a.chrom;
  const bounds = eventWindow(event, target);
  if (bounds) setHash({ chrom: target, win: clampView(bounds, CHROM_BY_NAME.get(target).length) });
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


// ─────────────────────────────────────────────────────────────────
//  6. Start
// ─────────────────────────────────────────────────────────────────
async function load(promise) {
  el.headline.textContent = "Reading the VCF…";
  try {
    [loaded, cytobands] = await Promise.all([promise, cytobandsPromise]);
    selectedKey = null;
    hovered = null;
    await render();
  } catch (error) {
    console.error(error);
    el.headline.innerHTML = `<span class="error">${error.message}</span>`;
  }
}

// ── back to the whole genome: roll the chromosome back up ──
//    (To unroll one, click it on the ring, or Tab to it and press Enter.)
el.wholeGenome.addEventListener("click", () => setHash({ chrom: null, win: null, pair: null }));

// ── zoom out (3× wider, same centre) and back to all of it ──
el.zoomOut.addEventListener("click", () => {
  const win = winFromHash();
  if (!win) return;
  const width = (win[1] - win[0]) * 3;
  const centre = (win[0] + win[1]) / 2;
  setHash({ win: clampView([centre - width / 2, centre + width / 2], CHROM_BY_NAME.get(chromFromHash()).length) });
});
el.zoomAll.addEventListener("click", () => setHash({ win: null }));

// Escape rolls an unrolled chromosome (or pair) back up
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && (chromFromHash() || pairFromHash())) setHash({ chrom: null, win: null, pair: null });
});

el.file.addEventListener("change", () => {
  if (el.file.files[0]) load(loadFromFile(el.file.files[0]));
});
window.addEventListener("hashchange", () => render({ animate: true }));

// redraw when the page changes width (the plot fills its column)
let lastWidth = 0;
new ResizeObserver(() => {
  if (el.chart.clientWidth !== lastWidth) {
    lastWidth = el.chart.clientWidth;
    render();
  }
}).observe(el.chart);

load(loadFromServer(new URLSearchParams(location.search).get("vcf") ?? DEMO_VCF));

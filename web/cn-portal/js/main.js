// ═════════════════════════════════════════════════════════════════
//  main.js · Wiring: load the data, connect controls, keep in sync
// ═════════════════════════════════════════════════════════════════
//
//  READ THIS FILE FIRST. It's the map; the other files are the parts:
//
//    data.js             loading + looking things up (pure, tested)
//    profile.js          one value per pixel (pure, tested)
//    state.js            the store + the URL hash
//    recurrence-plot.js  the D3 drawing, hover, click and zoom
//
//  HOW A CHANGE FLOWS
//
//    user action ──► store.set({...}) ──► render(state)
//    (click, zoom,        │                 ├─ plot.update()
//     dropdown, Back)     │                 ├─ headline, table, controls
//                         └─► URL hash      └─ (nothing keeps its own copy)
// ═════════════════════════════════════════════════════════════════

import { manifestUrl, loadManifest, loadRecurrence, cohortMaxFraction, niceCeil, chromosomePeaks } from "./data.js";
import { createStore, stateToHash, hashToState } from "./state.js";
import { createRecurrencePlot } from "./recurrence-plot.js";


// ─────────────────────────────────────────────────────────────────
//  1. Page elements
// ─────────────────────────────────────────────────────────────────
const el = {
  cohort: document.querySelector("#cohort-name"),
  badge: document.querySelector("#synthetic-badge"),
  callerField: document.querySelector("#caller-field"),
  caller: document.querySelector("#caller"),
  view: document.querySelector("#view"),
  back: document.querySelector("#back"),
  reset: document.querySelector("#reset-zoom"),
  headline: document.querySelector("#headline"),
  hint: document.querySelector("#hint"),
  chart: document.querySelector("#chart"),
  tooltip: document.querySelector("#tooltip"),
  denominator: document.querySelector("#denominator"),
  tableBody: document.querySelector("#peaks tbody"),
  tableCaption: document.querySelector("#peaks caption"),
  error: document.querySelector("#error"),
};

const pct = (fraction) => `${Math.round(fraction * 100)}%`;
const mb = (bp) => (bp / 1e6).toFixed(1);


// ─────────────────────────────────────────────────────────────────
//  2. Start up
// ─────────────────────────────────────────────────────────────────
async function main() {
  // ── 2a. Load the manifest (callers, chromosomes) ───────────────
  const manifest = await loadManifest(manifestUrl());

  el.cohort.textContent = manifest.cohort;
  el.badge.hidden = !manifest.synthetic;

  // ── 2b. Fill the dropdowns ─────────────────────────────────────
  for (const caller of manifest.callers) {
    el.caller.add(new Option(`${caller.label} (${caller.n_profiled} samples)`, caller.id));
  }
  // Only show the caller choice when there IS a choice
  el.callerField.hidden = manifest.callers.length < 2;

  el.view.add(new Option("Whole genome", ""));
  for (const c of manifest.chromosomes) el.view.add(new Option(c.chrom, c.chrom));

  // ── 2c. The store, starting from whatever the URL says ─────────
  const store = createStore(hashToState(location.hash, manifest));

  // ── 2d. The plot. It asks for changes; it never makes them. ────
  const plot = createRecurrencePlot(el.chart, el.tooltip, {
    onChooseChrom: (chrom) => openChrom(chrom),
    onZoom: (domain) => store.set({ domain }, "replace"),
  });

  function openChrom(chrom) {
    if (!chrom) return store.set({ chrom: null, domain: null });
    const info = manifest.chromosomes.find((c) => c.chrom === chrom);
    store.set({ chrom, domain: [0, info.length] });
  }

  // ── 2e. Controls → store ───────────────────────────────────────
  el.caller.addEventListener("change", () => store.set({ caller: el.caller.value }));
  el.view.addEventListener("change", () => openChrom(el.view.value || null));
  el.back.addEventListener("click", () => openChrom(null));
  el.reset.addEventListener("click", () => openChrom(store.get().chrom));

  // Keyboard: Esc goes back to the whole genome
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && store.get().chrom) openChrom(null);
  });

  // ── 2f. Store → URL ────────────────────────────────────────────
  //   "push"    adds a Back-button step (opening a chromosome, caller)
  //   "replace" just updates the address (every tiny zoom step)
  store.subscribe((state, _previous, how) => {
    const url = location.pathname + location.search + stateToHash(state);
    if (how === "push") history.pushState(null, "", url);
    if (how === "replace") history.replaceState(null, "", url);
  });

  // URL → store (Back / Forward / editing the address)
  window.addEventListener("popstate", () => {
    store.set(hashToState(location.hash, manifest), "none");
  });

  // ── 2g. Store → page ───────────────────────────────────────────
  //   Drawing is batched to once per animation frame, so a fast scroll
  //   wheel doesn't queue up dozens of redraws.
  //
  //   Should the change ANIMATE?
  //     yes  opening a chromosome, Back/Forward, Reset zoom, new caller
  //     no   scroll-zoom and drag-pan ("replace": they follow your hand),
  //          window resizes, and the very first draw
  let frame = null;
  let animateNext = false;
  const scheduleRender = (_state, _previous, how) => {
    if (how === "push" || how === "none") animateNext = true;
    if (frame === null) {
      frame = requestAnimationFrame(() => {
        frame = null;
        const animate = animateNext;
        animateNext = false;
        render({ animate });
      });
    }
  };
  store.subscribe(scheduleRender);
  new ResizeObserver(() => scheduleRender()).observe(el.chart);

  async function render({ animate = false } = {}) {
    const state = store.get();
    const caller = manifest.callers.find((c) => c.id === state.caller);
    const recurrence = await loadRecurrence(manifest, state.caller);

    const data = {
      manifest,
      recurrence,
      nProfiled: caller.n_profiled,
      // Fixed for this caller, whatever the zoom (see recurrence-plot.js)
      yMax: niceCeil(cohortMaxFraction(recurrence, caller.n_profiled)),
    };

    plot.update(state, data, { animate });
    renderControls(state);
    renderText(state, caller, data);
  }

  render();


  // ─────────────────────────────────────────────────────────────
  //  3. Everything that isn't the plot
  // ─────────────────────────────────────────────────────────────
  function renderControls(state) {
    el.caller.value = state.caller;
    el.view.value = state.chrom ?? "";
    el.back.hidden = state.chrom === null;
    el.reset.hidden = state.chrom === null;
    el.hint.textContent = state.chrom === null
      ? "Hover for exact values. Click a chromosome to open it."
      : "Scroll or pinch to zoom, drag to pan. Esc returns to the whole genome.";
  }

  function renderText(state, caller, data) {
    const n = caller.n_profiled;
    const peaks = chromosomePeaks(data.recurrence, manifest.chromosomes);

    // ── 3a. The headline: the one sentence a reader should take away ─
    if (state.chrom === null) {
      const topGain = peaks.reduce((a, b) => (b.gain.n > a.gain.n ? b : a));
      const topLoss = peaks.reduce((a, b) => (b.loss.n > a.loss.n ? b : a));
      el.headline.innerHTML =
        `The most recurrent <span class="gain-text">gain</span> is on <b>${topGain.chrom}</b> ` +
        `(${pct(topGain.gain.n / n)} of samples) and the most recurrent ` +
        `<span class="loss-text">loss</span> on <b>${topLoss.chrom}</b> (${pct(topLoss.loss.n / n)}).`;
    } else {
      const p = peaks.find((row) => row.chrom === state.chrom);
      const part = (dir, peak) => peak.n === 0
        ? `no ${dir}s`
        : `<span class="${dir}-text">${dir}</span> peaks at ${pct(peak.n / n)} ` +
          `(${mb(peak.start)}–${mb(peak.end)} Mb)`;
      el.headline.innerHTML = `On <b>${state.chrom}</b>, ${part("gain", p.gain)}; ${part("loss", p.loss)}.`;
    }

    // ── 3b. The denominator, spelled out ─────────────────────────
    el.denominator.innerHTML =
      `Percentages are out of <b>${n}</b> samples that ${caller.label} profiled successfully` +
      (caller.n_failed ? ` (${caller.n_failed} failed and aren't counted)` : "") +
      `. Samples with no events still count. Filtered calls, and chrX/chrY calls in samples of unknown sex, aren't counted.`;

    // ── 3c. The table: same numbers as the plot, readable without it ─
    el.tableCaption.textContent = `Peak recurrence per chromosome · ${caller.label}`;
    const rows = tableRows(peaks, n, state.chrom);
    el.tableBody.replaceChildren(...rows);
  }

  // Build <tr> rows (plain DOM; the table is small)
  function tableRows(peaks, n, activeChrom) {
    return peaks.map((p) => {
      const tr = document.createElement("tr");
      tr.classList.toggle("active", p.chrom === activeChrom);
      tr.tabIndex = 0;
      tr.innerHTML = `
        <th scope="row">${p.chrom}</th>
        <td class="num">${p.gain.n ? pct(p.gain.n / n) : "–"}</td>
        <td class="muted">${p.gain.n ? `${mb(p.gain.start)}–${mb(p.gain.end)} Mb` : ""}</td>
        <td class="num">${p.loss.n ? pct(p.loss.n / n) : "–"}</td>
        <td class="muted">${p.loss.n ? `${mb(p.loss.start)}–${mb(p.loss.end)} Mb` : ""}</td>`;
      const open = () => openChrom(p.chrom);
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
      return tr;
    });
  }
}

main().catch((error) => {
  console.error(error);
  el.error.hidden = false;
  el.error.textContent = `Something went wrong loading the cohort: ${error.message}`;
});

// ═════════════════════════════════════════════════════════════════
//  main.js · Wiring: load the data, connect controls, keep in sync
// ═════════════════════════════════════════════════════════════════
//
//  READ THIS FILE FIRST. It's the map; the other files are the parts:
//
//    data.js             loading + looking things up (pure, tested)
//    profile.js          one value per pixel (pure, tested)
//    state.js            the store + the URL hash
//    recurrence-plot.js  the D3 drawing, hover, click (select) and animation
//    chrom-track.js      the chromosome sub-plot: ideogram → genes, drag to zoom
//    track-layout.js     the track's maths (pure, tested)
//    samples-panel.js    the samples with calls in the visible window (shares the x-axis)
//    log2-panel.js       one sample's log2 bins + segments (shares the x-axis)
//
//  HOW A CHANGE FLOWS
//
//    user action ──► store.set({...}) ──► render(state)
//    (click, brush,       │                 ├─ plot.update()
//     dropdown, Back)     │                 ├─ headline, table, controls
//                         └─► URL hash      └─ (nothing keeps its own copy)
// ═════════════════════════════════════════════════════════════════

import {
  manifestUrl, loadManifest, loadRecurrence, loadCalls,
  cohortMaxFraction, niceCeil, chromosomePeaks, peakInRange, membersInWindow,
  loadSample, neighbourSample, loadAnnotation,
} from "./data.js";
import { createStore, stateToHash, hashToState } from "./state.js";
import { createRecurrencePlot } from "./recurrence-plot.js";
import { createSamplesPanel } from "./samples-panel.js";
import { createLog2Panel } from "./log2-panel.js";
import { createChromTrack } from "./chrom-track.js";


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
  track: document.querySelector("#track"),
  trackTooltip: document.querySelector("#track-tooltip"),
  readout: document.querySelector("#readout"),
  denominator: document.querySelector("#denominator"),
  tableBody: document.querySelector("#peaks tbody"),
  tableCaption: document.querySelector("#peaks caption"),
  error: document.querySelector("#error"),
  samplesHeader: document.querySelector("#samples-header"),
  samples: document.querySelector("#samples"),
  samplesTooltip: document.querySelector("#samples-tooltip"),
  evidenceHeader: document.querySelector("#evidence-header"),
  evidence: document.querySelector("#evidence"),
  evidenceTooltip: document.querySelector("#evidence-tooltip"),
  annotationSource: document.querySelector("#annotation-source"),
};

const pct = (fraction) => `${Math.round(fraction * 100)}%`;
const mb = (bp) => (bp / 1e6).toFixed(1);
// A range in Mb with enough decimals to tell the ends apart:
//   140.2–140.6 Mb, but 140.212–140.247 Mb for a step under 1 Mb
const mbRange = (a, b) => {
  const digits = b - a < 1e6 ? 3 : 1;
  return `${(a / 1e6).toFixed(digits)}–${(b / 1e6).toFixed(digits)} Mb`;
};
const PLURAL = { gain: "gains", loss: "losses" };
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;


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

  // ── 2d. The panels. They ask for changes; they never make them. ─
  const samplesPanel = createSamplesPanel(el.samples, el.samplesTooltip, {
    onPick: (sample) => store.set({ sample }),
  });
  const log2Panel = createLog2Panel(el.evidence, el.evidenceTooltip);

  // The chromosome track is where zooming happens: drag a range (push:
  // a Back step, animated) or drag the overview box (replace: follows
  // your hand, no animation)
  const track = createChromTrack(el.track, el.trackTooltip, {
    onWindow: (domain, how) => store.set({ domain }, how),
  });

  const plot = createRecurrencePlot(el.chart, el.readout, {
    onChooseChrom: (chrom) => openChrom(chrom),
    // every frame the plot draws, everything below follows the same x-axis
    onFrame: (frame) => {
      track.drawWindow(frame);
      samplesPanel.drawWindow(frame);
      log2Panel.drawWindow(frame);
    },
  });

  // Opening (or leaving) a chromosome closes the sample
  function openChrom(chrom) {
    if (!chrom) return store.set({ chrom: null, domain: null, sample: null });
    const info = manifest.chromosomes.find((c) => c.chrom === chrom);
    store.set({ chrom, domain: [0, info.length], sample: null });
  }

  // ── 2e. Controls → store ───────────────────────────────────────
  el.caller.addEventListener("change", () => store.set({ caller: el.caller.value }));
  el.view.addEventListener("change", () => openChrom(el.view.value || null));
  el.back.addEventListener("click", () => openChrom(null));
  // Reset zoom keeps the open sample: it only changes the window
  el.reset.addEventListener("click", () => {
    const info = manifest.chromosomes.find((c) => c.chrom === store.get().chrom);
    store.set({ domain: [0, info.length] });
  });

  // ── Keyboard ───────────────────────────────────────────────────
  //   Esc  steps back one level: sample → whole genome
  //   ↑ ↓  previous / next sample in the list (the zoom stays)
  document.addEventListener("keydown", (event) => {
    // leave the keys alone while a dropdown or button has focus
    if (event.target.closest?.("select, input, textarea")) return;
    const state = store.get();

    if (event.key === "Escape") {
      if (state.sample) store.set({ sample: null });
      else if (state.chrom) openChrom(null);
      return;
    }

    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && state.sample && shownMembers.length) {
      event.preventDefault();                       // don't scroll the page
      const next = neighbourSample(shownMembers, state.sample, event.key === "ArrowDown" ? 1 : -1);
      // "replace": flicking through 30 samples shouldn't make 30 Back steps
      if (next !== state.sample) store.set({ sample: next }, "replace");
    }
  });

  // ── 2f. Store → URL ────────────────────────────────────────────
  //   "push"    adds a Back-button step (opening a chromosome, caller)
  //   "replace" just updates the address (dragging the overview box)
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
  //     yes  opening a chromosome, a brushed range, Back/Forward, Reset zoom, new caller
  //     no   dragging the overview box ("replace": it follows your hand),
  //          window resizes, and the very first draw
  //
  //   We also pass on whether EVERY change since the last draw was a
  //   "replace" (dragging the overview box). The samples list waits for
  //   those to settle; anything else redraws it straight away.
  let frame = null;
  let animateNext = false;
  let onlyReplaces = true;
  const scheduleRender = (_state, _previous, how) => {
    if (how === "push" || how === "none") animateNext = true;
    if (how !== "replace") onlyReplaces = false;
    if (frame === null) {
      frame = requestAnimationFrame(() => {
        frame = null;
        const animate = animateNext;
        const how = onlyReplaces ? "replace" : "jump";
        animateNext = false;
        onlyReplaces = true;
        render({ animate, how });
      });
    }
  };
  store.subscribe(scheduleRender);
  new ResizeObserver(() => scheduleRender()).observe(el.chart);

  async function render({ animate = false, how = "none" } = {}) {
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

    renderTrack(state);                  // before the plot, so its first frame lands on the track
    plot.update(state, data, { animate });
    renderControls(state);
    renderText(state, caller, data);
    await renderSamples(state, caller, data, how);
    await renderEvidence(state, caller);
  }


  // ─────────────────────────────────────────────────────────────
  //  2g'. The chromosome track
  //
  //   setData right away with what we have (so the track appears with
  //   the plot's very first frame), then again once the bands and genes
  //   have loaded. Files are cached, so revisits are instant.
  // ─────────────────────────────────────────────────────────────
  let shownTrackKey = null;

  function renderTrack(state) {
    if (!state.chrom) {
      shownTrackKey = null;
      track.setData(null);
      return;
    }
    const key = `${state.chrom}|${el.track.clientWidth}`;
    if (key === shownTrackKey) return;
    shownTrackKey = key;

    const chromInfo = manifest.chromosomes.find((c) => c.chrom === state.chrom);
    const loaded = annotationFor.get(state.chrom);
    track.setData({ chromInfo, ...(loaded ?? { bands: null, genes: null, genesMissing: false }) });
    if (loaded) return;

    loadAnnotation(manifest, state.chrom).then((annotation) => {
      const entry = { bands: annotation.bands, genes: annotation.genes, genesMissing: !annotation.genes };
      annotationFor.set(state.chrom, entry);
      if (shownTrackKey === key) track.setData({ chromInfo, ...entry });
      renderSource(annotation.info);
    }).catch((error) => console.error(error));
  }
  const annotationFor = new Map();       // chrom → { bands, genes, genesMissing }

  // Say where the genes and bands came from (under the page)
  function renderSource(info) {
    el.annotationSource.textContent = info
      ? `Genes: ${info.genes_from} (${Array.isArray(info.types) ? info.types.join(", ") : "all types"})` +
        (info.cytobands_from ? ` · bands: ${info.cytobands_from}` : "") + "."
      : "";
  }


  // ─────────────────────────────────────────────────────────────
  //  2h. The samples with calls in the visible window
  //
  //   The list is recomputed when the WINDOW changes. Two kinds:
  //     • a jump (drag a range on the track, Reset zoom): straight away,
  //       so the rows slide while the plot animates to the same window;
  //     • dragging the overview box (many tiny "replace" steps): once
  //       you pause for SETTLE_MS, so rows don't reshuffle every pixel.
  //
  //   A sanity check, as before, but for a window: the plot's highest
  //   step in the window counts samples covering ONE position, so it can
  //   never be more than the samples with a call ANYWHERE in the window.
  // ─────────────────────────────────────────────────────────────
  const SETTLE_MS = 150;
  let shownSamplesKey = null;
  let shownMembers = [];          // the list on screen (for ↑ / ↓)
  let settleTimer = null;

  function renderSamples(state, caller, data, how) {
    clearTimeout(settleTimer);
    if (how === "replace") {
      settleTimer = setTimeout(() => drawSamples(store.get(), caller, data), SETTLE_MS);
      return;
    }
    return drawSamples(state, caller, data);
  }

  async function drawSamples(state, caller, data) {
    if (!state.chrom) {
      shownSamplesKey = null;
      shownMembers = [];
      samplesPanel.setData(null);
      el.samplesHeader.innerHTML = "";
      return;
    }
    const [lo, hi] = state.domain;
    const key = `${state.caller}|${state.chrom}|${lo}|${hi}|${state.show}|${el.samples.clientWidth}`;
    if (key === shownSamplesKey) return;                        // nothing new
    shownSamplesKey = key;

    const chromInfo = manifest.chromosomes.find((c) => c.chrom === state.chrom);
    const calls = await loadCalls(manifest, state.caller, state.chrom);
    if (key !== shownSamplesKey) return;                        // the window moved on meanwhile

    const directions = state.show === "both" ? ["loss", "gain"] : [state.show];
    const members = membersInWindow(calls, lo, hi, directions);
    shownMembers = members;

    // ── How many in each direction, and the plot's peak in the window ─
    const cols = data.recurrence.chromosomes[state.chrom];
    const n = caller.n_profiled;
    const parts = [];
    let mismatch = null;
    for (const dir of directions) {
      const listed = members.filter((m) => m.inWindow.some((i) => calls.direction[i] === dir)).length;
      const peak = peakInRange(cols, dir, lo, hi);
      if (peak.n > listed) mismatch = `${dir}: plot peak ${peak.n} > ${listed} listed`;
      parts.push(`<span class="${dir}-text">${listed} with a ${dir}</span>` +
        (peak.n ? ` <span class="muted">(at most ${peak.n} at one position)</span>` : ""));
    }
    if (mismatch) console.error(`Count check failed in ${state.chrom}:${lo}-${hi}: ${mismatch}`);

    // ── The header: the counts, the filter, the legend ─────────────
    const button = (value, label) =>
      `<button type="button" data-show="${value}" aria-pressed="${state.show === value}">${label}</button>`;
    el.samplesHeader.innerHTML = `
      <b>${members.length}/${n} samples</b> (${pct(members.length / n)}) have a call in
      <b>${state.chrom}:${mbRange(lo, hi)}</b>: ${parts.join(", ")}
      <span class="show-filter" role="group" aria-label="Which calls to list">
        ${button("both", "Both")}${button("loss", "Losses")}${button("gain", "Gains")}
      </span>
      ${mismatch ? `<div class="error">The plot shows more samples at one position than are listed. Please report this.</div>` : ""}
      <div class="muted small">Each row is one sample; bars are its calls on ${state.chrom}
        (<span class="swatch loss"></span>loss, <span class="swatch gain"></span>gain,
        <span class="swatch hollow"></span>filtered, not counted). Zoom on the chromosome track to narrow the list.
        Click a row for that sample's log2 evidence.</div>`;
    for (const b of el.samplesHeader.querySelectorAll("[data-show]")) {
      b.addEventListener("click", () => store.set({ show: b.dataset.show }));
    }

    samplesPanel.setData(members.length ? { chromInfo, calls, members } : null);
  }


  // ─────────────────────────────────────────────────────────────
  //  2i. One sample's log2 evidence
  //
  //   The files are per sample, so we also fetch the NEXT two and the
  //   previous one in the background: ↑/↓ then feels instant.
  // ─────────────────────────────────────────────────────────────
  let shownEvidenceKey = null;

  async function renderEvidence(state, caller) {
    const sampleId = state.chrom ? state.sample : null;
    const key = sampleId &&
      `${state.caller}|${state.chrom}|${sampleId}|${shownSamplesKey}|${el.evidence.clientWidth}`;
    samplesPanel.setChosen(sampleId);
    if (key === shownEvidenceKey && key !== null) return;
    const sampleChanged = sampleId !== shownEvidenceKey?.split("|")[2];
    shownEvidenceKey = key;

    if (!sampleId) {
      log2Panel.setData(null);
      el.evidenceHeader.innerHTML = state.chrom && shownMembers.length
        ? `<span class="muted">Click a sample's row to see its log2 evidence.</span>`
        : "";
      return;
    }

    const chromInfo = manifest.chromosomes.find((c) => c.chrom === state.chrom);
    const [calls, evidence] = await Promise.all([
      loadCalls(manifest, state.caller, state.chrom),
      loadSample(manifest, state.caller, state.chrom, sampleId),
    ]);
    if (key !== shownEvidenceKey) return;           // moved on while loading

    // ── Prefetch the neighbours (errors are ignored; it's a bonus) ──
    //    Not when this sample had no file: the neighbours won't either.
    for (const step of evidence ? [1, 2, -1] : []) {
      const id = neighbourSample(shownMembers, sampleId, step);
      if (id && id !== sampleId) loadSample(manifest, state.caller, state.chrom, id).catch(() => {});
    }

    // ── The header: whose evidence, where in the list, how to move ──
    const index = shownMembers.findIndex((m) => m.sample_id === sampleId);
    const place = index >= 0
      ? `row ${index + 1} of ${shownMembers.length} · <kbd>↑</kbd> <kbd>↓</kbd> previous / next`
      : shownMembers.length
        ? `not in the list above · <kbd>↓</kbd> to start at the top`
        : "";
    const close = `<button id="close-sample" type="button">Close (Esc)</button>`;

    if (!evidence) {
      // Not an error: evidence files are optional and big (see make_demo.py)
      log2Panel.setData(null);
      el.evidenceHeader.innerHTML = `
        <b>${sampleId}</b> <span class="muted">· ${place}</span> ${close}
        <div class="note">No log2 data for ${sampleId} on ${state.chrom} from ${caller.label}.
          ${manifest.synthetic
            ? `The demo makes it for chr7 only by default. For more, run
               <code>python3 web/cn-portal/demo/make_demo.py --bins ${state.chrom}</code>.`
            : ""}</div>`;
    } else {
      el.evidenceHeader.innerHTML = `
        <b>${sampleId}</b> · log2 copy ratio on ${state.chrom} (${caller.label})
        <span class="muted">· purity ${pct(evidence.purity)} · ${place}</span> ${close}
        <div class="muted small">
          <span class="dot-key"></span>bins
          <span class="line-key"></span>segments (the caller's levels)
          <span class="swatch gain"></span><span class="swatch loss"></span>shading = ${sampleId}'s own calls
          <span class="swatch hollow"></span>filtered.
          The scale is fixed at −2…+2 for every sample; ▲▼ = off the scale.</div>`;
      log2Panel.setData({ chromInfo, evidence, sampleId, calls });
    }
    el.evidenceHeader.querySelector("#close-sample")
      .addEventListener("click", () => store.set({ sample: null }));

    // Bring the panel into view when a new sample opens (no-op if visible)
    if (sampleChanged) {
      (evidence ? el.evidence : el.evidenceHeader)
        .scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    }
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
      : "Drag across the chromosome under the plot to zoom; drag its small box to move. The samples below follow the window. Esc steps back.";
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
        ? `no ${PLURAL[dir]}`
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

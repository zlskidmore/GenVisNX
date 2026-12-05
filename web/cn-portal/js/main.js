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
//    cohort-view.js      the data for only the home page's cohort (pure parts tested)
//
//  THE COHORT
//    #cohort=… in the URL (set on the home page) limits EVERY count on
//    this page to those samples: the plot, N, the samples list. render()
//    asks cohort-view.js for the cohort's recurrence, N and calls, and
//    the drawing code below uses them without knowing about cohorts.
//
//  HOW A CHANGE FLOWS
//
//    user action ──► store.set({...}) ──► render(state)
//    (click, brush,       │                 ├─ plot.update()
//     dropdown, Back)     │                 ├─ headline, table, controls
//                         └─► URL hash      └─ (nothing keeps its own copy)
// ═════════════════════════════════════════════════════════════════

import {
  manifestUrl, loadManifest, loadCalls,
  cohortMaxFraction, niceCeil, chromosomePeaks, peakInRange, membersInWindow,
  loadSample, neighbourSample, loadAnnotation,
} from "./data.js";
import { createStore, stateToHash, hashToState } from "./state.js";
import { createRecurrencePlot } from "./recurrence-plot.js";
import { createSamplesPanel } from "./samples-panel.js";
import { createLog2Panel } from "./log2-panel.js";
import { createChromTrack } from "./chrom-track.js";
import { loadCohortView } from "./cohort-view.js";
import { startNav } from "../../shared/nav.js";
import {
  APP_ROOT, coverageColumn, filterToText, hashWithCohortText, joinCohortText, loadCohort,
  makeRuleText, splitCohortText,
} from "../../shared/cohort.js";
import { renderCohortBanner } from "../../shared/cohort-banner.js";
import { renderFilterStrip } from "../../shared/filter-strip.js";
import { cnRuleArgs, useManifest } from "./selection.js";


// ─────────────────────────────────────────────────────────────────
//  1. Page elements
// ─────────────────────────────────────────────────────────────────
const el = {
  nav: document.querySelector("#app-nav"),
  cohortBanner: document.querySelector("#cohort-banner"),
  filterStrip: document.querySelector("#filter-strip"),
  cohort: document.querySelector("#cohort-name"),
  badge: document.querySelector("#synthetic-badge"),
  callerField: document.querySelector("#caller-field"),
  caller: document.querySelector("#caller"),
  back: document.querySelector("#back"),
  reset: document.querySelector("#reset-zoom"),
  headline: document.querySelector("#headline"),
  chart: document.querySelector("#chart"),
  track: document.querySelector("#track"),
  readout: document.querySelector("#readout"),
  denominator: document.querySelector("#denominator"),
  tableBody: document.querySelector("#peaks tbody"),
  tableCaption: document.querySelector("#peaks caption"),
  error: document.querySelector("#error"),
  samplesHeader: document.querySelector("#samples-header"),
  samples: document.querySelector("#samples"),
  samplesReadout: document.querySelector("#samples-readout"),
  evidenceHeader: document.querySelector("#evidence-header"),
  evidence: document.querySelector("#evidence"),
  evidenceReadout: document.querySelector("#evidence-readout"),
  annotationSource: document.querySelector("#annotation-source"),
};

// 0.183 → "18%". A cohort with no profiled samples gives 0/0 = NaN → "–"
const pct = (fraction) => Number.isFinite(fraction) ? `${Math.round(fraction * 100)}%` : "–";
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
  // ── 2a'. The sidebar (shared with every page). render() tells it
  //         about cohort changes, so its links keep the cohort.
  const nav = startNav(el.nav, "cn");

  // ── 2a. Load the manifest (callers, chromosomes) ───────────────
  const manifest = await loadManifest(manifestUrl());
  // CN selections ("@cn:…" rules) are evaluated against THIS page's
  // data, even when it came from ?data= (see selection.js §2)
  useManifest(manifest);

  el.cohort.textContent = manifest.cohort;
  el.badge.hidden = !manifest.synthetic;

  // ── 2b. Fill the caller dropdown ───────────────────────────────
  for (const caller of manifest.callers) {
    el.caller.add(new Option(`${caller.label} (${caller.n_profiled} samples)`, caller.id));
  }
  // Only show the caller choice when there IS a choice
  el.callerField.hidden = manifest.callers.length < 2;

  // (No chromosome dropdown: you open a chromosome by clicking its name
  //  on the plot's x-axis, or a row of the table view, which also works
  //  from the keyboard with Enter.)

  // ── 2c. The store, starting from whatever the URL says ─────────
  const store = createStore(hashToState(location.hash, manifest));

  // ── 2d. The panels. They ask for changes; they never make them. ─
  //
  //   onWindow  a ZOOM: you let go of a new or resized range on the track.
  //             The plot animates there, and it's a Back step ("push").
  //   onPan     a SCROLL: you're sliding the track's overview box, or
  //             dragging the samples or log2 panel sideways. Every
  //             movement updates the window at once ("replace": no
  //             animation, no Back step per pixel). The samples list
  //             waits for "end", so its rows don't reshuffle while you drag.
  let panning = false;
  const onPan = (domain, phase) => {
    panning = phase === "move";
    store.set({ domain }, "replace");
  };

  // Hover anywhere → the same dashed line in every panel (hover-guide.js).
  // `bp` is a genome position, or null when the pointer leaves a panel.
  // (The panels are created just below; this only runs on a hover.)
  const onHover = (bp) => {
    for (const panel of [plot, track, samplesPanel, log2Panel]) panel.showGuide(bp);
  };

  const samplesPanel = createSamplesPanel(el.samples, el.samplesReadout, {
    onPick: (sample) => store.set({ sample }),
    onPan,
    onHover,
  });
  const log2Panel = createLog2Panel(el.evidence, el.evidenceReadout, { onPan, onHover });
  // The track shares the cohort plot's side table (gene / band on hover)
  const track = createChromTrack(el.track, el.readout, {
    onWindow: (domain, how) => store.set({ domain }, how),
    onPan,
    onHover,
    onReadoutIdle: () => plot.showIdleReadout(),
  });

  const plot = createRecurrencePlot(el.chart, el.readout, {
    onChooseChrom: (chrom) => openChrom(chrom),
    onHover,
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
    // a help pop-up is open: the browser closes it on Esc; don't also step back
    if (document.querySelector(".help:popover-open")) return;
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
  //   "replace" just updates the address (sliding the overview box, ↑/↓)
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
  //     no   sliding the overview box ("replace": it follows your hand),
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

    // ── The cohort: which samples count (cohort-view.js) ─────────
    //    No cohort in the URL → the precomputed file, as always.
    //    A cohort → recurrence recomputed from its samples' calls,
    //    and N = the cohort's profiled samples for this caller.
    const view = await loadCohortView(manifest, state.caller, state.cohort);
    const { profiled, failed } = view.counts[state.caller];

    const data = {
      manifest,
      view,
      recurrence: view.recurrence,
      nProfiled: profiled,
      nFailed: failed,
      // Fixed for this caller and cohort, whatever the zoom (see recurrence-plot.js)
      yMax: profiled ? niceCeil(cohortMaxFraction(view.recurrence, profiled)) : 0.05,
    };

    renderCohort(state, view);
    renderTrack(state);                  // before the plot, so its first frame lands on the track
    plot.update(state, data, { animate });
    renderControls(state);
    renderText(state, caller, data);
    await renderSamples(state, caller, data);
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
  //   The list is recomputed when the WINDOW changes: for a zoom, at the
  //   START of the plot's animation, so the rows slide while the plot
  //   zooms; for a scroll (sliding the overview box), once you let go.
  //   While you slide, the existing rows' bars still move with the plot.
  //
  //   A sanity check, as before, but for a window: the plot's highest
  //   step in the window counts samples covering ONE position, so it can
  //   never be more than the samples with a call ANYWHERE in the window.
  // ─────────────────────────────────────────────────────────────
  let shownSamplesKey = null;
  let shownMembers = [];          // the list on screen (for ↑ / ↓)

  async function renderSamples(state, caller, data) {
    if (panning) return;                                        // update when the slide ends
    if (!state.chrom) {
      shownSamplesKey = null;
      shownMembers = [];
      samplesPanel.setData(null);
      el.samplesHeader.innerHTML = "";
      return;
    }
    const [lo, hi] = state.domain;
    const key = `${state.caller}|${state.cohort}|${state.chrom}|${lo}|${hi}|${state.show}|${el.samples.clientWidth}`;
    if (key === shownSamplesKey) return;                        // nothing new
    shownSamplesKey = key;

    const chromInfo = manifest.chromosomes.find((c) => c.chrom === state.chrom);
    const calls = await data.view.callsFor(state.chrom);       // only the cohort's samples
    if (key !== shownSamplesKey) return;                        // the window moved on meanwhile

    const directions = state.show === "both" ? ["loss", "gain"] : [state.show];
    const members = membersInWindow(calls, lo, hi, directions);
    shownMembers = members;

    // ── How many in each direction, and the plot's peak in the window ─
    const cols = data.recurrence.chromosomes[state.chrom];
    const n = data.nProfiled;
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

    // ── "Use these samples": this list, as a cohort selection ──────
    //    A rule for the window, the Both/Losses/Gains choice and the
    //    caller (cn-portal/js/selection.js). Added to the cohort, it
    //    narrows every page, this one included. Already in the cohort
    //    (or nobody listed): the button says so and does nothing.
    const { fieldText, ruleTexts } = splitCohortText(data.view.cohortText);
    const ruleText = makeRuleText("cn", cnRuleArgs({
      caller: state.caller, direction: state.show, chrom: state.chrom, start: lo, end: hi,
    }));
    const inUse = ruleTexts.includes(ruleText);
    const useLabel = inUse ? "✓ In the cohort" : "Use these samples";
    const useTitle = inUse
      ? "These samples are already a selection in the cohort (see the banner above)"
      : "Make these samples the cohort, on every page. Remove it from the banner to undo.";

    // ── The header: the counts, the filter, the legend ─────────────
    const button = (value, label) =>
      `<button type="button" data-show="${value}" aria-pressed="${state.show === value}">${label}</button>`;
    el.samplesHeader.innerHTML = `
      <b>${members.length}/${n} samples</b> (${pct(members.length / n)}) have a call in
      <b>${state.chrom}:${mbRange(lo, hi)}</b>: ${parts.join(", ")}
      <span class="show-filter" role="group" aria-label="Which calls to list">
        ${button("both", "Both")}${button("loss", "Losses")}${button("gain", "Gains")}
      </span>
      <button type="button" class="use-samples" data-use aria-label="${useLabel}" title="${useTitle}"
        ${inUse || members.length === 0 ? "disabled" : ""}>${useLabel}</button>
      ${mismatch ? `<div class="error">The plot shows more samples at one position than are listed. Please report this.</div>` : ""}
      <div class="muted small">
        <span class="swatch loss"></span>loss <span class="swatch gain"></span>gain
        <span class="swatch hollow"></span>filtered</div>`;
    for (const b of el.samplesHeader.querySelectorAll("[data-show]")) {
      b.addEventListener("click", () => store.set({ show: b.dataset.show }));
    }
    el.samplesHeader.querySelector("[data-use]").addEventListener("click", () => {
      store.set({ cohort: joinCohortText(fieldText, [...ruleTexts, ruleText]), sample: null });
    });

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
          <span class="line-key"></span>segments
          <span class="swatch gain"></span><span class="swatch loss"></span>calls
          <span class="swatch hollow"></span>filtered
          ▲▼ off the scale</div>`;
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
  // ── The "Filtered view" banner, the caller dropdown's counts, the sidebar ─
  //
  //    FILTERED VIEW  146 of 500 samples                      Clear all
  //    [ classification: Subtype B × ] [ tissue: primary × ]
  //    Copy number counts 117 of 494 CNVkit-profiled samples.  Change cohort →
  //
  //    Removing a part (or Clear all) is a cohort change like any other:
  //    it goes through the store, so it's one Back step. The open sample
  //    is closed, since it may not be in the new cohort. Removing a
  //    field keeps the selections (ruleTexts left out); removing a
  //    selection passes the ones that remain.
  function renderCohort(state, view) {
    // the sidebar's links carry the cohort (or none)
    nav.setCohort(view.cohortText);

    // the dropdown says how many samples each caller has IN THIS COHORT
    for (const option of el.caller.options) {
      const caller = manifest.callers.find((c) => c.id === option.value);
      option.textContent = `${caller.label} (${view.counts[caller.id].profiled} samples)`;
    }

    // what THIS page's numbers are out of: the caller's profiled samples
    const caller = manifest.callers.find((c) => c.id === state.caller);
    const n = view.counts[state.caller].profiled;

    // "Change cohort →": back to the home page with the same cohort
    const home = new URL("index.html", APP_ROOT);
    home.hash = hashWithCohortText("", view.cohortText);

    //    With no cohort in the URL, loadCohortView never reads
    //    cohort.json, so the view has no filter: say so ({}), which
    //    hides the banner.
    const currentRules = splitCohortText(view.cohortText).ruleTexts;
    renderCohortBanner(el.cohortBanner, {
      cohort: view.cohort,
      filter: view.filtered ? view.filter : {},
      rules: view.rules ?? [],
      nSamples: view.nSamples,
      nTotal: view.nTotal,
      note: `Copy number counts ${n} of ${caller.n_profiled} ${caller.label}-profiled samples.`,
      changeHref: home,
      onChange: (next, ruleTexts = currentRules) => store.set({
        cohort: joinCohortText(filterToText(next, view.cohort), ruleTexts),
        sample: null,
      }),
    });

    renderStrip(state, view, home, currentRules).catch((error) =>
      console.warn("CN page: couldn't draw the filter strip.", error));
  }

  // ── The pinned filters (shared/filter-strip.js) ────────────────
  //    The chips count the samples THIS caller profiled, so "Subtype A
  //    185" is what the plot would use. With no cohort in the URL the
  //    view has no cohort.json, so load it here (it's already cached
  //    by the sidebar).
  async function renderStrip(state, view, home, currentRules) {
    const cohort = view.cohort ?? await loadCohort();
    const status = cohort.samples[coverageColumn("cn", state.caller)] ?? [];
    const within = status.flatMap((s, i) => (s === "profiled" ? [i] : []));

    renderFilterStrip(el.filterStrip, {
      cohort,
      filter: view.filtered ? view.filter : {},
      within,
      homeHref: home,
      onChange: (next) => store.set({
        cohort: joinCohortText(filterToText(next, cohort), currentRules),
        sample: null,
      }),
    });
  }

  function renderControls(state) {
    el.caller.value = state.caller;
    el.back.hidden = state.chrom === null;
    el.reset.hidden = state.chrom === null;
  }

  function renderText(state, caller, data) {
    const n = data.nProfiled;
    const peaks = chromosomePeaks(data.recurrence, manifest.chromosomes);

    // ── 3a. The headline: the one sentence a reader should take away ─
    if (n === 0) {
      el.headline.innerHTML = `No samples in this cohort were profiled by ${caller.label}.`;
    } else if (state.chrom === null) {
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
      `Percentages are out of <b>${n}</b> samples ` +
      (data.view.filtered ? "<b>in this cohort</b> " : "") +
      `that ${caller.label} profiled successfully` +
      (data.nFailed ? ` (${data.nFailed} failed and aren't counted)` : "") +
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

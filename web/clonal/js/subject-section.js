// ═════════════════════════════════════════════════════════════════
//  subject-section.js · "Clonal evolution", and the scatter section below it
// ═════════════════════════════════════════════════════════════════
//
//  Pick a subject (or click one in the gene panel) → its tree and fish
//  plot (subject-view.js), a headline, a readout for the hovered clone,
//  and a note saying what couldn't be drawn. Under them, every
//  mutation's CCF as a scatter (ccf-scatter.js), loaded per subject.
//
//  ONE CLONE, PICKED OUT EVERYWHERE: hover it in the tree, the fish or
//  (as a dot) the scatter, and all three fade the other clones.
//
//  WHERE THE PIECES COME FROM
//    tree, CCFs     trees.json             (genvisnx-clonal)
//    genes          mutations.json         (protein-changing only)
//    day            cohort.json → `day`    (your cohort.csv column)
//    sample order   cohort.json's row order, when there's no day
//    every mutation ccf/<subject>.json + .bin  (genvisnx-clonal, from
//                   PyClone-VI's input: each mutation's own CCF)
//
//  USE IT (main.js)
//      const section = createSubjectSection({ picker, view, readout, headline, note, onPick,
//                                             scatter: { view, subject, x, y, caption, note, onPair } });
//      section.render({ subject, loaded, cohort, inCohort, pair: { x, y } })
// ═════════════════════════════════════════════════════════════════

import { MAX_DOTS, choosePair, cloneSummary, dotsToDraw, hasCcf, parseCcf } from "./ccf-data.js";
import { createCcfScatter } from "./ccf-scatter.js";
import { createClonePanel } from "./clone-panel.js";
import { biggestChanges, ccfBasis, cloneLabels, fishOrder, samplesWithDays } from "./clonal-data.js";
import { fishLayout } from "./fish-layout.js";
import { placeText } from "./gene-panel.js";
import { N_COLOURS, createSubjectView } from "./subject-view.js";
import { capital, formatCount, make, plural, reducedMotion } from "../../shared/dom.js";

const pct = (v) => (v === null || v === undefined ? "–" : `${Math.round(100 * v)}%`);


// ─────────────────────────────────────────────────────────────────
//  Fade an element in: its new content appears softly, not at once
// ─────────────────────────────────────────────────────────────────
//  element.animate is the browser's own animation (the Web Animations
//  API): from 35% see-through to solid over `ms`, then it's gone and
//  nothing is left behind. Skipped for anyone who asked for less motion.
function fadeIn(element, ms) {
  if (reducedMotion()) return;
  element.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: ms, easing: "ease-out" });
}


// ─────────────────────────────────────────────────────────────────
//  The section
// ─────────────────────────────────────────────────────────────────
export function createSubjectSection({ picker, view, readout, headline, note, onPick, scatter: dots }) {
  let current = null;                                    // { subject, tree, fish, rows, labels, samples, basis, inCohort }

  // ── the LOCKED clone: clicked in the tree or fish ───────────────
  //    It stays picked out in the tree, fish, scatter and readout, as if
  //    always hovered; a hover elsewhere shows another clone only for a
  //    moment. Root (or the same clone) unlocks. Kept for the subject:
  //    choosing new samples redraws everything, and the lock stays.
  let locked = null;
  let lockedSubject = null;
  let drawnSubject = null;                               // the subject the tree and fish show

  function setLock(clone) {
    locked = clone;
    subjectView.lock(clone);
    scatter.lock(clone);
    panel.show(clone, clone);
    showClone(null);                                     // the readout: the locked clone, or the summary
    showDot(null);                                       // the caption says how to unlock
  }

  // hovering a clone (tree or fish) fills the readout and fades the
  // scatter; moving off goes back to the locked clone (null if none)
  const subjectView = createSubjectView(view, {
    onHover: (clone) => {
      showClone(clone);
      scatter.focus(clone);
      panel.show(clone ?? locked, locked);
    },
    onSelect: (clone) => setLock(clone),
  });
  // hovering a dot picks its clone out in the tree and fish, but NOT the
  // readout: that's for hovering the tree or fish themselves (subject-view.js)
  const scatter = createCcfScatter(dots.view, { onHover: (k) => showDot(k) });

  // the panel beside the scatter: each clone in numbers (clone-panel.js).
  // A row works like the clone in the tree: hover picks it out (not the
  // readout, which would make the page above jump), click locks it, and
  // clicking the locked row again unlocks. The hovered dot's line now
  // sits at the top of the panel.
  const panel = createClonePanel(dots.panel, {
    onHover: (clone) => {
      subjectView.pick(clone);
      scatter.focus(clone);
      panel.show(clone ?? locked, locked);
    },
    onSelect: (clone) => setLock(clone === locked ? null : clone),
  });
  dots.caption = panel.caption;
  // Choosing, for one axis, the sample the OTHER axis shows swaps them:
  // the dots then mirror across the diagonal (and the address never
  // names one sample twice). `shownPair` is the pair drawn last.
  for (const [box, key, other] of [[dots.x, "x", "y"], [dots.y, "y", "x"]]) {
    box.addEventListener("change", () => {
      const pair = { x: dots.x.value, y: dots.y.value };
      if (pair[key] === pair[other] && shownPair) pair[other] = shownPair[key];
      dots.onPair(pair);
    });
  }

  picker.addEventListener("change", () => onPick(picker.value || null));

  // ── draw (or clear) one subject ─────────────────────────────────
  function render({ subject, loaded, cohort, inCohort, pair = {} }) {
    renderPicker(subject, loaded.manifest.subjects, inCohort);
    const tree = subject && loaded.trees[subject];
    if (!tree) {
      current = null;
      drawnSubject = null;
      locked = null;
      lockedSubject = null;
      subjectView.lock(null);
      scatter.lock(null);
      subjectView.update(null);
      renderScatter(null);
      headline.textContent = subject
        ? `${subject} has no PhyClone tree.`
        : "Choose a subject, or click one in a gene's list above.";
      note.textContent = "";
      showClone(null);
      return;
    }

    const samples = samplesWithDays(loaded.manifest.subjects[subject], cohort);
    const fish = fishLayout(tree, samples);
    const rows = loaded.mutations.filter((r) => r.subject === subject);
    const labels = cloneLabels(rows);
    //  what the CCFs are a share of: cancer cells, or all cells (clonal-data.js)
    const basis = ccfBasis(loaded.manifest.ccf?.purity?.[subject]);
    current = { subject, tree, fish, rows, labels, samples, basis, inCohort: inCohort.includes(subject) };

    // a new subject: nothing locked (its clones aren't the last one's)
    if (subject !== lockedSubject) {
      locked = null;
      lockedSubject = subject;
      subjectView.lock(null);
      scatter.lock(null);
    }

    subjectView.update({ fish, labels });
    if (subject !== drawnSubject) fadeIn(view, 300);      // a new subject eases in (not a new pair)
    drawnSubject = subject;
    renderHeadline();
    renderNote(rows);
    showClone(null);
    renderScatter({ subject, loaded, pair });
  }


  // ═══════════════════════════════════════════════════════════════
  //  Every mutation's CCF: the scatter under the fish
  // ═══════════════════════════════════════════════════════════════
  //
  //  The files are loaded the first time a subject is opened, and kept
  //  (cache), so going back to a subject, or changing the pair, is
  //  instant. A ticket stops a slow load drawing over a newer subject.
  // ───────────────────────────────────────────────────────────────
  const cache = new Map();                               // subject → Promise<data | null>
  let ccf = null;                                        // the drawn subject's parsed files
  let scatterTicket = 0;
  let shownPair = null;                                  // { x, y }: the samples drawn last

  function loadCcf(subject, loaded) {
    const file = loaded.manifest.ccf?.files?.[subject];
    if (!file) return Promise.resolve(null);
    if (!cache.has(subject)) {
      // two files per subject: <base>.json (the index) and <base>.bin (the numbers)
      const base = new URL(file, loaded.base);
      const fetchOrThrow = (url, read) => fetch(url).then((r) => {
        if (!r.ok) throw new Error(`${url} wasn't found`);
        return read(r);
      });
      cache.set(subject, Promise.all([
        fetchOrThrow(`${base}.json`, (r) => r.json()),
        fetchOrThrow(`${base}.bin`, (r) => r.arrayBuffer()),
      ]).then(([index, buffer]) => parseCcf(index, buffer)));
    }
    return cache.get(subject);
  }

  async function renderScatter(args) {
    const ticket = ++scatterTicket;
    if (!args) {
      ccf = null;
      scatter.update(null);
      panel.update(null);
      dots.subject.textContent = "Choose a subject in Clonal evolution, above.";
      dots.caption.textContent = "";
      dots.note.textContent = "";
      fillPairBoxes([], {});
      return;
    }
    const { subject, loaded, pair } = args;
    dots.subject.textContent = `${subject}: each mutation's own CCF, coloured by its clone in the tree above.`;
    dots.note.textContent = "Loading every mutation's CCF…";

    let data;
    try {
      data = await loadCcf(subject, loaded);
    } catch (error) {
      if (ticket !== scatterTicket) return;
      scatter.update(null);
      panel.update(null);
      dots.note.textContent = `Couldn't load ${subject}'s CCF file: ${error.message}`;
      return;
    }
    if (ticket !== scatterTicket) return;               // another subject was chosen meanwhile
    ccf = data;
    if (!data) {
      scatter.update(null);
      panel.update(null);
      fillPairBoxes([], {});
      dots.caption.textContent = "";
      dots.note.textContent = `No scatter for ${subject}: genvisnx-clonal had no PyClone-VI input file for it `
        + "(the clonal manifest's input column).";
      return;
    }

    // ── which samples, which dots ───────────────────────────────
    const order = fishOrder(current.fish);
    const chosen = choosePair(order, pair);
    fillPairBoxes(order, chosen);
    const drawn = dotsToDraw(data);
    const colour = Object.fromEntries(current.fish.clones.map((c) => [c.clone, c.order]));
    scatter.update({ data, x: chosen.x, y: chosen.y, order: colour, dots: drawn });
    //  the panel: each clone's middle CCF and middle half, in the tree's order
    const clones = current.fish.clones.map((c) => c.clone);
    panel.update({ rows: cloneSummary(data, drawn, chosen.x, chosen.y, clones), x: chosen.x, y: chosen.y, order: colour });
    panel.show(locked, locked);
    shownPair = chosen;
    showDot(null);

    // ── the note: what the dots are, and what's missing ─────────
    dots.note.textContent = scatterNote(data, drawn, chosen);
  }

  // ── the two sample boxes, in the fish's order ───────────────────
  function fillPairBoxes(order, chosen) {
    for (const [box, key] of [[dots.x, "x"], [dots.y, "y"]]) {
      box.replaceChildren(...order.map(({ sample, day }) => {
        const option = make("option", null, day === null ? sample : `${sample} (day ${day})`);
        option.value = sample;
        return option;
      }));
      box.value = chosen[key] ?? "";
      box.disabled = !chosen[key];
    }
  }

  // ── a hovered dot: its clone everywhere, and a line about it ────
  function showDot(k) {
    if (!ccf || k === null || k === undefined) {
      if (dots.caption.dataset.k) {
        subjectView.pick(null);
        scatter.focus(null);
        panel.show(locked, locked);
      }
      delete dots.caption.dataset.k;
      dots.caption.textContent = !ccf ? ""
        : locked !== null
          ? `Clone ${locked} is locked: hover one of its dots for its mutation. Click root in the tree (or its row below) to show every clone.`
          : "Hover a dot for its mutation. Hover a clone (in the tree, or below) to pick out its dots; click it to lock them.";
      return;
    }
    dots.caption.dataset.k = k;
    const clone = ccf.clone[k];
    subjectView.pick(clone === "-1" ? null : clone);
    scatter.focus(clone);
    panel.show(clone, locked);
    //  "S431 84.4%" (to 0.1%, or whole percents from an older file)
    const value = (sample) => {
      const v = ccf.ccf(sample)[k];
      return `${sample} ${hasCcf(v) ? `${(100 * v).toFixed(ccf.precise ? 1 : 0)}%` : "–"}`;
    };
    const pair = [dots.x.value, dots.y.value].filter((s, i) => s && (i === 0 || !dots.y.disabled));
    dots.caption.replaceChildren(
      make("strong", null, ccf.gene[k] ?? "no gene"), " ",
      make("span", "muted", ccf.ids[k]), ` · ${clone === "-1" ? "outlier (not placed)" : `clone ${clone}`} · `,
      pair.map(value).join(" · "),
    );
  }

  // ── the picker: the cohort's subjects, most samples first ───────
  function renderPicker(subject, subjects, inCohort) {
    const ids = [...inCohort];
    if (subject && subjects[subject] && !ids.includes(subject)) ids.push(subject);   // keep the chosen one
    ids.sort((a, b) => subjects[b].length - subjects[a].length || (a < b ? -1 : 1));

    const options = [make("option", null, `Choose one of ${plural(inCohort.length, "subject")}…`)];
    options[0].value = "";
    for (const id of ids) {
      const option = make("option", null, `${id} (${plural(subjects[id].length, "sample")})`);
      option.value = id;
      options.push(option);
    }
    picker.replaceChildren(...options);
    picker.value = subject && subjects[subject] ? subject : "";
  }

  // ── the sentence to take away ───────────────────────────────────
  function renderHeadline() {
    const { subject, fish, labels, basis } = current;
    const named = (clone) => `clone ${clone}${labels[clone] ? ` (<i>${labels[clone]}</i>)` : ""}`;
    const real = fish.columns.slice(1);
    const founders = fish.clones.filter((c) => c.parent === "root");

    if (real.length === 1) {
      // one sample, or several of which only one has a day
      const why = fish.notPlaced.length
        ? `only one sample has a day (${fish.notPlaced.join(", ")} has none)`
        : "one sample";
      headline.innerHTML = `<strong>${subject}</strong>: ${why}, so no change over time to show. `
        + `${founders.length > 1 ? "Its founders are" : "Its founder is"} ${founders.map((c) => `${named(c.clone)} in ${pct(c.ccf[1])}`).join(" and ")} ${basis.of}.`;
      return;
    }
    // ── the subclone that grew most, and the one that shrank most ──
    const { rise, fall } = biggestChanges(fish);
    const moved = (c, verb) => `${named(c.clone)} ${verb} from ${pct(c.from)} to ${pct(c.to)}`;
    const span = fish.evenlySpaced ? `${real.length} samples` : `${real.length} samples, day ${real[0].day} to ${real.at(-1).day}`;
    let story = " No subclone changes by more than 5 points.";
    if (rise && fall) story = ` ${capital(moved(rise, "grows"))}, while ${moved(fall, "shrinks")} ${basis.of}.`;
    else if (rise) story = ` ${capital(moved(rise, "grows"))} ${basis.of}.`;
    else if (fall) story = ` ${capital(moved(fall, "shrinks"))} ${basis.of}.`;
    headline.innerHTML = `<strong>${subject}</strong>: ${plural(fish.clones.length, "clone")} over ${span}.${story}`;
  }

  // ── what isn't drawn, and why ───────────────────────────────────
  function renderNote(rows) {
    const { fish, subject } = current;
    const outliers = rows.filter((r) => r.clone === "-1").length;
    note.textContent = [
      current.basis.note,
      // (with one sample there's nothing to space)
      fish.evenlySpaced && fish.columns.length > 2
        ? "cohort.csv has no day for these samples, so they're evenly spaced in sheet order." : "",
      fish.notPlaced.length ? `No day, so not placed: ${fish.notPlaced.join(", ")}.` : "",
      fish.columns.slice(1).some((c) => c.samples.length > 1) ? "Samples on the same day are drawn at the mean of their CCFs." : "",
      fish.founders > 1 ? `${fish.founders} founding clones: no clone is in every cancer cell.` : "",
      fish.fitted.length ? `PhyClone's rounding made clones overfill their parent in ${plural(fish.fitted.length, "place")}; drawn shrunk to fit.` : "",
      outliers ? `${plural(outliers, "mutation")} PhyClone couldn't place (clone −1) aren't drawn.` : "",
      fish.clones.length > N_COLOURS ? `More than ${N_COLOURS} clones: colours repeat, lighter.` : "",
      current.inCohort ? "" : `${subject} isn't in the current cohort.`,
    ].filter(Boolean).join(" ");
  }

  // ── the readout: the hovered clone, or the subject's summary ────
  //  null = nothing hovered: the locked clone if there is one
  function showClone(hovered) {
    const clone = hovered ?? locked;
    // what the readout is about to show; a change fades it in (not on
    // every call: hovering along one band calls this again and again)
    const showing = `${current?.subject ?? ""}|${clone ?? ""}`;
    if (readout.dataset.showing !== showing) {
      readout.dataset.showing = showing;
      fadeIn(readout, 180);
    }
    if (!current) {
      readout.classList.remove("active");
      readout.replaceChildren(make("div", "readout-title muted", "No subject chosen"));
      return;
    }
    const { fish, samples } = current;
    const info = fish.clones.find((c) => c.clone === clone);
    if (!info) {
      readout.classList.remove("active");
      readout.replaceChildren(
        make("div", "readout-title", current.subject),
        make("p", "readout-line", `${plural(fish.clones.length, "clone")} · ${plural(samples.length, "sample")}`),
        make("p", "readout-note", "Hover a clone, in the tree or the fish. Click it to lock it."),
      );
      return;
    }

    // ── the clone, where it sits, its size in each sample ─────────
    const title = make("div", "readout-title", "");
    title.append(make("span", `swatch clone-${info.order % N_COLOURS}`), `Clone ${clone}`);
    if (clone === locked) title.append(make("span", "readout-locked", "locked · click root to unlock"));
    const parts = [title, make("p", "readout-line", placeText(Object.fromEntries(fish.clones.map((c) => [c.clone, c.parent])), clone))];

    // ── one row per sample, in the fish's order (left to right) ──
    //    #     the fish's column (same-day samples share one)
    //    When  the day, or "order only" when cohort.csv has no days,
    //          or "no day" for a sample the fish couldn't place (last)
    const table = make("table", "clone-samples");
    const head = make("tr");
    for (const label of ["#", "Sample", "When", "CCF"]) head.append(make("th", label === "CCF" ? "num" : null, label));
    const thead = make("thead");
    thead.append(head);

    const body = make("tbody");
    for (const { sample, column, day, placed } of fishOrder(fish)) {
      const tr = make("tr", placed ? null : "not-placed");
      const th = make("th", null, sample);
      th.scope = "row";
      const when = !placed ? "no day" : day === null ? "order only" : `day ${day}`;
      // each sample's own CCF (the fish draws same-day samples at their mean)
      const ccf = current.tree.ccf[sample]?.[clone] ?? null;
      tr.append(make("td", "muted", column ?? "–"), th, make("td", "muted", when), make("td", "num", pct(ccf)));
      body.append(tr);
    }
    table.append(thead, body);
    parts.push(table);

    // ── no gene list here ─────────────────────────────────────────
    //    The clone's mutated genes used to be listed below the table,
    //    but a big clone has dozens and the readout grew too long to
    //    read. The tree's label still names the first gene ("TET2 +4"),
    //    and the scatter below names each gene mutation on hover.
    readout.replaceChildren(...parts);
    readout.classList.add("active");
  }

  return { render };
}

// ─────────────────────────────────────────────────────────────────
//  The note under the CCF scatter
// ─────────────────────────────────────────────────────────────────
//  A few sentences, each only when it applies:
//    1. what a dot is, and which purity its CCF assumed
//    2. "Showing 5,000 of 12,000", if the dots were thinned
//    3. how many have no reads in the chosen sample(s), so aren't drawn
//    4. how to read it: the diagonal (two samples) or strips (one)
//    5. how to zoom
//    6. a warning if the file is an old, whole-percent one
//
//  data     the subject's CCF file (parseCcf)
//  drawn    the indexes of the dots drawn (dotsToDraw)
//  chosen   { x, y }: the samples on each axis (y is null for one)
function scatterNote(data, drawn, chosen) {
  // count the drawn mutations missing a CCF on either axis
  const cx = data.ccf(chosen.x);
  const cy = chosen.y ? data.ccf(chosen.y) : null;
  let missing = 0;
  for (const k of drawn) if (!hasCcf(cx[k]) || (cy && !hasCcf(cy[k]))) missing++;

  const purityWords = data.purity === "input"
    ? " and the input's purity."
    : ", taking purity as 1 (as PyClone-VI did: the input has no tumour_content).";

  return [
    `${plural(data.n, "mutation")} PhyClone placed in a clone (or called an outlier), each at its own CCF, `
      + "worked out from its reads and copy number in PyClone-VI's input" + purityWords,
    drawn.length < data.n
      ? `Showing ${formatCount(drawn.length)} of ${formatCount(data.n)}: an even share of each clone, `
        + `and every gene mutation (more than ${formatCount(MAX_DOTS)} would be slow to draw).`
      : "",
    missing
      ? `${plural(missing, "mutation")} with no reads in ${chosen.y ? "one of these samples" : "this sample"} aren't drawn.`
      : "",
    chosen.y ? "On the dashed line, a mutation has the same CCF in both samples." : "One sample: each clone is a strip, CCF across.",
    "Drag across the plot to zoom in; double-click (or Reset zoom) to see all of it.",
    data.precise ? "" : "This subject's CCF file stores whole percents only (made by an older genvisnx-clonal), "
      + "so dots sit on a 1% grid: run genvisnx-clonal again for exact positions.",
  ].filter(Boolean).join(" ");
}

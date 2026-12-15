// ═════════════════════════════════════════════════════════════════
//  main.js · The Clonal architecture page: wiring
// ═════════════════════════════════════════════════════════════════
//
//  READ THIS FILE FIRST.
//
//    clonal-data.js    mutations → a count per gene and status (pure, tested)
//    gene-bars.js      the diverging bars (D3)
//    gene-panel.js     a clicked gene's subjects, under the plot
//    subject-section.js  one subject: its tree + fish plot, and its CCF scatter
//      ├ fish-layout.js    where each clone's band goes (pure, tested)
//      └ subject-view.js   the tree and the fish (D3)
//
//  THE FLOW (on every address change)
//    the cohort's samples  →  its subjects (any sample in)  →  count each
//    gene  →  sort and trim  →  draw, and say what it shows
//
//  THE ADDRESS HOLDS EVERY SETTING (a default is left out)
//    #sort=clonal      order by clonal share  (left out = most subjects)
//    #min=5            genes in ≥ 5 subjects  (left out = 3)
//    #top=50           at most 50 genes       (left out = 30)
//    #gene=TET2        its subjects, listed under the plot (left out = none)
//    #subject=P005     that subject's tree and fish plot      (left out = none)
//    #x=S1&y=S2        the scatter's two samples (left out = first and last)
//    #cohort=…         the cohort, as on every page
// ═════════════════════════════════════════════════════════════════

import {
  SORTS, STATUSES, STATUS_LABELS, chooseRows, clonalShare, countGenes, subjectsInCohort,
} from "./clonal-data.js";
import { createGeneBars } from "./gene-bars.js";
import { renderGenePanel } from "./gene-panel.js";
import { createSubjectSection } from "./subject-section.js";
import { hashParam, setHashParams } from "../../shared/page-hash.js";
import { renderCohortBanner } from "../../shared/cohort-banner.js";
import {
  cohortTextFromHash, filterToText, hashWithCohortText, isFiltered,
  joinCohortText, loadCohort, rowsMatching, splitCohortText,
} from "../../shared/cohort.js";
import { formatCount, make, plural } from "../../shared/dom.js";
import { renderFilterStrip } from "../../shared/filter-strip.js";
import { startNav } from "../../shared/nav.js";
import { resolveCohortText } from "../../shared/selections.js";
import { STUDY, appUrl, studyFile } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. The page's parts, and the settings in the address
// ─────────────────────────────────────────────────────────────────
const el = Object.fromEntries([
  "app-nav", "cohort-banner", "filter-strip", "source", "sort", "min", "top", "legend",
  "headline", "chart", "readout", "note", "gene-panel",
  "subject-section", "subject-picker", "subject-headline", "subject-view", "subject-readout", "subject-note",
  "scatter-subject", "scatter-x", "scatter-y", "scatter-view", "scatter-panel", "scatter-note",
].map((id) => [id, document.getElementById(id)]));

const DEFAULTS = { sort: "subjects", min: 3, top: 30 };
const HEADLINE_MIN = 10;              // the headline compares genes in at least this many subjects

// A whole number ≥ 1 from the address, or the default
const countFromHash = (key) => {
  const n = Number(hashParam(key));
  return Number.isInteger(n) && n >= 1 ? n : DEFAULTS[key];
};
const settings = () => ({
  sort: hashParam("sort") in SORTS ? hashParam("sort") : DEFAULTS.sort,
  min: countFromHash("min"),
  top: countFromHash("top"),
});

// Back to the address; a default is left out (null)
const setSetting = (key, value) => setHashParams({ [key]: value === DEFAULTS[key] ? null : value });

const nav = startNav(el["app-nav"], "clonal");
const bars = createGeneBars(el.chart, {
  onHover: (row) => (row ? showGene(row) : showIdle()),
  // a second click on the same gene lets it go
  onSelect: (row) => setHashParams({ gene: row.gene === hashParam("gene") ? null : row.gene }),
});
const subjects = createSubjectSection({
  picker: el["subject-picker"],
  view: el["subject-view"],
  readout: el["subject-readout"],
  headline: el["subject-headline"],
  note: el["subject-note"],
  onPick: (subject) => setHashParams({ subject }),
  scatter: {
    view: el["scatter-view"],
    subject: el["scatter-subject"],
    x: el["scatter-x"],
    y: el["scatter-y"],
    panel: el["scatter-panel"],
    note: el["scatter-note"],
    onPair: ({ x, y }) => setHashParams({ x, y }),
  },
});
const percent = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");


// ─────────────────────────────────────────────────────────────────
//  2. Loading genvisnx-clonal's files (once)
// ─────────────────────────────────────────────────────────────────
//
//  manifest.json   subjects → their samples; what was left out
//  mutations.json  one row per subject × mutation with a gene
//  trees.json      each subject's tree: where a clone sits, for the panel
// ─────────────────────────────────────────────────────────────────
async function loadClonal() {
  const manifestUrl = studyFile("clonal");
  const response = await fetch(manifestUrl);
  if (!response.ok) {
    throw new Error(`This study has no clonal data (${manifestUrl.pathname} wasn't found). `
      + "Build it with genvisnx-clonal: see docs/branches/56-clonal-genes.md.");
  }
  const manifest = await response.json();
  if (manifest.format !== 1) throw new Error(`clonal/manifest.json is format ${manifest.format}; this page reads 1.`);
  if (manifest.statuses.join() !== STATUSES.join()) {
    throw new Error("clonal/manifest.json lists different statuses from this page. Rebuild it with genvisnx-clonal.");
  }
  const [mutations, trees] = await Promise.all(["mutations.json", "trees.json"].map(
    async (name) => (await fetch(new URL(name, manifestUrl))).json(),
  ));
  // base: where the per-subject ccf/ files are found from
  return { manifest, mutations, trees, base: manifestUrl };
}


// ─────────────────────────────────────────────────────────────────
//  3. Which samples: the cohort's, among those with a tree
// ─────────────────────────────────────────────────────────────────
//
//  The same shape as the other pages (sv/js/main.js §4). Returns
//    keep    a Set of the cohort's sample IDs, or null when no filter is on
//    view    what the banner and the filter strip need (null: no cohort.json)
// ─────────────────────────────────────────────────────────────────
async function cohortSamples(moduleSamples, cohortText) {
  let cohort;
  try {
    cohort = await loadCohort();
  } catch (error) {
    console.warn("Clonal: no cohort.json, so no cohort filter.", error);
    return { keep: null, view: null };
  }

  const { filter, rules, tidyText } = await resolveCohortText(cohort, cohortText);
  const inModule = new Set(moduleSamples);
  const within = cohort.samples.sample_id.flatMap((id, i) => (inModule.has(id) ? [i] : []));
  const view = {
    cohort, filter, rules, tidyText, within,
    filtered: isFiltered(filter),
    nTotal: cohort.samples.sample_id.length,
  };
  if (!view.filtered) return { keep: null, view: { ...view, nSamples: view.nTotal } };

  const keep = new Set(rowsMatching(cohort, filter).map((i) => cohort.samples.sample_id[i]));
  return { keep, view: { ...view, nSamples: keep.size } };
}


// ─────────────────────────────────────────────────────────────────
//  4. Drawing the page
// ─────────────────────────────────────────────────────────────────
let loaded = null;                    // { manifest, mutations, trees }
let now = null;                       // { rows, all, subjects, keep, selected }: what's drawn

//  Two quick clicks can overlap (the cohort is resolved asynchronously),
//  so each render takes a ticket; a stale one stops before drawing.
let latestRender = 0;

async function render({ animate = false } = {}) {
  if (!loaded) return;
  const ticket = ++latestRender;
  const { manifest, mutations } = loaded;

  // ── a. the cohort → its subjects (rule 1: any sample in) ────────
  const moduleSamples = Object.values(manifest.subjects).flat();
  const { keep, view } = await cohortSamples(moduleSamples, cohortTextFromHash(location.hash));
  if (ticket !== latestRender) return;
  const subjects = subjectsInCohort(manifest.subjects, keep);

  nav.setCohort(view?.tidyText ?? "");
  renderBanner(view, subjects.length);
  renderStrip(view);

  // ── b. count (rule 2: once per gene, earliest hit), sort, trim ──
  const { sort, min, top } = settings();
  const all = countGenes(mutations, subjects);
  const rows = chooseRows(all, { sort, minSubjects: min, limit: top });

  // the clicked gene: looked for in ALL genes, so it stays listed even
  // if "In ≥" or "Show" has taken its bar off the plot
  const selected = all.find((r) => r.gene === hashParam("gene")) ?? null;
  now = { rows, all, subjects, keep, selected, cohort: view?.cohort ?? null };

  // ── c. draw ─────────────────────────────────────────────────────
  renderControls();
  renderText();
  bars.update(rows, { animate, selected: selected?.gene });
  renderPanel();
  renderSubject();
  showIdle();
}

// ── Clonal evolution (one subject), then its scatter, at the bottom ─
let shownSubject = null;
function renderSubject() {
  const subject = hashParam("subject");
  const pair = { x: hashParam("x"), y: hashParam("y") };
  subjects.render({ subject, loaded, cohort: now.cohort, inCohort: now.subjects, pair });

  // a newly chosen subject: bring its section into view
  if (subject && subject !== shownSubject) {
    el["subject-section"].scrollIntoView({ behavior: "smooth", block: "start" });
  }
  shownSubject = subject;
}

// ── The clicked gene's subjects, under the plot ──────────────────
function renderPanel() {
  const row = now.selected;
  renderGenePanel(el["gene-panel"], row && {
    row,
    trees: loaded.trees,
    samplesOf: loaded.manifest.subjects,
    keep: now.keep,
    onClose: () => setHashParams({ gene: null }),
    onSubject: (subject) => setHashParams({ subject }),
  });
}


// ─────────────────────────────────────────────────────────────────
//  5. The cohort: banner and pinned filters (as on every page)
// ─────────────────────────────────────────────────────────────────
function changeCohort(view, nextFilter, ruleTexts = splitCohortText(view.tidyText).ruleTexts) {
  setHashParams({}, joinCohortText(filterToText(nextFilter, view.cohort), ruleTexts));
}

function homeHref(view) {
  const home = appUrl("index.html");
  home.hash = hashWithCohortText("", view?.tidyText ?? "");
  return home;
}

function renderStrip(view) {
  if (!view) {
    el["filter-strip"].hidden = true;
    return;
  }
  renderFilterStrip(el["filter-strip"], {
    cohort: view.cohort,
    filter: view.filter,
    within: view.within,
    homeHref: homeHref(view),
    onChange: (next) => changeCohort(view, next),
  });
}

function renderBanner(view, nSubjects) {
  if (!view?.filtered) {
    renderCohortBanner(el["cohort-banner"], { filter: {} });     // no filter: hidden
    return;
  }
  const nAll = Object.keys(loaded.manifest.subjects).length;
  renderCohortBanner(el["cohort-banner"], {
    cohort: view.cohort,
    filter: view.filter,
    rules: view.rules,
    nSamples: view.nSamples,
    nTotal: view.nTotal,
    note: `Clonal architecture: ${nSubjects} of ${plural(nAll, "subject")} with a PhyClone tree.`,
    changeHref: homeHref(view),
    onChange: (next, ruleTexts) => changeCohort(view, next, ruleTexts),
  });
}


// ─────────────────────────────────────────────────────────────────
//  6. The words: source, headline, note
// ─────────────────────────────────────────────────────────────────
//
//  The headline is the one sentence to take away: which gene, among
//  those on screen, is most often early, and which most often late.
// ─────────────────────────────────────────────────────────────────
function renderText() {
  const { rows, all, subjects } = now;
  const { manifest } = loaded;
  const nAll = Object.keys(manifest.subjects).length;
  el.source.textContent = `${plural(nAll, "subject")} with a PhyClone tree · ${STUDY}`
    + (manifest.synthetic ? " (made-up demo data)" : "");

  // ── The headline ────────────────────────────────────────────────
  const gene = (row) => `<strong><i>${row.gene}</i></strong>`;
  const share = (row) => `clonal in ${row.counts.clonal} of ${plural(row.n, "subject")} (${percent(row.counts.clonal, row.n)})`;
  if (!subjects.length) {
    el.headline.textContent = "No subject in the chosen cohort has a PhyClone tree.";
  } else if (!rows.length) {
    el.headline.textContent = `No gene is mutated in ${settings().min} or more of these subjects. Lower “In ≥”.`;
  } else if (rows.length === 1) {
    el.headline.innerHTML = `${gene(rows[0])} is ${share(rows[0])}.`;
  } else {
    // A share from 3 subjects can be 100% by chance, so compare the
    // commoner genes when there are at least two of them
    const common = rows.filter((r) => r.n >= HEADLINE_MIN);
    const pool = common.length >= 2 ? common : rows;
    const among = pool === common ? `Of the genes in ${HEADLINE_MIN} or more subjects` : "Of the genes shown";
    const byShare = [...pool].sort((a, b) => clonalShare(b) - clonalShare(a) || b.n - a.n);
    const [early, late] = [byShare[0], byShare.at(-1)];
    el.headline.innerHTML = `${among}, ${gene(early)} is most often hit early: ${share(early)}. `
      + `${gene(late)} is most often hit late: ${share(late)}.`;
  }

  // ── The note: who was counted, and what wasn't drawn ────────────
  const several = manifest.several_founders.filter((s) => subjects.includes(s)).length;
  const hidden = all.length - rows.length;
  const { no_gene: noGene, unfinished } = manifest.skipped;
  el.note.textContent = [
    `${plural(subjects.length, "subject")} with a tree in this cohort`
      + (several ? `, ${several} of them with several founding clones (the lighter bars)` : "") + ".",
    `${plural(rows.length, "gene")} shown`
      + (hidden ? ` of ${formatCount(all.length)}; the rest are below “In ≥” or past “Show”` : "") + ".",
    "Each subject counts once per gene, by its earliest mutation in it.",
    `Only protein-changing mutations have a gene; ${formatCount(noGene)} others shaped the trees but aren't on a bar.`,
    unfinished.length ? `Left out, not finished: ${unfinished.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
}


// ─────────────────────────────────────────────────────────────────
//  7. The readout: the gene under the pointer
// ─────────────────────────────────────────────────────────────────
//
//      TET2
//      45 subjects with a mutation in it
//      ■ Clonal                    30   67%
//      ■ One of several founders    2    4%
//      ■ Subclonal                 12   27%
//      ■ Outlier / lost             1    2%
//      4 subjects have two or more TET2 mutations: each counted once, by its earliest.
// ─────────────────────────────────────────────────────────────────
function showGene(row) {
  const parts = [
    make("div", "readout-title", ""),
    make("p", "readout-line", `${plural(row.n, "subject")} with a mutation in it`),
  ];
  parts[0].append(make("i", null, row.gene));

  const body = make("tbody");
  for (const status of STATUSES) {
    const tr = make("tr");
    const name = make("th", null, "");
    name.scope = "row";
    name.append(make("span", `swatch st-${status}`), STATUS_LABELS[status]);
    tr.append(name, make("td", "num", formatCount(row.counts[status])),
      make("td", "num share", percent(row.counts[status], row.n)));
    body.append(tr);
  }
  const table = make("table");
  table.append(body);
  parts.push(table);

  const twoHits = [...row.subjects.values()].filter((s) => s.rows.length > 1).length;
  if (twoHits) {
    parts.push(make("p", "readout-note",
      `${plural(twoHits, "subject")} ${twoHits === 1 ? "has" : "have"} two or more ${row.gene} mutations: `
      + "each counted once, by its earliest."));
  }
  el.readout.replaceChildren(...parts);
  el.readout.classList.add("active");
}

function showIdle() {
  // a clicked gene stays in the readout, with a way down to its list
  if (now?.selected) {
    showGene(now.selected);
    const jump = make("button", "link-button", `See its ${plural(now.selected.n, "subject")} ↓`);
    jump.type = "button";
    jump.addEventListener("click", () => el["gene-panel"].scrollIntoView({ behavior: "smooth", block: "start" }));
    el.readout.append(jump);
    return;
  }
  el.readout.classList.remove("active");
  el.readout.replaceChildren(
    make("div", "readout-title muted", "Hover a gene"),
    make("p", "readout-note", "Its subjects, by where its earliest mutation sits in their tree. Click a gene to list them."),
  );
}


// ─────────────────────────────────────────────────────────────────
//  8. The controls: they show the address, and change it
// ─────────────────────────────────────────────────────────────────
// ── built once: the sort buttons and the legend ──────────────────
for (const [id, label] of Object.entries(SORTS)) {
  const button = make("button", null, label);
  button.type = "button";
  button.dataset.sort = id;
  button.addEventListener("click", () => setSetting("sort", id));
  el.sort.append(button);
}
el.legend.append(...STATUSES.map((status) => {
  const item = make("span", null, "");
  item.append(make("span", `swatch st-${status}`), STATUS_LABELS[status]);
  return item;
}));

// ── a number box: Enter or leaving it sets the address ───────────
for (const key of ["min", "top"]) {
  el[key].addEventListener("change", () => {
    const n = Math.floor(Number(el[key].value));
    setSetting(key, n >= 1 ? n : DEFAULTS[key]);
  });
}

function renderControls() {
  const { sort, min, top } = settings();
  for (const button of el.sort.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.sort === sort));
  }
  if (document.activeElement !== el.min) el.min.value = min;
  if (document.activeElement !== el.top) el.top.value = top;
}


// ─────────────────────────────────────────────────────────────────
//  9. Start
// ─────────────────────────────────────────────────────────────────
showIdle();
window.addEventListener("hashchange", () => render({ animate: true }));

// Esc: let go of the clicked gene (but not while typing, or with the help open)
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !hashParam("gene")) return;
  if (event.target.closest?.("input, select, textarea")) return;
  if (document.querySelector(".help:popover-open")) return;
  setHashParams({ gene: null });
});

// redraw when the column changes width (the bars fill it)
let lastWidth = 0;
new ResizeObserver(() => {
  if (el.chart.clientWidth !== lastWidth) {
    lastWidth = el.chart.clientWidth;
    render();
  }
}).observe(el.chart);

loadClonal()
  .then((data) => {
    loaded = data;
    return render();
  })
  .catch((error) => {
    console.error(error);
    el.source.textContent = "No data";
    el.headline.replaceChildren(make("span", "error", error.message));
  });

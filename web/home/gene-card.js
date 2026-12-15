// ═════════════════════════════════════════════════════════════════
//  gene-card.js · The Cohort page's "Mutated genes" card
// ═════════════════════════════════════════════════════════════════
//
//  Pick samples by the genes they have mutated, combined three ways:
//
//    ┌ ▾ Mutated genes ──────────────────────────────────────────┐
//    │ Samples with [a mutation in any of ▾]  [TET2, DNMT3A    ] │
//    │ Counting  ✓ Missense  ✓ Frameshift  ✓ Nonsense  …         │
//    │           All · Truncating · Missense only                │
//    │ [ Add to the cohort: 25 samples ]                         │
//    │ 25 of the 100 samples in your cohort with mutation data   │
//    └───────────────────────────────────────────────────────────┘
//
//      any of    OR    a mutation in at least one of the genes
//      all of    AND   a mutation in every one of them
//      none of   NOT   no mutation in any (sequenced samples only)
//
//  UNLIKE THE OTHER CARDS, nothing happens while you type: "Add to the
//  cohort" makes a RULE (mutation/js/selection.js), the same kind the
//  mutation pages' buttons make, so it shows in the banner on every
//  page, and × there removes it.
//
//  THE DATA is the study's mutations (mutation-source.js), loaded only
//  once you open the card: a big study's file isn't fetched for nothing.
//  The genes it offers are those with a protein-changing mutation
//  (selection.js: mutatedGenes), not every gene VEP named.
//
//  WHAT LIVES WHERE
//    The rule        the URL (main.js writes it)
//    What you typed, a page setting, like which cards are open: kept
//    open or closed  in sessionStorage, NOT in the URL
// ═════════════════════════════════════════════════════════════════

import { CLASSES } from "../mutation/js/consequence.js";
import { studyMutations } from "../mutation/js/mutation-source.js";
import {
  ALL_CLASSES, TRUNCATING, geneSetArgs, geneSetLabel, mutatedGenes, readGeneList, samplesForGenes,
} from "../mutation/js/selection.js";
import { makeRuleText, rowsMatching } from "../shared/cohort.js";
import { formatCount, make } from "../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. The card's settings: kept for this tab (sessionStorage)
// ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = "genvisnx.geneCard";

function loadSettings() {
  const fallback = { open: false, which: "any", genes: "", classes: ALL_CLASSES };
  try {
    return { ...fallback, ...JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    return fallback;
  }
}

function saveSettings() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // private browsing can refuse storage; the card still works, unsaved
  }
}

const settings = loadSettings();

// Shortcuts for "Counting": a name → the classes it switches on
const SHORTCUTS = [
  { label: "All", classes: ALL_CLASSES },
  { label: "Truncating", classes: TRUNCATING },
  { label: "Missense only", classes: ["missense"] },
];

// Do two lists of class ids hold the same classes, in any order?
//   (R: setequal(a, b))  Used to light up the shortcut that matches.
const sameClasses = (a, b) => [...a].sort().join() === [...b].sort().join();


// ─────────────────────────────────────────────────────────────────
//  2. Draw the card
// ─────────────────────────────────────────────────────────────────
//
//  container   where it goes (index.html: #gene-card)
//  view        { cohort, filter, ruleTexts } from main.js: the cohort now
//  addRule     (ruleText) => …   main.js adds it to the URL
//
//  Called on every redraw of the page. Typing only redraws the bottom
//  of the card (the button), so the text box keeps its focus.
// ─────────────────────────────────────────────────────────────────
export function renderGeneCard(container, view, addRule) {
  // (main.js hides the whole group for a study without mutations)
  const card = make("section", "facet gene-card");
  card.classList.toggle("open", settings.open);
  card.setAttribute("role", "group");
  card.setAttribute("aria-labelledby", "gene-card-title");

  // ── header: ▸ Mutated genes (opens and closes) ──────────────────
  //    Clicking it flips settings.open and draws the card again.
  const reopen = () => {
    renderGeneCard(container, view, addRule);
    container.querySelector(".facet-toggle").focus();
  };
  card.append(cardHeader(reopen));
  card.append(make("p", "facet-summary",
    "Samples with a mutation in any, all or none of a list of genes"));
  container.replaceChildren(card);
  if (!settings.open) return;

  // ── open: the controls ──────────────────────────────────────────
  const body = make("div", "facet-body gene-card-body");
  const result = make("div", "gene-card-result");
  result.setAttribute("aria-live", "polite");

  // a. how to combine, and the genes
  const { genesRow, which, genes, names } = genesControls();

  // b. which mutation classes count: a chip each, then shortcuts
  //    (a click on either calls changed(), defined below)
  const { chips, shortcuts } = classChips(() => changed());

  body.append(genesRow, chips, result);
  card.append(body);

  // ── c. the result: redrawn as you type or click ─────────────────
  let data = null;                       // the study's mutations, once loaded
  let offered = [];                      // the genes it suggests and accepts
  function changed() {
    settings.which = which.value;
    settings.genes = genes.value;
    saveSettings();
    for (const chip of chips.querySelectorAll(".type-chip")) {
      chip.setAttribute("aria-pressed", String(settings.classes.includes(chip.value)));
    }
    for (const [i, button] of [...shortcuts.children].entries()) {
      button.setAttribute("aria-current", String(sameClasses(SHORTCUTS[i].classes, settings.classes)));
    }
    renderResult();
  }

  function renderResult() {
    if (!data) {
      result.replaceChildren(make("p", "facet-note", "Loading the mutations…"));
      return;
    }
    const list = readGeneList(settings.genes, offered);
    const say = (text, className = "facet-note") => result.replaceChildren(make("p", className, text));
    if (list.unknown.length) {
      return say(`No protein-changing mutations in ${list.unknown.join(", ")} in this study.`, "error");
    }
    if (!list.genes.length) return say("Type one or more genes.");
    if (!settings.classes.length) return say("Switch on at least one mutation type.");

    // who'd be left: the rule's samples AND the cohort you have now
    const rule = { genes: list.genes, which: settings.which, classes: settings.classes };
    const picks = samplesForGenes(data.vcf, rule);
    const ids = view.cohort.samples.sample_id;
    const now = rowsMatching(view.cohort, view.filter).map((i) => ids[i]);
    const sequenced = new Set(data.vcf.samples);
    const nSequenced = now.filter((id) => sequenced.has(id)).length;
    const n = now.filter((id) => picks.has(id)).length;

    const ruleText = makeRuleText("mut", geneSetArgs(rule));
    const inUse = view.ruleTexts.includes(ruleText);
    const button = make("button", "use-samples",
      inUse ? "✓ In the cohort" : `Add to the cohort: ${formatCount(n)} sample${n === 1 ? "" : "s"}`);
    button.type = "button";
    button.disabled = inUse || n === 0;
    button.addEventListener("click", () => addRule(ruleText));

    result.replaceChildren(
      make("p", "gene-card-label", geneSetLabel(rule)),
      button,
      make("p", "facet-note", `${formatCount(n)} of the ${formatCount(nSequenced)} samples in your cohort `
        + "with mutation data. Synonymous and other non-coding variants never count."),
    );
  }

  which.addEventListener("change", changed);
  genes.addEventListener("input", changed);
  genes.addEventListener("keydown", (event) => {
    if (event.key === "Enter") result.querySelector("button:enabled")?.click();
  });
  changed();

  // ── d. load the mutations (once; studyMutations keeps them) ────
  studyMutations().then((loaded) => {
    data = loaded;
    //  suggest only genes with a protein-changing mutation, the most
    //  often mutated first, each with its count ("TP53 · 63 samples")
    //  (named `mutated`, not `genes`, so it doesn't hide the text box)
    const mutated = mutatedGenes(loaded.vcf);
    offered = mutated.map((g) => g.gene);
    const suggestion = (g) => new Option(`${formatCount(g.nSamples)} sample${g.nSamples === 1 ? "" : "s"}`, g.gene);
    names.replaceChildren(...mutated.map(suggestion));
    renderResult();
  }).catch((error) => {
    console.error(error);
    result.replaceChildren(make("p", "error", `Couldn't load the mutations: ${error.message}`));
  });
}


// ─────────────────────────────────────────────────────────────────
//  3. The card's parts (each builds elements; none draws the result)
// ─────────────────────────────────────────────────────────────────

// ── The header: "▸ Mutated genes", a button that opens and closes ─
//    reopen   draws the card again once settings.open has flipped
function cardHeader(reopen) {
  const header = make("div", "facet-header");
  const title = make("h3", "facet-name");
  title.id = "gene-card-title";

  const toggle = make("button", "facet-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", String(settings.open));
  toggle.append(make("span", "facet-caret", settings.open ? "▾" : "▸"), make("span", null, "Mutated genes"));
  toggle.addEventListener("click", () => {
    settings.open = !settings.open;
    saveSettings();
    reopen();
  });

  title.append(toggle);
  header.append(title);
  return header;
}

// ── "Samples with [any of ▾] [TET2, DNMT3A]" ────────────────────
//    Returns the row and the three controls renderGeneCard reads:
//      which   the any / all / none menu
//      genes   the text box
//      names   its list of suggestions, filled once the data loads
function genesControls() {
  const which = document.createElement("select");
  which.setAttribute("aria-label", "How to combine the genes");
  const ways = [
    ["any", "a mutation in any of"],
    ["all", "a mutation in all of"],
    ["none", "no mutation in any of"],
  ];
  for (const [value, text] of ways) {
    which.append(new Option(text, value, false, value === settings.which));
  }

  const genes = make("input");
  genes.value = settings.genes;
  genes.placeholder = "TET2, DNMT3A";
  genes.autocomplete = "off";
  genes.spellcheck = false;
  genes.setAttribute("aria-label", "Genes, separated by commas or spaces");
  genes.setAttribute("list", "gene-card-names");

  const names = document.createElement("datalist");
  names.id = "gene-card-names";

  const genesRow = make("div", "gene-card-row");
  genesRow.append(make("span", "gene-card-label", "Samples with"), which, genes, names);
  return { genesRow, which, genes, names };
}

// ── "Counting ✓ Missense ✓ Frameshift …  All · Truncating · …" ──
//    A chip per mutation class (click: switch it on or off), then the
//    shortcuts (click: switch on exactly that set). Both change
//    settings.classes, then call onChange.
function classChips(onChange) {
  const chips = make("div", "gene-card-row");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Mutation types that count");
  chips.append(make("span", "gene-card-label", "Counting"));

  for (const c of CLASSES) {
    const chip = make("button", "type-chip", c.label);
    chip.type = "button";
    chip.value = c.id;
    chips.append(chip);
  }

  const shortcuts = make("span", "gene-card-shortcuts");
  for (const s of SHORTCUTS) {
    const button = make("button", "link-button", s.label);
    button.type = "button";
    button.addEventListener("click", () => { settings.classes = s.classes; onChange(); });
    shortcuts.append(button);
  }
  chips.append(shortcuts);

  // one listener for every chip: which one was clicked?
  chips.addEventListener("click", (event) => {
    const chip = event.target.closest("button.type-chip");
    if (!chip) return;
    settings.classes = settings.classes.includes(chip.value)
      ? settings.classes.filter((id) => id !== chip.value)
      : [...settings.classes, chip.value];
    onChange();
  });

  return { chips, shortcuts };
}

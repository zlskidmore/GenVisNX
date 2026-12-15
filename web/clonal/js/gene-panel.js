// ═════════════════════════════════════════════════════════════════
//  gene-panel.js · One gene's subjects: which mutation, where in the tree
// ═════════════════════════════════════════════════════════════════
//
//  Under the plot, after a click on a gene's bar:
//
//    TET2 · 73 subjects                                         ✕
//    62 clonal · 2 one of several founders · 8 subclonal · 1 outlier
//
//    Subject  Status      Mutation              In the tree   CCF in each sample
//    P005     ■ Clonal    p.Q810* stop gained   0 (founder)   S006 ████████▏ 0.95
//    P011     ■ Clonal    p.R550G missense      0 (founder)   S014 ██████▊   0.80
//             ■ Subclonal p.H1380Y missense     0 → 2         S014 ██▌       0.31
//    …
//
//  A subject with two mutations in the gene has a line for each,
//  earliest first; the first decided its colour on the bar.
//
//  CCF: the share of CANCER cells with the mutation, from PhyClone,
//  in each of the subject's samples. A sample outside the current
//  cohort is greyed out: the tree was still built from it.
//
//  USE IT
//      renderGenePanel(section, { row, trees, samplesOf, keep, onClose })
//      renderGenePanel(section, null)       hide it
// ═════════════════════════════════════════════════════════════════

import { STATUS_LABELS, STATUSES, clonePath, subjectsOfGene } from "./clonal-data.js";
import { formatCount, make } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Small words
// ─────────────────────────────────────────────────────────────────

// "stop_gained" → "stop gained";  "splice_region_variant&intron_variant" → "splice region, intron"
export function consequenceText(consequence) {
  if (!consequence) return "";
  return consequence.split("&")
    .map((c) => c.replace(/_variant$/, "").replaceAll("_", " "))
    .join(", ");
}

// Where the clone sits:  "0 (founder)",  "0 → 1 → 2",  "not placed"
export function placeText(parent, clone) {
  const path = clonePath(parent, clone);
  if (!path.length) return "not placed (PhyClone's −1)";
  return path.length === 1 ? `${path[0]} (founder)` : path.join(" → ");
}

const ccfText = (ccf) => (ccf === undefined || ccf === null ? "–" : ccf.toFixed(2));


// The table's columns: [header, its tooltip]
const COLUMNS = [
  ["Subject", null],
  ["Status", "Where the mutation sits in the subject's PhyClone tree"],
  ["Mutation", "The protein change and VEP's consequence"],
  ["In the tree", "The clone's path down from its founding clone"],
  ["CCF in each sample", "Share of cells carrying it, from PhyClone: of cancer cells if PyClone-VI "
    + "was given purity, else of all cells sampled. Grey: a sample outside the current cohort"],
];


// ─────────────────────────────────────────────────────────────────
//  2. The panel
// ─────────────────────────────────────────────────────────────────
export function renderGenePanel(section, options) {
  if (!options) {
    section.hidden = true;
    section.replaceChildren();
    return;
  }
  const { row, trees, samplesOf, keep, onClose, onSubject = () => {} } = options;
  section.hidden = false;

  // ── a. the head: the gene, its counts, a close button ───────────
  const head = make("div", "panel-head");
  const title = make("h3", null, "");
  title.append(make("i", null, row.gene), ` · ${formatCount(row.n)} subject${row.n === 1 ? "" : "s"}`);
  const close = make("button", "panel-close", "✕");
  close.type = "button";
  close.setAttribute("aria-label", `Close the ${row.gene} list (Esc)`);
  close.addEventListener("click", onClose);
  head.append(title, close);

  const summary = make("p", "panel-sub",
    STATUSES.filter((s) => row.counts[s])
      .map((s) => `${formatCount(row.counts[s])} ${STATUS_LABELS[s].toLowerCase()}`)
      .join(" · "));

  // ── b. the table: one line per mutation, grouped by subject ─────
  const table = make("table", "gene-subjects");
  const thead = make("thead");
  const headRow = make("tr");
  for (const [label, hint] of COLUMNS) {
    const th = make("th", null, label);
    if (hint) th.title = hint;
    headRow.append(th);
  }
  thead.append(headRow);

  const tbody = make("tbody");
  for (const { subject, rows } of subjectsOfGene(row)) {
    const tree = trees[subject];
    rows.forEach((mutation, k) => {
      //  k = 0 is the subject's first line: it carries the name cell
      const nameCell = k === 0 ? subjectCell(subject, rows.length, onSubject) : null;
      tbody.append(mutationRow(mutation, { nameCell, tree, samples: samplesOf[subject] ?? [], keep }));
    });
  }
  table.append(thead, tbody);

  const key = make("p", "panel-key muted",
    "Each subject's colour on the bar is its first line here: its earliest mutation in the gene. "
    + "Hover a mutation for its genomic position.");
  section.replaceChildren(head, summary, table, key);
}


// ─────────────────────────────────────────────────────────────────
//  2b. The table's rows
// ─────────────────────────────────────────────────────────────────

// ── The subject's name: once, spanning all of its lines ─────────
//    A button: clicking it opens the subject's tree and fish plot.
function subjectCell(subject, nLines, onSubject) {
  const name = make("th", "subject", "");
  const open = make("button", "link-button", subject);
  open.type = "button";
  open.title = `${subject}'s tree and fish plot`;
  open.addEventListener("click", () => onSubject(subject));
  name.append(open);
  name.scope = "row";
  name.rowSpan = nLines;                   // one cell, several rows tall
  return name;
}

// ── One mutation: Status | Mutation | In the tree | CCF ──────────
//    nameCell   the subject's cell, on its first line only (else null)
//    tree       the subject's tree, to say where the clone sits
//    samples    the subject's samples, for the CCF bars
//    keep       the samples in the current cohort (others are grey)
function mutationRow(mutation, { nameCell, tree, samples, keep }) {
  const tr = make("tr", nameCell ? "first" : "more");
  if (nameCell) tr.append(nameCell);

  const status = make("td", "status", "");
  status.append(make("span", `swatch st-${mutation.status}`), STATUS_LABELS[mutation.status]);

  // the protein change, its consequence, and (on hover) its ID
  const what = make("td", "mutation", "");
  what.append(make("span", "hgvsp", mutation.hgvsp ?? mutation.mutation_id),
    " ", make("span", "muted", consequenceText(mutation.consequence)));
  what.title = mutation.mutation_id
    + (mutation.pyclone_prob !== undefined ? ` · PyClone-VI certainty ${mutation.pyclone_prob}` : "");

  const place = make("td", "place", tree ? placeText(tree.parent, mutation.clone) : mutation.clone);

  tr.append(status, what, place, ccfCell(mutation, samples, keep));
  return tr;
}


// ─────────────────────────────────────────────────────────────────
//  3. One mutation's CCF: a small bar per sample
// ─────────────────────────────────────────────────────────────────
function ccfCell(mutation, samples, keep) {
  const cell = make("td", "ccf");
  for (const sample of samples) {
    const ccf = mutation.ccf[sample];
    const line = make("div", "ccf-line");
    if (keep && !keep.has(sample)) {
      line.classList.add("outside");
      line.title = "Not in the current cohort; the tree still used it";
    }
    const bar = make("span", "ccf-bar");
    const fill = make("span", `ccf-fill st-${mutation.status}`);
    fill.style.width = `${Math.round(100 * Math.min(1, Math.max(0, ccf ?? 0)))}%`;
    bar.append(fill);
    line.append(make("span", "ccf-sample", sample), bar, make("span", "ccf-value", ccfText(ccf)));
    cell.append(line);
  }
  return cell;
}

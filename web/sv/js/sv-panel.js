// ═════════════════════════════════════════════════════════════════
//  sv-panel.js · The side panel: everything about one event
// ═════════════════════════════════════════════════════════════════
//
//    ┌──────────────────────────────────────┐
//    │ BCR–ABL1                          ×  │   the fusion, if both ends are in
//    │ ━ Translocation · t(9;22)            │   genes; else the kind of event
//    │ 6 of 140 samples (4%)                │
//    │                                      │
//    │ Breakpoint A   chr9:130,840,112  ⌕   │   ⌕ zooms the unrolled view to it
//    │   Genes        ABL1 (+), intron 1    │   from the gene files, looked up
//    │ Breakpoint B   chr22:23,291,005  ⌕   │   when the panel opens
//    │   Genes        BCR (+), intron 14    │
//    │ Exons joined   BCR 1–14 → ABL1 2–11  │   what a fusion transcript keeps
//    │ Joined         5′ of B → 3′ of A …   │
//    │ VCF ID · QUAL · precision            │
//    │                                      │
//    │ Samples     Split  Pairs             │   read support per carrier:
//    │   S012      9 /30  11 /23  Subtype A │   variant / reference
//    │   …                                  │
//    └──────────────────────────────────────┘
//
//  Plain DOM, no D3: it's a list, not a chart.
//
//  USE IT
//      renderSvPanel(container, event, { nSamples, genes, pinned, describe, onClose, onZoom })
//      renderSvPanel(container, null)             the empty hint
//
//    genes      { a, b } from breakpoint-genes.js, `undefined` while
//               they load, or null if there are no gene files
//    pinned     true when the event was CLICKED (shows the × button);
//               false when it's only hovered
//    describe(sampleId) → ["Subtype A", "primary"]: extra words per sample
//    onZoom(breakpoint, gene | null)   a "zoom" button was pressed
// ═════════════════════════════════════════════════════════════════

import { make, formatCount } from "../../shared/dom.js";
import { keptExons, mainGene, regionWords } from "./breakpoint-genes.js";
import {
  eventSpan, formatPosition, formatSize, fusionName, isIntra, orderedPair, typeLabel,
} from "./sv-data.js";
import { shortName } from "./genome.js";


// ─────────────────────────────────────────────────────────────────
//  1. Words for the join (sv-vcf.js §4)
// ─────────────────────────────────────────────────────────────────
const JOIN_WORDS = {
  "3to5": "A's left side runs into B's right side (3′ → 5′)",
  "5to3": "B's left side runs into A's right side (5′ ← 3′)",
  "3to3": "A's left side meets B's left side, one reversed (3′ ↔ 3′)",
  "5to5": "A's right side meets B's right side, one reversed (5′ ↔ 5′)",
};


// ─────────────────────────────────────────────────────────────────
//  2. The panel
// ─────────────────────────────────────────────────────────────────
export function renderSvPanel(container, event, {
  nSamples = 0, genes, pinned = false, describe = () => [], onClose, onZoom,
} = {}) {
  // ── a. nothing chosen: say what to do ────────────────────────
  if (!event) {
    container.replaceChildren(make("p", "panel-hint",
      "Hover over a curve for its details: where it breaks, which genes, and the reads behind it in each sample. "
      + "Click it to keep it here. Click a chromosome to unroll it."));
    return;
  }

  // ── b. the head: the fusion (if any) or the kind ─────────────
  const geneA = genes ? mainGene(genes.a) : null;
  const geneB = genes ? mainGene(genes.b) : null;
  const fusion = fusionName(event.join, geneA, geneB);

  const head = make("div", "panel-head");
  head.append(make("h3", null, fusion?.name ?? typeLabel(event)));
  if (pinned) {
    const close = make("button", "panel-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close the details");
    close.addEventListener("click", () => onClose?.());
    head.append(close);
  }

  const sub = make("p", "panel-sub");
  sub.append(make("span", `swatch line sv-${event.type}`), ` ${typeLabel(event)} · ${shapeWords(event)}`);

  const pct = nSamples ? Math.round((100 * event.nSamples) / nSamples) : 0;
  const count = make("p", "panel-count");
  count.append(make("strong", null, `${event.nSamples} of ${nSamples}`), ` samples (${pct}%) share this exact event`);

  // ── c. the facts, as a two-column table ──────────────────────
  const facts = make("dl", "panel-fields");
  const row = (key, value, className) => {
    const dd = make("dd", className);
    dd.append(value);
    facts.append(make("dt", className, key), dd);
    return dd;
  };
  for (const side of ["a", "b"]) {
    const bp = event[side];
    const where = row(`Breakpoint ${side.toUpperCase()}`, positionWords(bp));
    if (onZoom) where.append(" ", zoomButton(() => onZoom(bp, genes ? mainGene(genes[side]) : null)));
    row("Genes", geneWords(genes, side), "indent");
  }
  const exons = fusionExons(fusion, genes);
  if (exons) row("Exons joined", exons);
  if (event.join) row("Joined", JOIN_WORDS[event.join]);
  if (fusion && !fusion.inFrame) row("Fusion", "the two genes face opposite ways: no fusion transcript");
  row("Precision", event.imprecise ? "imprecise (from read pairs only)" : "precise (split reads)");
  row("QUAL", event.qual === null ? "–" : String(event.qual));
  row("VCF ID", event.id);
  row("ALT", event.alt);

  // ── d. the carriers, with their read support ─────────────────
  const samplesHead = make("h4", "panel-samples-head", "Samples");
  samplesHead.append(make("span", "muted", "variant / reference reads"));
  const table = make("table", "support");
  const thead = make("thead");
  const headRow = make("tr");
  const th = (text, title) => {
    const cell = make("th", null, text);
    cell.scope = "col";
    if (title) cell.title = title;
    return cell;
  };
  headRow.append(
    th("Sample"),
    th("Split", "Split reads (FORMAT/SR): single reads that SPAN the junction"),
    th("Pairs", "Read pairs (FORMAT/PR): pairs that ENCOMPASS the junction, one mate each side"),
    th("Your pinned filters"),
  );
  thead.append(headRow);

  const tbody = make("tbody");
  const altOf = (pair) => pair?.[1] ?? -1;
  const carriers = [...event.carriers]
    .sort((x, y) => altOf(y.sr) + altOf(y.pr) - (altOf(x.sr) + altOf(x.pr)) || x.sample.localeCompare(y.sample));
  for (const c of carriers) {
    const tr = make("tr");
    tr.append(
      make("th", "sample-id", c.sample),
      supportCell(c.sr),
      supportCell(c.pr),
      make("td", "sample-notes muted", describe(c.sample).join(" · ")),
    );
    tr.firstChild.scope = "row";
    tbody.append(tr);
  }
  table.append(thead, tbody);

  const key = make("p", "panel-key muted",
    "Split reads span the junction itself; read pairs encompass it, one mate on each side. "
    + "An imprecise call has no split reads (–).");

  container.replaceChildren(head, sub, count, facts, samplesHead, table, key);
}


// ─────────────────────────────────────────────────────────────────
//  3. Pieces of text
// ─────────────────────────────────────────────────────────────────

// "t(9;22)" for a translocation; "3.06 Mb on chr21" for the rest
function shapeWords(event) {
  if (!isIntra(event)) {
    const [a, b] = orderedPair(event.a.chrom, event.b.chrom);
    return `t(${shortName(a)};${shortName(b)})`;
  }
  return `${formatSize(eventSpan(event))} on ${event.a.chrom}`;
}

// "chr9:130,854,000 ± 230"
function positionWords(bp) {
  const ci = bp.ci ? ` ± ${formatCount(Math.max(Math.abs(bp.ci[0]), Math.abs(bp.ci[1])))}` : "";
  return `${formatPosition(bp)}${ci}`;
}

// "ABL1 (+), intron 1 of 11", "none; 120 kb upstream of MYC", "looking up…", …
// Only the first gene gets its exon / intron: it's the one named in a fusion.
function geneWords(genes, side) {
  if (genes === undefined) return "looking up…";
  if (genes === null || !genes[side]) return "no gene files (see the README, §3b)";
  const { inside, nearest } = genes[side];
  if (inside.length) {
    const [first, ...rest] = inside;
    const where = first.region ? `, ${regionWords(first.region)}` : "";
    const others = rest.slice(0, 3).map((g) => `${g.name} (${g.strand})`);
    const more = rest.length > 3 ? [`+${rest.length - 3} more`] : [];
    return [`${first.name} (${first.strand})${where}`, ...others, ...more].join("; ");
  }
  if (nearest) return `none; ${formatSize(nearest.distance)} ${nearest.side} of ${nearest.name}`;
  return "none nearby (intergenic)";
}

// "BCR exons 1–14 → ABL1 exons 2–11": what a fusion transcript would
// splice together (breakpoint-genes.js keptExons). null when it can't
// be said: no fusion, the genes face opposite ways, or a break outside
// the drawn transcripts.
function fusionExons(fusion, genes) {
  if (!fusion?.five || !genes) return null;
  const five = mainGene(genes[fusion.five]);
  const three = mainGene(genes[fusion.three]);
  const kept5 = keptExons("5", five?.region);
  const kept3 = keptExons("3", three?.region);
  if (!kept5 || !kept3) return null;
  const range = (k) => (k.from === k.to ? `exon ${k.from}` : `exons ${k.from}–${k.to}`) + (k.partial ? " (cut)" : "");
  return `${five.name} ${range(kept5)} → ${three.name} ${range(kept3)}`;
}

// A small magnifier button: "zoom the unrolled view to this breakpoint"
function zoomButton(onClick) {
  const button = make("button", "zoom-to");
  button.type = "button";
  button.title = "Zoom to this breakpoint (its gene, with the exons)";
  button.setAttribute("aria-label", button.title);
  button.innerHTML = '<i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i>';
  button.addEventListener("click", onClick);
  return button;
}

// One "alt / ref" cell: the variant reads big, the reference small
function supportCell(pair) {
  const cell = make("td", "num");
  if (!pair) {
    cell.textContent = "–";
    return cell;
  }
  cell.append(make("strong", null, String(pair[1])), make("span", "muted", ` /${pair[0]}`));
  return cell;
}

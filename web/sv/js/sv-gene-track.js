// ═════════════════════════════════════════════════════════════════
//  sv-gene-track.js · Genes and exons under the unrolled chromosome
// ═════════════════════════════════════════════════════════════════
//
//  When you zoom into the unrolled chromosome, genes rise in under the
//  axis, the same way they do on the Copy number page's track:
//
//      ▮▮▯▯▮▮▮▯▯▯▮▮▮▯▮▮▮▯▮▮▯▮▮▮      the ideogram
//      42.26   42.28   42.30 Mb     the axis
//      ▮──▮───▮──┊─▮───▮──▮  EML4 →  genes: exons as blocks, introns as a line,
//                ┊                    strand as an arrow after the name
//                ┊                  ┊ a breakpoint: a thin line in the
//                ╰───────────╮        event's colour, from the axis down
//                            ↓        to where its arc starts
//
//  So you can see which exons sit on either side of a break, and so
//  which exons a fusion could splice together.
//
//      window wider than 20 Mb     no genes (too many to read)
//      20 → 6 Mb                   genes fade in (a log scale, as on CN)
//      narrower than ~2 kb / px    exons and strand arrows appear
//
//  Click a gene to zoom to it.
//
//  USE IT (circos-plot.js does)
//      const track = createGeneTrack(parentGroup, { onGeneClick });
//      track.draw({ genes, view, x, top, left, right, breakpoints, focusKey, opacity })
//      track.height(view)   → how much room it needs (px), for the arcs below
//
//  The row packing is the CN page's (cn-portal/js/track-layout.js):
//  pure functions, imported rather than copied.
// ═════════════════════════════════════════════════════════════════

import { packGenes, visibleGenes } from "../../cn-portal/js/track-layout.js";
import { numberedExons } from "./breakpoint-genes.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings
// ─────────────────────────────────────────────────────────────────
const SHOW_FROM_BP = 20e6;        // wider than this: no genes
const SHOW_FULL_BP = 6e6;         // narrower than this: genes fully shown
const ROWS = 3;
const ROW_H = 30;                 // a gene row: exon numbers, bar, name underneath
const EXON_H = 9;
const PAD = 12;                   // above the first row (room for exon numbers) and below the last
const EXON_DETAIL_BP_PER_PX = 2_000;

// protein-coding genes win a row before lncRNAs
const PRIORITY = { protein_coding: 2, lncRNA: 1 };
// genes the GTF gives no name (the name column then holds the ID)
const isUnnamed = (name) => name.startsWith("ENSG");


// ─────────────────────────────────────────────────────────────────
//  1b. Which exon numbers have room to be written
// ─────────────────────────────────────────────────────────────────
//  Greedy, left to right (the same idea as packGenes): keep a number
//  when it's far enough from the last one kept, and inside the line.
const NUMBER_GAP = 16;
function numbersThatFit(exons, x, left, right) {
  const out = [];
  let lastX = -Infinity;
  for (const exon of exons) {
    const cx = (x(exon.start) + x(exon.end)) / 2;
    if (cx < left || cx > right || cx - lastX < NUMBER_GAP) continue;
    out.push({ number: exon.number, x: cx });
    lastX = cx;
  }
  return out;
}


// ─────────────────────────────────────────────────────────────────
//  2. How "on" the track is for a window: 0 (hidden) … 1 (shown)
// ─────────────────────────────────────────────────────────────────
//  On a LOG scale, because zooming is multiplicative.
export function geneShare([lo, hi]) {
  const span = hi - lo;
  const t = (Math.log(SHOW_FROM_BP) - Math.log(span)) / (Math.log(SHOW_FROM_BP) - Math.log(SHOW_FULL_BP));
  return Math.max(0, Math.min(1, t));
}


// ─────────────────────────────────────────────────────────────────
//  3. The track
// ─────────────────────────────────────────────────────────────────
export function createGeneTrack(parent, { onGeneClick = () => {} } = {}) {
  const gGuides = parent.append("g").attr("class", "bp-guides");
  const gGenes = parent.append("g").attr("class", "genes");
  const status = parent.append("text").attr("class", "gene-status").attr("text-anchor", "end");

  // The room it takes: it grows as it fades in, so the arcs below
  // slide down smoothly while you zoom
  const height = (view) => geneShare(view) * (ROWS * ROW_H + 2 * PAD);

  // ───────────────────────────────────────────────────────────────
  //  draw()
  //    genes        the chromosome's gene table; undefined = loading,
  //                 null = no gene files
  //    view         [lo, hi] bp on show
  //    x            zero-based bp → px (the flat line's mapping)
  //    top          y (px) where the track starts
  //    left, right  the line's ends (px)
  //    bottom       y (px) where the arcs start: the guides run to here
  //    breakpoints  [{ key, type, pos }] on this chromosome (pos one-based)
  //    focusKey     the hovered / clicked event's key, or null
  //    opacity      the unroll's t (the track only shows when flat)
  // ───────────────────────────────────────────────────────────────
  function draw({ genes, view, x, top, left, right, bottom, breakpoints, focusKey, opacity }) {
    const share = geneShare(view);
    const shown = share * opacity;
    parent.style("display", shown > 0 ? null : "none");
    if (shown === 0) return;

    // ── a. the breakpoint guides: one thin line per breakpoint here ─
    const inView = breakpoints.filter((b) => b.pos - 1 >= view[0] && b.pos - 1 <= view[1]);
    gGuides.style("opacity", shown)
      .selectAll("line")
      .data(inView, (b) => `${b.key}:${b.pos}`)
      .join("line")
      .attr("class", (b) => `guide sv-${b.type}`)
      .classed("focused", (b) => b.key === focusKey)
      .attr("x1", (b) => x(b.pos - 1)).attr("x2", (b) => x(b.pos - 1))
      .attr("y1", top - 18).attr("y2", bottom);

    // ── b. which genes, and how wide each is on screen (with its name)
    if (!genes) {
      gGenes.selectAll("g.gene").remove();
      status.attr("x", right).attr("y", top + PAD + 12).style("opacity", shown)
        .text(genes === null ? "No gene files: run cn-portal/tools/make_annotation.py" : "Loading genes…");
      return;
    }
    const [lo, hi] = view;
    const detailed = (hi - lo) / (right - left) < EXON_DETAIL_BP_PER_PX;
    const items = visibleGenes(genes, lo, hi).map((i) => {
      const x0 = Math.max(left - 2, x(genes.start[i]));
      const x1 = Math.min(right + 2, x(genes.end[i]));
      const unnamed = isUnnamed(genes.name[i]);
      const labelWidth = unnamed ? 0 : genes.name[i].length * 6.6 + 14;
      return { key: genes.id[i], i, x0, barEnd: x1, x1: Math.max(x1, x0 + labelWidth), unnamed,
               priority: unnamed ? 0 : PRIORITY[genes.type[i]] ?? 0 };
    });
    const { rows, hidden } = packGenes(items, ROWS);
    const placed = items.filter((d) => rows.has(d.key));
    const rowTop = (r) => top + PAD + r * ROW_H + (1 - share) * 10;   // rise in as they fade in

    // ── c. one group per gene: the line, the exons, the name ────────
    const groups = gGenes.style("opacity", shown)
      .selectAll("g.gene")
      .data(placed, (d) => d.key)
      .join((enter) => {
        const g = enter.append("g");
        g.append("line").attr("class", "intron");
        g.append("g").attr("class", "exons");
        g.append("g").attr("class", "exon-numbers");
        g.append("text").attr("class", "gene-name");
        g.append("title");
        g.on("click", (event, d) => onGeneClick({ start: genes.start[d.i], end: genes.end[d.i] }));
        return g;
      })
      .attr("class", (d) => `gene ${genes.type[d.i]}`)
      .attr("transform", (d) => `translate(0,${rowTop(rows.get(d.key))})`);

    groups.select("line.intron")
      .attr("x1", (d) => d.x0).attr("x2", (d) => Math.max(d.x0 + 1, d.barEnd))
      .attr("y1", EXON_H / 2).attr("y2", EXON_H / 2)
      .classed("body", !detailed);                     // a solid bar when exons aren't drawn

    groups.select("g.exons")
      .selectAll("rect")
      .data((d) => (detailed ? numberedExons(genes.exons[d.i], genes.strand[d.i]) : []))
      .join((enter) => enter.append("rect").call((r) => r.append("title")))
      .attr("x", (e) => x(e.start))
      .attr("width", (e) => Math.max(1, x(e.end) - x(e.start)))
      .attr("y", 0).attr("height", EXON_H)
      .select("title").text((e) => `exon ${e.number}`);

    //  exon numbers above the exons, where they fit: left to right,
    //  each at least NUMBER_GAP px from the last one written (so close
    //  exons share a number; zoom in and every one gets its own)
    groups.select("g.exon-numbers")
      .selectAll("text")
      .data((d) => (detailed ? numbersThatFit(numberedExons(genes.exons[d.i], genes.strand[d.i]), x, left, right) : []))
      .join("text")
      .attr("x", (e) => e.x)
      .attr("y", -2)
      .text((e) => e.number);

    groups.select("text.gene-name")
      .attr("x", (d) => Math.max(left, d.x0))
      .attr("y", EXON_H + 11)
      .text((d) => (d.unnamed ? "" : genes.name[d.i] + (detailed ? (genes.strand[d.i] === "-" ? " ←" : " →") : "")));

    groups.select(":scope > title").text((d) => `${genes.name[d.i]} (${genes.strand[d.i]}): click to zoom to it`);

    status.attr("x", right).attr("y", rowTop(ROWS) + 2).style("opacity", shown)
      .text(hidden ? `+${hidden} more genes: zoom in to see them` : "");
  }

  return { draw, height };
}

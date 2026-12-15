// ═════════════════════════════════════════════════════════════════
//  chrom-track.js · The chromosome sub-plot: where you are, and zoom
// ═════════════════════════════════════════════════════════════════
//
//  It appears under the recurrence plot when you open a chromosome, and
//  has two rows:
//
//    chr7  (▓░▓▓░[▓▓░▓]▓░░▓▓░▓)    OVERVIEW: the whole chromosome, always.
//                ↑ the window you're looking at. SLIDE the box and the
//                  plot scrolls with your hand. Drag its edges, or draw
//                  a new box, and the plot zooms when you let go.
//
//    (▓▓▓░░░▓▓▓▓▓░░░░▓▓▓▓▓)        DETAIL: the same window as the plot.
//     q31.1   q31.2   q31.3        Drag across it to zoom into that range.
//
//  As the window narrows the detail row MORPHS: the bands shrink into a
//  thin strip at the top, and genes rise in below it.
//
//      30 Mb and wider     8 Mb and narrower      under ~2 Mb
//      ▓▓▓░░░▓▓▓▓▓░░░▓▓    ▓▓▓░░░▓▓▓▓▓░░░▓▓       ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓
//       q31.1  q31.2        ▬▬▬ CAV1  ▬▬ MET       ■──■────■ CAV1 >>>
//                             ▬▬▬▬ CAPZA2            ■─■──■ MET
//                                                   (exons + strand)
//
//  How far it has morphed is geneness() in track-layout.js. It depends
//  only on the window width, so during the plot's zoom animation the
//  morph plays out frame by frame, with no extra animation code here.
//
//  ZOOMING IS ONLY HERE
//    Drag on either row of this track to zoom. d3.brushX does the
//    dragging; nothing moves but the grey box until you let go. Then we tell the page the
//    new window (onWindow); the page animates the plot there, and every
//    frame comes back here through drawWindow().
//
//  CLICK A GENE (no drag) to zoom to it.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { geneness, visibleGenes, packGenes, clampWindow } from "./track-layout.js";
import { createGuideLine, guidePx } from "./hover-guide.js";
import { mb } from "./format.js";
import { bandFill, bandOpacity, bandRowsOf } from "../../shared/bands.js";
import { isUnnamed } from "../../shared/genome-names.js";      // lncRNAs named by their ID


// ─────────────────────────────────────────────────────────────────
//  Settings. Left/right margins MUST match recurrence-plot.js.
// ─────────────────────────────────────────────────────────────────
const MARGIN = { left: 52, right: 16 };
const HEIGHT = 156;

// Overview row (whole chromosome)
const OVERVIEW = { top: 6, height: 14 };

// Detail row (same window as the plot)
const DETAIL = { top: 34, bottom: HEIGHT - 4 };
const IDEOGRAM_H = 26;          // band height when fully an ideogram…
const STRIP_H = 7;              // …and when it has shrunk to a strip
const GENE_ROWS = 4;
const ROW_H = 22;               // one gene row: bar + label underneath
const EXON_H = 8;
const EXON_DETAIL_BP_PER_PX = 2_000;   // closer than this: draw exons and strand

// How dark each Giemsa stain is (0 = background, 1 = ink). Used only
// when the cytoband file has no colours of its own (shared/bands.js).
const STAIN = { gneg: 0.04, gpos25: 0.22, gpos50: 0.42, gpos75: 0.62, gpos100: 0.82, gvar: 0.3, stalk: 0.12, acen: 0.55 };

const kb = d3.format(",");
const TYPE_LABEL = { protein_coding: "protein-coding", lncRNA: "lncRNA" };
const PRIORITY = { protein_coding: 2, lncRNA: 1 };



//  readout   the cohort plot's side table (#readout): the gene or band
//            under the pointer is written there
export function createChromTrack(container, readout, { onWindow, onPan, onHover, onReadoutIdle } = {}) {

  // ── 1. Layers ────────────────────────────────────────────────────
  const svg = d3.select(container).append("svg").attr("class", "track");

  // Two rounded-chromosome clip paths: one per row
  const overviewClip = svg.append("clipPath").attr("id", "ov-clip").append("rect");
  const detailClip = svg.append("clipPath").attr("id", "dt-clip").append("rect");
  const windowClip = svg.append("clipPath").attr("id", "win-clip").append("rect");

  // overview row
  const ovLabel = svg.append("text").attr("class", "chrom-name");
  const gOvBands = svg.append("g").attr("class", "bands").attr("clip-path", "url(#ov-clip)");
  const ovOutline = svg.append("rect").attr("class", "outline");
  const gOvBrush = svg.append("g").attr("class", "brush overview-brush");

  // detail row
  const gDetail = svg.append("g").attr("clip-path", "url(#win-clip)");
  const gDtBands = gDetail.append("g").attr("class", "bands").attr("clip-path", "url(#dt-clip)");
  const dtOutline = gDetail.append("rect").attr("class", "outline");
  const gBandLabels = gDetail.append("g").attr("class", "band-labels");
  const gGenes = gDetail.append("g").attr("class", "genes");
  const status = svg.append("text").attr("class", "track-status");
  const gDtBrush = svg.append("g").attr("class", "brush detail-brush");
  const guide = createGuideLine(svg);            // the shared dashed line (detail row only)
  let guideBp = null;                            // where it is, in genome bp

  let data = null;       // { chromInfo, bands, genes, genesMissing }
  let x = null;          // the plot's x (GENOME bp → px)
  let size = null;       // { width, left, right }
  let layout = [];       // genes as drawn this frame (for hover / click)
  let g = 0;             // current geneness
  let ovDragging = false;
  let usingReadout = false;  // is the side table showing OUR hover right now?


  // ═══════════════════════════════════════════════════════════════
  //  2. The two brushes
  // ═══════════════════════════════════════════════════════════════

  // ── 2a. Detail: drag across → zoom into that range ──────────────
  const detailBrush = d3.brushX().on("end", onDetailEnd);

  function onDetailEnd(event) {
    if (!event.sourceEvent) return;                // our own brush.move(null), not the user
    const offset = data.chromInfo.offset;

    if (!event.selection) {
      // A click without a drag: zoom to the gene under the pointer, if any
      const [px, py] = d3.pointer(event.sourceEvent, svg.node());
      const hit = geneAt(px, py);
      if (hit) {
        const pad = (hit.end - hit.start) * 0.25;
        onWindow(clampWindow([hit.start - pad, hit.end + pad], data.chromInfo.length), "push");
      }
      return;
    }

    const [px0, px1] = event.selection;
    const domain = clampWindow([x.invert(px0) - offset, x.invert(px1) - offset], data.chromInfo.length);
    gDtBrush.call(detailBrush.move, null);         // clear the grey box; the plot will move instead
    onWindow(domain, "push");
  }

  // ── 2b. Overview: the box IS the current window ─────────────────
  //   We keep it in sync with the plot (drawWindow → placeOverviewBox).
  //
  //   d3.brushX tells us HOW you're dragging, in event.mode:
  //     "drag"     sliding the whole box   → SCROLL: the plot follows
  //                                          live (onPan "move", then "end")
  //     "handle"   an edge, or a new box   → ZOOM: nothing until you let
  //                                          go, then animate (onWindow)
  const overviewBrush = d3.brushX()
    .on("start", (event) => { if (event.sourceEvent) ovDragging = true; })
    .on("brush", onOverviewBrush)
    .on("end", onOverviewEnd);

  function overviewScale() {
    return d3.scaleLinear([0, data.chromInfo.length], [size.left, size.right]);
  }

  // Sliding: scroll the plot with every movement
  function onOverviewBrush(event) {
    if (!event.sourceEvent || !event.selection || event.mode !== "drag") return;
    onPan(boxWindow(event.selection), "move");
  }

  // The box's pixels → a chromosome window (same width while sliding)
  function boxWindow(selection) {
    return clampWindow(selection.map(overviewScale().invert), data.chromInfo.length);
  }

  function onOverviewEnd(event) {
    if (!event.sourceEvent) return;
    ovDragging = false;
    const ox = overviewScale();

    if (event.selection && event.mode === "drag") {
      onPan(boxWindow(event.selection), "end");      // a slide: already there, just finish
      return;
    }

    if (!event.selection) {
      // A click on the overview: centre the current window there
      const [px] = d3.pointer(event.sourceEvent, svg.node());
      const [d0, d1] = x.domain().map((v) => v - data.chromInfo.offset);
      const half = (d1 - d0) / 2;
      const centre = ox.invert(px);
      onWindow(clampWindow([centre - half, centre + half], data.chromInfo.length, d1 - d0), "push");
      return;
    }
    onWindow(boxWindow(event.selection), "push");     // resized or new box: zoom
  }

  // Hover over the detail row (the brush's own rectangle gets the events)
  gDtBrush
    .on("pointermove.hover", onPointerMove)
    .on("pointerleave.hover", () => { hideHover(); onHover?.(null); });


  // ═══════════════════════════════════════════════════════════════
  //  3. setData: a chromosome opened (or null: back to the genome)
  // ═══════════════════════════════════════════════════════════════
  function setData(next) {
    const opening = !data && next;                 // the track is about to appear
    data = next;
    container.hidden = !data;
    if (!data) { hideHover(); return; }

    const width = container.clientWidth;
    size = { width, left: MARGIN.left, right: width - MARGIN.right };
    svg.attr("width", width).attr("height", HEIGHT).attr("viewBox", [0, 0, width, HEIGHT]);

    // ── brushes cover their rows ───────────────────────────────────
    overviewBrush.extent([[size.left, OVERVIEW.top - 3], [size.right, OVERVIEW.top + OVERVIEW.height + 3]]);
    gOvBrush.call(overviewBrush);
    detailBrush.extent([[size.left, DETAIL.top - 4], [size.right, DETAIL.bottom]]);
    gDtBrush.call(detailBrush);

    windowClip.attr("x", size.left).attr("y", 0).attr("width", size.right - size.left).attr("height", HEIGHT);

    drawOverview();
    if (opening) {
      // "a sub-plot emerges": CSS plays the fade + slide (see .track-panel.emerge)
      container.classList.remove("emerge");
      void container.offsetWidth;                  // restart the CSS animation
      container.classList.add("emerge");
    }
    if (x) draw();
  }


  // ═══════════════════════════════════════════════════════════════
  //  4. drawWindow: called on EVERY plot frame
  // ═══════════════════════════════════════════════════════════════
  function drawWindow(frame) {
    x = frame.x;
    if (data && !container.hidden) { draw(); placeGuide(); }
  }

  // ── The shared dashed line, across the detail row ───────────────
  function showGuide(bp) {
    guideBp = bp;
    placeGuide();
  }
  function placeGuide() {
    const px = size && guidePx(x, guideBp, size.left, size.right);
    if (px === null || !data) return guide.hide();
    guide.show(px, DETAIL.top - 4, DETAIL.bottom);
  }

  function draw() {
    const [g0, g1] = x.domain();
    g = d3.easeCubicInOut(geneness(g1 - g0));
    drawDetailBands();
    drawGenes();
    placeOverviewBox();
  }

  // chromosome bp → px on the plot's axis
  const toPx = (bp) => x(data.chromInfo.offset + bp);


  // ─────────────────────────────────────────────────────────────
  //  4a. Overview: whole chromosome, drawn once per setData
  // ─────────────────────────────────────────────────────────────
  function drawOverview() {
    const ox = overviewScale();
    const { top, height } = OVERVIEW;

    ovLabel.attr("x", size.left - 8).attr("y", top + height / 2).attr("dy", "0.35em")
      .text(data.chromInfo.chrom);

    overviewClip.attr("x", size.left).attr("y", top)
      .attr("width", size.right - size.left).attr("height", height).attr("rx", height / 2);
    ovOutline.attr("x", size.left).attr("y", top)
      .attr("width", size.right - size.left).attr("height", height).attr("rx", height / 2);

    gOvBands.selectAll("rect")
      .data(bandRows(), (d) => d.name)
      .join("rect")
      .attr("x", (d) => ox(d.start))
      .attr("width", (d) => Math.max(0.5, ox(d.end) - ox(d.start)))
      .attr("y", (d) => (d.stain === "acen" ? top + height * 0.25 : top))
      .attr("height", (d) => (d.stain === "acen" ? height * 0.5 : height))
      .style("fill", bandFill)
      .style("fill-opacity", (d) => bandOpacity(d, STAIN));
  }

  function placeOverviewBox() {
    if (ovDragging) return;                         // the user is holding it
    const ox = overviewScale();
    const [g0, g1] = x.domain().map((v) => v - data.chromInfo.offset);
    const whole = g0 <= 0 && g1 >= data.chromInfo.length;
    // whole chromosome on screen → no box (nothing to show)
    // on the way here from another chromosome → not on this one yet, no box
    const elsewhere = g1 <= 0 || g0 >= data.chromInfo.length;
    gOvBrush.call(overviewBrush.move, whole || elsewhere ? null : [ox(Math.max(0, g0)), ox(Math.min(data.chromInfo.length, g1))]);
  }

  // bands as row objects; without a cytoband file: one plain band
  function bandRows() {
    const b = data.bands;
    if (!b) return [{ name: "all", start: 0, end: data.chromInfo.length, stain: "gneg", color: null }];
    return bandRowsOf(b);
  }


  // ─────────────────────────────────────────────────────────────
  //  4b. Detail bands: full ideogram → thin strip as g goes 0 → 1
  // ─────────────────────────────────────────────────────────────
  function drawDetailBands() {
    const h = IDEOGRAM_H + (STRIP_H - IDEOGRAM_H) * g;           // shrink
    const midIdeogram = DETAIL.top + IDEOGRAM_H / 2 + 14;
    const midStrip = DETAIL.top + STRIP_H / 2;
    const mid = midIdeogram + (midStrip - midIdeogram) * g;      // and rise to the top
    const top = mid - h / 2;

    const x0 = toPx(0);
    const x1 = toPx(data.chromInfo.length);
    detailClip.attr("x", x0).attr("y", top).attr("width", x1 - x0).attr("height", h).attr("rx", h / 2);
    dtOutline.attr("x", x0).attr("y", top).attr("width", x1 - x0).attr("height", h).attr("rx", h / 2);

    const rows = bandRows();
    gDtBands.selectAll("rect")
      .data(rows, (d) => d.name)
      .join("rect")
      .attr("x", (d) => toPx(d.start))
      .attr("width", (d) => Math.max(0.5, toPx(d.end) - toPx(d.start)))
      .attr("y", (d) => (d.stain === "acen" ? top + h * 0.25 : top))
      .attr("height", (d) => (d.stain === "acen" ? h * 0.5 : h))
      .style("fill", bandFill)
      .style("fill-opacity", (d) => bandOpacity(d, STAIN));

    // Band names under the ideogram, where there's room. They fade as
    // genes take over (and are gone by halfway through the morph).
    const labelOpacity = Math.max(0, 1 - g * 2);
    const labels = labelOpacity > 0 && data.bands
      ? rows.filter((d) => toPx(d.end) - toPx(d.start) > d.name.length * 6.5 + 6 &&
                           toPx(d.end) > size.left && toPx(d.start) < size.right)
      : [];
    gBandLabels.style("opacity", labelOpacity)
      .selectAll("text")
      .data(labels, (d) => d.name)
      .join("text")
      .attr("x", (d) => (Math.max(size.left, toPx(d.start)) + Math.min(size.right, toPx(d.end))) / 2)
      .attr("y", top + h + 13)
      .text((d) => d.name);
  }


  // ─────────────────────────────────────────────────────────────
  //  4c. Genes: rise in below the strip as g goes 0 → 1
  // ─────────────────────────────────────────────────────────────
  function drawGenes() {
    layout = [];
    const genes = data.genes;
    const [g0, g1] = x.domain().map((v) => v - data.chromInfo.offset);

    // Nothing to draw yet: say why (only once genes would be showing)
    if (g === 0 || !genes) {
      gGenes.selectAll("g.gene").remove();
      status.attr("x", size.right).attr("y", DETAIL.bottom - 4)
        .style("opacity", g)
        .text(!genes && g > 0 ? (data.genesMissing ? "No gene annotation loaded (see tools/make_annotation.py)" : "Loading genes…") : "");
      return;
    }

    // ── which genes, and how wide each one is on screen (with its label)
    const detailed = (g1 - g0) / (size.right - size.left) < EXON_DETAIL_BP_PER_PX;
    const items = visibleGenes(genes, g0, g1).map((i) => {
      const x0 = Math.max(size.left - 2, toPx(genes.start[i]));
      const x1 = Math.min(size.right + 2, toPx(genes.end[i]));
      const unnamed = isUnnamed(genes.name[i]);
      const labelWidth = unnamed ? 0 : genes.name[i].length * 6.2 + 4;
      return { key: genes.id[i], i, x0, x1: Math.max(x1, x0 + labelWidth), barEnd: x1, unnamed,
               priority: unnamed ? 0 : PRIORITY[genes.type[i]] ?? 0 };
    });
    const { rows, hidden } = packGenes(items, GENE_ROWS);
    const placed = items.filter((d) => rows.has(d.key));

    // ── rows sit below the strip, and slide up into place as g → 1
    const rise = (1 - g) * 14;
    const rowTop = (r) => DETAIL.top + STRIP_H + 8 + r * ROW_H + rise;

    const groups = gGenes.style("opacity", g)
      .selectAll("g.gene")
      .data(placed, (d) => d.key)
      .join((enter) => {
        const e = enter.append("g");
        e.append("line").attr("class", "intron");
        e.append("g").attr("class", "exons");
        e.append("text").attr("class", "gene-name");
        return e;
      })
      .attr("class", (d) => `gene ${genes.type[d.i]}`)
      .attr("transform", (d) => `translate(0,${rowTop(rows.get(d.key))})`);

    // the line from gene start to end (thin when exons are drawn, a bar otherwise)
    groups.select("line.intron")
      .attr("x1", (d) => d.x0).attr("x2", (d) => Math.max(d.x0 + 1, d.barEnd))
      .attr("y1", EXON_H / 2).attr("y2", EXON_H / 2)
      .classed("body", !detailed);

    // exons: only when zoomed in enough to see them
    groups.select("g.exons")
      .selectAll("rect")
      .data((d) => (detailed ? exonsOf(d.i) : []))
      .join("rect")
      .attr("x", (e) => toPx(e[0]))
      .attr("width", (e) => Math.max(1, toPx(e[1]) - toPx(e[0])))
      .attr("y", 0).attr("height", EXON_H);

    // name (italic, as gene symbols are written) + strand arrow when detailed
    groups.select("text.gene-name")
      .attr("x", (d) => Math.max(size.left, d.x0))
      .attr("y", EXON_H + 11)
      .text((d) => (d.unnamed ? "" : genes.name[d.i] + (detailed ? (genes.strand[d.i] === "-" ? " ←" : " →") : "")));

    // keep what was drawn, for hover and click
    layout = placed.map((d) => ({ ...d, row: rows.get(d.key), y: rowTop(rows.get(d.key)) }));

    status.attr("x", size.right).attr("y", DETAIL.bottom - 4)
      .style("opacity", g)
      .text(hidden ? `+${hidden} more genes here: drag to zoom in` : "");
  }

  // [[start, end], ...] for gene i (stored flat: s0, e0, s1, e1, …)
  function exonsOf(i) {
    const flat = data.genes.exons[i];
    const out = [];
    for (let k = 0; k < flat.length; k += 2) out.push([flat[k], flat[k + 1]]);
    return out;
  }


  // ═══════════════════════════════════════════════════════════════
  //  5. Hover: a gene, or else the band under the pointer
  // ═══════════════════════════════════════════════════════════════
  function geneAt(px, py) {
    if (g < 0.5) return null;
    const hit = layout.find((d) => py >= d.y - 2 && py <= d.y + ROW_H - 2 && px >= d.x0 - 2 && px <= d.x1);
    if (!hit) return null;
    const genes = data.genes;
    return { i: hit.i, start: genes.start[hit.i], end: genes.end[hit.i] };
  }

  function onPointerMove(event) {
    if (!data || !x) return;
    const [px, py] = d3.pointer(event, svg.node());
    if (py < DETAIL.top - 4) { onHover?.(null); return hideHover(); }   // over the overview row
    onHover?.(x.invert(px));                       // dashed line in every panel
    const pos = x.invert(px) - data.chromInfo.offset;
    let html = null;

    // ── What's under the pointer, as a small table ───────────────
    //
    //      CDKN2A  · protein-coding              7q34
    //      Where    chr9:21.967–21.995 Mb        Where   138.5–143.4 Mb
    //      Length   27 kb · 3 exons              Stain   gpos50
    //      Strand   minus
    //      ID       ENSG00000147889.18
    //
    const gene = geneAt(px, py);
    if (gene) {
      const G = data.genes;
      const i = gene.i;
      const exonCount = G.exons[i].length / 2;
      const name = isUnnamed(G.name[i]) ? "unnamed gene" : `<i>${G.name[i]}</i>`;
      html = `
        <div class="readout-title">${name} <span class="muted">· ${TYPE_LABEL[G.type[i]] ?? G.type[i]}</span></div>
        <table><tbody>
          <tr><th scope="row">Where</th><td class="where">${data.chromInfo.chrom}:${mb(G.start[i], 3)}–${mb(G.end[i], 3)} Mb</td></tr>
          <tr><th scope="row">Length</th><td>${kb(Math.round((G.end[i] - G.start[i]) / 1000))} kb · ${exonCount} exon${exonCount === 1 ? "" : "s"}</td></tr>
          <tr><th scope="row">Strand</th><td>${G.strand[i] === "-" ? "minus" : "plus"}</td></tr>
          <tr><th scope="row">ID</th><td class="where">${G.id[i]}</td></tr>
        </tbody></table>
        <p class="readout-note">Click to zoom to this gene.</p>`;
    } else if (data.bands) {
      const b = data.bands;
      const k = b.start.findIndex((s, j) => s <= pos && pos < b.end[j]);
      if (k >= 0) {
        html = `
          <div class="readout-title">${data.chromInfo.chrom.replace(/^chr/, "")}${b.name[k]} <span class="muted">· cytoband</span></div>
          <table><tbody>
            <tr><th scope="row">Where</th><td class="where">${mb(b.start[k], 1)}–${mb(b.end[k], 1)} Mb</td></tr>
            <tr><th scope="row">Stain</th><td>${b.color ? `<span class="swatch band-swatch" style="background:${b.color[k]}"></span>` : ""}${b.stain[k] === "acen" ? "centromere" : b.stain[k]}</td></tr>
          </tbody></table>
          <p class="readout-note">Drag across the track to zoom in.</p>`;
      }
    }
    if (!html) return hideHover();

    readout.innerHTML = html;
    readout.classList.add("active");
    usingReadout = true;
  }

  // The readout belongs to the cohort plot too: when we're done with it,
  // hand it back in its resting state (only if we'd written to it).
  function hideHover() {
    if (!usingReadout) return;
    usingReadout = false;
    onReadoutIdle?.();
  }

  return { setData, drawWindow, showGuide };
}

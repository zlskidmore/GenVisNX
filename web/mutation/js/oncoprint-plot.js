// ═════════════════════════════════════════════════════════════════
//  oncoprint-plot.js · Drawing the oncoprint with D3 (SVG)
// ═════════════════════════════════════════════════════════════════
//
//  Three panels that share axes:
//
//            ┌──────────────────────────────────────┐
//            │ ▂▅▂▁▃█▂▁▁▂▁▃▁▁▁  mutations per sample │  TOP: same x as the grid
//            ├──────────────────────────────────────┼───────────────┐
//    42% TP53│ ■■■■■■■■■■■■■■■■■                    │███████▌       │
//    28% KRAS│ ■■■■■■          ■■■■■■■■             │█████          │  RIGHT: same y
//    20% …   │ ■   ■■  ■■■     ■   ■■      ■■■      │███            │  as the grid
//            └──────────────────────────────────────┴───────────────┘
//              samples →  (hierarchically sorted)     mutations per gene
//
//  • a CELL is one sample × gene; its colour is the mutation class
//  • a cell with 2+ mutations gets a small dot ("multi-hit")
//  • both bar charts are STACKED by class, in legend order
//
//  USE IT
//      const plot = createOncoprint(container, { onHover });
//      plot.draw(oncoprint)          the object from buildOncoprint()
//
//  Colours: CSS classes .mut-missense etc. → var(--mut-1)… (index.html),
//  so dark mode needs no JavaScript.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { CLASSES, CLASS_BY_ID } from "./consequence.js";
import { cellKey } from "./oncoprint-data.js";


// ─────────────────────────────────────────────────────────────────
//  1. Layout (pixels)
// ─────────────────────────────────────────────────────────────────
const LAYOUT = {
  labelW: 110,        // left: "42%  TP53"
  topH: 90,           // the per-sample bar chart
  gap: 6,             // between the panels
  rowH: 18,           // one gene
  rightW: 150,        // the per-gene bar chart
  rightPad: 24,       // room for the right chart's last tick label
  bottomH: 34,        // below the grid: axis + "samples" caption
  minColForLabels: 11 // columns this wide or wider get sample names
};


// ─────────────────────────────────────────────────────────────────
//  2. Stacking: { missense: 3, nonsense: 1 } → [[class, from, to], …]
// ─────────────────────────────────────────────────────────────────
//
//  Like cumsum() in R: each class starts where the previous ended.
//  Classes go in legend order, so a colour is always in the same place.
// ─────────────────────────────────────────────────────────────────
function stack(byClass) {
  const pieces = [];
  let from = 0;
  for (const c of CLASSES) {
    const n = byClass[c.id] ?? 0;
    if (n > 0) pieces.push({ classId: c.id, from, to: from + n });
    from += n;
  }
  return pieces;
}

// "Missense 3 · Nonsense 1" for tooltips
function describeClasses(byClass) {
  return CLASSES.filter((c) => byClass[c.id] > 0)
    .map((c) => `<span class="swatch mut-${c.id}"></span>${c.label} ${byClass[c.id]}`)
    .join("<br>");
}


// ─────────────────────────────────────────────────────────────────
//  3. The plot
// ─────────────────────────────────────────────────────────────────
export function createOncoprint(container) {
  // ── a. the tooltip: one <div> that follows the pointer ───────
  const tooltip = document.createElement("div");
  tooltip.className = "tooltip";
  tooltip.hidden = true;
  container.append(tooltip);

  const svg = d3.select(container).append("svg").attr("class", "oncoprint");

  function showTooltip(event, html) {
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    // keep it inside the container: flip to the left near the right edge
    const box = container.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const flip = x > box.width - 260;
    tooltip.style.left = `${flip ? x - tooltip.offsetWidth - 14 : x + 14}px`;
    tooltip.style.top = `${y + 14}px`;
  }
  function hideTooltip() { tooltip.hidden = true; }


  // ═══════════════════════════════════════════════════════════════
  //  draw(): everything, from scratch (cheap: a few thousand rects)
  // ═══════════════════════════════════════════════════════════════
  function draw(op) {
    svg.selectAll("*").remove();
    hideTooltip();                       // a tooltip from the last drawing would be stale
    const L = LAYOUT;
    const nSamples = op.samples.length;
    const nGenes = op.genes.length;

    // ── b. sizes ─────────────────────────────────────────────────
    const width = container.clientWidth;
    const gridW = Math.max(120, width - L.labelW - L.gap - L.rightW - L.rightPad);
    const colW = gridW / Math.max(1, nSamples);
    const showSampleNames = colW >= L.minColForLabels;
    const gridTop = L.topH + L.gap;
    const gridH = nGenes * L.rowH;
    const bottomH = showSampleNames ? 60 : L.bottomH;
    const height = gridTop + gridH + bottomH;
    svg.attr("width", width).attr("height", height)
       .attr("viewBox", `0 0 ${width} ${height}`);

    // ── c. scales ────────────────────────────────────────────────
    //    band scales for samples and genes (like factor levels: each
    //    gets a slot), linear scales for the two bar charts.
    const x = d3.scaleBand().domain(op.samples).range([L.labelW, L.labelW + gridW]);
    const y = d3.scaleBand().domain(op.genes.map((g) => g.gene)).range([gridTop, gridTop + gridH]);

    const maxPerSample = d3.max(op.samples, (s) => op.perSample.get(s).total) || 1;
    const yTop = d3.scaleLinear().domain([0, maxPerSample]).nice().range([L.topH, 8]);

    const maxPerGene = d3.max(op.genes, (g) => g.nMutations) || 1;
    const rightX0 = L.labelW + gridW + L.gap;
    const xRight = d3.scaleLinear().domain([0, maxPerGene]).nice().range([rightX0, rightX0 + L.rightW]);

    // a 1px gap between columns, only when columns are wide enough to spare it
    const cellGap = colW >= 4 ? 1 : 0;
    const cellW = Math.max(0.5, colW - cellGap);
    const cellH = L.rowH - 2;


    // ─────────────────────────────────────────────────────────────
    //  d. TOP: mutations per sample (stacked)
    // ─────────────────────────────────────────────────────────────
    const top = svg.append("g").attr("class", "top-bars");

    // recessive gridlines + axis on the left
    top.append("g").attr("class", "grid")
      .selectAll("line").data(yTop.ticks(3)).join("line")
      .attr("x1", L.labelW).attr("x2", L.labelW + gridW)
      .attr("y1", (d) => yTop(d)).attr("y2", (d) => yTop(d));
    top.append("g").attr("class", "axis")
      .attr("transform", `translate(${L.labelW - 4},0)`)
      .call(d3.axisLeft(yTop).ticks(3).tickSize(0).tickFormat(d3.format("d")))
      .call((g) => g.select(".domain").remove());
    top.append("text").attr("class", "panel-title")
      .attr("x", L.labelW - 30).attr("y", L.topH / 2)
      .attr("text-anchor", "end").attr("dominant-baseline", "middle")
      .text("Mutations");

    top.append("g").selectAll("g").data(op.samples).join("g")
      .attr("transform", (s) => `translate(${x(s)},0)`)
      .selectAll("rect").data((s) => stack(op.perSample.get(s).byClass)).join("rect")
      .attr("class", (p) => `mut-${p.classId}`)
      .attr("x", 0).attr("width", cellW)
      .attr("y", (p) => yTop(p.to))
      .attr("height", (p) => Math.max(0, yTop(p.from) - yTop(p.to) - (cellGap ? 0.5 : 0)));

    // hover target: the whole column height, wider than the bar itself
    top.append("g").selectAll("rect").data(op.samples).join("rect")
      .attr("class", "hit")
      .attr("x", (s) => x(s)).attr("width", colW)
      .attr("y", 0).attr("height", L.topH)
      .on("pointermove", (event, s) => {
        highlight(s, null);
        const c = op.perSample.get(s);
        showTooltip(event, `<strong>${s}</strong><br>${c.total} coding mutation${c.total === 1 ? "" : "s"}`
          + (c.total ? `<br>${describeClasses(c.byClass)}` : ""));
      })
      .on("pointerleave", () => { highlight(null, null); hideTooltip(); });


    // ─────────────────────────────────────────────────────────────
    //  e. GRID: one row per gene, one column per sample
    // ─────────────────────────────────────────────────────────────
    const grid = svg.append("g").attr("class", "cells");

    // each row's background: a light band, so "no mutation" is visible
    grid.append("g").selectAll("rect").data(op.genes).join("rect")
      .attr("class", "row-band")
      .attr("x", L.labelW).attr("width", gridW)
      .attr("y", (g) => y(g.gene) + 1).attr("height", cellH);

    // the mutations
    const cells = [...op.cells.values()];
    grid.append("g").selectAll("rect").data(cells).join("rect")
      .attr("class", (c) => `mut-${c.classId}`)
      .attr("x", (c) => x(c.sample)).attr("width", cellW)
      .attr("y", (c) => y(c.gene) + 1).attr("height", cellH);

    // multi-hit: a dot in the middle of the cell (only if there's room)
    if (colW >= 4) {
      grid.append("g").selectAll("circle").data(cells.filter((c) => c.mutations.length > 1)).join("circle")
        .attr("class", "multi-hit")
        .attr("cx", (c) => x(c.sample) + cellW / 2)
        .attr("cy", (c) => y(c.gene) + L.rowH / 2)
        .attr("r", Math.min(2.5, cellW / 3));
    }

    // ── gene labels: "42%  TP53" ─────────────────────────────────
    const labels = svg.append("g").attr("class", "gene-labels");
    labels.selectAll("text.gene").data(op.genes).join("text")
      .attr("class", "gene")
      .attr("x", L.labelW - 6).attr("y", (g) => y(g.gene) + L.rowH / 2)
      .attr("text-anchor", "end").attr("dominant-baseline", "middle")
      .text((g) => g.gene);
    labels.selectAll("text.pct").data(op.genes).join("text")
      .attr("class", "pct")
      .attr("x", 4).attr("y", (g) => y(g.gene) + L.rowH / 2)
      .attr("dominant-baseline", "middle")
      .text((g) => `${Math.round((100 * g.nSamples) / nSamples)}%`);

    // ── hover over the grid: ONE invisible rect; the pointer's
    //    position picks the sample and gene (cheaper than a target
    //    per cell, and empty cells answer too) ────────────────────
    svg.append("rect").attr("class", "hit")
      .attr("x", L.labelW).attr("y", gridTop).attr("width", gridW).attr("height", gridH)
      .on("pointermove", (event) => {
        const [px, py] = d3.pointer(event);
        const s = op.samples[Math.min(nSamples - 1, Math.floor((px - L.labelW) / colW))];
        const g = op.genes[Math.min(nGenes - 1, Math.floor((py - gridTop) / L.rowH))];
        if (!s || !g) return;
        highlight(s, g.gene);
        const cell = op.cells.get(cellKey(s, g.gene));
        const body = cell
          ? cell.mutations.map((m) =>
              `<span class="swatch mut-${m.classId}"></span>${CLASS_BY_ID[m.classId].label}`
              + `${m.hgvsp ? ` <strong>${m.hgvsp}</strong>` : ""}`
              + `<br><span class="muted">${m.chrom}:${m.pos} ${m.ref}>${m.alt}</span>`).join("<br>")
          : `<span class="muted">No coding mutation</span>`;
        showTooltip(event, `<strong>${s}</strong> · <em>${g.gene}</em><br>${body}`);
      })
      .on("pointerleave", () => { highlight(null, null); hideTooltip(); });


    // ─────────────────────────────────────────────────────────────
    //  f. RIGHT: mutations per gene (stacked)
    // ─────────────────────────────────────────────────────────────
    const right = svg.append("g").attr("class", "right-bars");
    right.append("g").attr("class", "grid")
      .selectAll("line").data(xRight.ticks(3)).join("line")
      .attr("x1", (d) => xRight(d)).attr("x2", (d) => xRight(d))
      .attr("y1", gridTop).attr("y2", gridTop + gridH);
    right.append("g").attr("class", "axis")
      .attr("transform", `translate(0,${gridTop + gridH + 2})`)
      .call(d3.axisBottom(xRight).ticks(3).tickSize(0).tickFormat(d3.format("d")))
      .call((g) => g.select(".domain").remove());
    right.append("text").attr("class", "panel-title")
      .attr("x", rightX0).attr("y", gridTop - 6)
      .text("Mutations per gene");

    right.append("g").selectAll("g").data(op.genes).join("g")
      .attr("transform", (g) => `translate(0,${y(g.gene) + 3})`)
      .selectAll("rect").data((g) => stack(g.byClass)).join("rect")
      .attr("class", (p) => `mut-${p.classId}`)
      .attr("x", (p) => xRight(p.from))
      .attr("width", (p) => Math.max(0, xRight(p.to) - xRight(p.from) - 1))
      .attr("height", L.rowH - 6);

    right.append("g").selectAll("rect").data(op.genes).join("rect")
      .attr("class", "hit")
      .attr("x", rightX0).attr("width", L.rightW)
      .attr("y", (g) => y(g.gene)).attr("height", L.rowH)
      .on("pointermove", (event, g) => {
        highlight(null, g.gene);
        const pct = Math.round((100 * g.nSamples) / nSamples);
        showTooltip(event, `<em><strong>${g.gene}</strong></em><br>`
          + `mutated in ${g.nSamples} of ${nSamples} samples (${pct}%)<br>`
          + `${g.nMutations} mutation${g.nMutations === 1 ? "" : "s"}:<br>${describeClasses(g.byClass)}`);
      })
      .on("pointerleave", () => { highlight(null, null); hideTooltip(); });


    // ─────────────────────────────────────────────────────────────
    //  g. Below the grid: sample names, or a caption if too narrow
    // ─────────────────────────────────────────────────────────────
    const below = svg.append("g").attr("class", "axis");
    if (showSampleNames) {
      below.selectAll("text").data(op.samples).join("text")
        .attr("transform", (s) => `translate(${x(s) + colW / 2},${gridTop + gridH + 6}) rotate(-90)`)
        .attr("text-anchor", "end").attr("dominant-baseline", "middle")
        .text((s) => s);
    } else {
      below.append("text")
        .attr("x", L.labelW).attr("y", gridTop + gridH + 16)
        .text(`${nSamples} samples, sorted by the genes above (hover for names) →`);
    }


    // ─────────────────────────────────────────────────────────────
    //  h. The hover highlight: an outline round the column and/or row
    // ─────────────────────────────────────────────────────────────
    const hl = svg.append("g").attr("class", "highlight").attr("pointer-events", "none");
    const colBox = hl.append("rect").attr("y", 0).attr("height", gridTop + gridH).attr("hidden", true);
    const rowBox = hl.append("rect").attr("x", 0).attr("height", L.rowH)
      .attr("width", rightX0 + L.rightW).attr("hidden", true);

    function highlight(sample, gene) {
      colBox.attr("hidden", sample ? null : true);
      if (sample) colBox.attr("x", x(sample) - 0.5).attr("width", colW);
      rowBox.attr("hidden", gene ? null : true);
      if (gene) rowBox.attr("y", y(gene));
    }
  }

  return { draw };
}

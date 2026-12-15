// ═════════════════════════════════════════════════════════════════
//  gene-bars.js · One diverging bar per gene (D3)
// ═════════════════════════════════════════════════════════════════
//
//                   ◄ Subclonal         Clonal ►
//      TET2    ░▒▒▒▒▒▒▒▒▒▒▒▒│███████████████████▓▓      45
//      DNMT3A        ▒▒▒▒▒▒▒│███████████████▓           38
//      NRAS    ░▒▒▒▒▒▒▒▒▒▒▒▒│████                       17
//                           0
//
//  The question the page asks is "early or late?", so the two answers
//  point AWAY from one line, and you compare lengths, not colours. Both
//  sides use the same scale: one subject is the same width either way.
//
//  USE IT
//      const bars = createGeneBars(element, { onHover(row) {}, onSelect(row) {} });
//      bars.update(rows, { animate: true, selected: "TET2" });   rows: chooseRows(…) in clonal-data.js
//
//  A click (or Enter, on a row with keyboard focus) calls onSelect; the
//  page decides what's selected and passes it back to update().
//
//  The colours are CSS classes (.st-clonal, …) in index.html, so the
//  light / dark switch reaches them.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { barPieces, extent } from "./clonal-data.js";
import { reducedMotion } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Sizes (px)
// ─────────────────────────────────────────────────────────────────
const LAYOUT = {
  rowHeight: 24,         // one gene
  barHeight: 15,         // its bar, centred in the row
  nameWidth: 96,         // the gene names, on the left
  totalWidth: 56,        // "45", on the right
  top: 38,               // the side labels and the axis
  bottom: 8,
  duration: 450,         // ms, for a cohort or sort change
};


// ─────────────────────────────────────────────────────────────────
//  2. The plot
// ─────────────────────────────────────────────────────────────────
export function createGeneBars(container, { onHover = () => {}, onSelect = () => {} } = {}) {
  const svg = d3.select(container).append("svg").attr("class", "gene-bars");

  // ── the layers, back to front ─────────────────────────────────
  const axisLayer = svg.append("g").attr("class", "axis");
  const sideLabels = svg.append("g").attr("class", "side-labels");
  const rowsLayer = svg.append("g").attr("class", "rows");
  const middle = svg.append("line").attr("class", "middle");

  sideLabels.append("text").attr("class", "left").text("◄ Subclonal");
  sideLabels.append("text").attr("class", "right").text("Clonal ►");

  let hoveredGene = null;

  // ── draw (or move to) these rows ──────────────────────────────
  function update(rows, { animate = false, selected = null } = {}) {
    const width = container.clientWidth || 700;
    const height = LAYOUT.top + rows.length * LAYOUT.rowHeight + LAYOUT.bottom;
    svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

    // ── a. one scale for both sides: subjects → px ────────────────
    //      at least 1 each way, so an empty side still has room
    const [left, right] = extent(rows);
    const x = d3.scaleLinear()
      .domain([-Math.max(left, 1), Math.max(right, 1)])
      .range([LAYOUT.nameWidth, width - LAYOUT.totalWidth]);
    const y = (i) => LAYOUT.top + i * LAYOUT.rowHeight;
    const t = animate && !reducedMotion()
      ? svg.transition().duration(LAYOUT.duration)
      : null;
    const move = (selection) => (t ? selection.transition(t) : selection);

    // ── b. the axis: counts either side of 0, no minus signs ──────
    const axis = d3.axisTop(x).ticks(Math.max(2, Math.floor(width / 90)))
      .tickFormat((d) => d3.format("d")(Math.abs(d)))
      .tickSize(-(rows.length * LAYOUT.rowHeight));
    move(axisLayer.attr("transform", `translate(0, ${LAYOUT.top - 4})`)).call(axis);
    axisLayer.select(".domain").remove();

    sideLabels.select(".left").attr("x", x(0) - 8).attr("y", 12).attr("text-anchor", "end");
    sideLabels.select(".right").attr("x", x(0) + 8).attr("y", 12).attr("text-anchor", "start");
    move(middle).attr("x1", x(0)).attr("x2", x(0))
      .attr("y1", LAYOUT.top - 6).attr("y2", height - LAYOUT.bottom);

    // ── c. one group per gene, keyed by name so it can move ───────
    const groups = rowsLayer.selectAll("g.gene-row")
      .data(rows, (d) => d.gene)
      .join(
        (enter) => {
          const g = enter.append("g").attr("class", "gene-row")
            .attr("transform", (d, i) => `translate(0, ${y(i)})`)
            .attr("tabindex", 0)
            .attr("opacity", t ? 0 : 1);
          g.append("rect").attr("class", "row-hit");                    // the whole row is hoverable
          g.append("text").attr("class", "gene-name").attr("dy", "0.32em");
          g.append("text").attr("class", "gene-total").attr("dy", "0.32em");
          g.append("g").attr("class", "pieces");
          return g;
        },
        (updateSel) => updateSel,
        (exit) => (t ? exit.transition(t).attr("opacity", 0).remove() : exit.remove()),
      );

    move(groups).attr("transform", (d, i) => `translate(0, ${y(i)})`).attr("opacity", 1);
    groups.attr("aria-label", (d) => `${d.gene}: ${d.counts.clonal} of ${d.n} subjects clonal`);

    groups.select(".row-hit")
      .attr("x", 0).attr("width", width).attr("height", LAYOUT.rowHeight);
    groups.select(".gene-name")
      .attr("x", LAYOUT.nameWidth - 10).attr("y", LAYOUT.rowHeight / 2).text((d) => d.gene);
    groups.select(".gene-total")
      .attr("x", width - LAYOUT.totalWidth + 10).attr("y", LAYOUT.rowHeight / 2).text((d) => d.n);

    // ── d. the pieces of each bar, keyed by status ────────────────
    const barY = (LAYOUT.rowHeight - LAYOUT.barHeight) / 2;
    groups.select(".pieces").selectAll("rect")
      .data((d) => barPieces(d.counts), (p) => p.status)
      .join(
        (enter) => enter.append("rect")
          .attr("class", (p) => `piece st-${p.status}`)
          .attr("y", barY).attr("height", LAYOUT.barHeight)
          .attr("x", x(0)).attr("width", 0),                           // grow from the middle
        (updateSel) => updateSel,
        (exit) => (t ? exit.transition(t).attr("width", 0).attr("x", x(0)).remove() : exit.remove()),
      )
      .call((rects) => move(rects)
        .attr("x", (p) => x(p.from))
        .attr("width", (p) => Math.max(0, x(p.to) - x(p.from))));

    // ── e. hover (or keyboard focus) → the readout ────────────────
    groups
      .on("pointerenter focus", (event, d) => setHover(d))
      .on("pointerleave blur", () => setHover(null));
    groups.classed("hovered", (d) => d.gene === hoveredGene);

    // ── f. click or Enter → select; the selected row stays marked ──
    groups
      .on("click", (event, d) => onSelect(d))
      .on("keydown", (event, d) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();                                    // Space would scroll
          onSelect(d);
        }
      });
    groups.classed("selected", (d) => d.gene === selected)
      .attr("aria-pressed", (d) => String(d.gene === selected))
      .attr("role", "button");
  }

  function setHover(row) {
    hoveredGene = row?.gene ?? null;
    rowsLayer.selectAll("g.gene-row").classed("hovered", (d) => d.gene === hoveredGene);
    onHover(row);
  }

  return { update };
}

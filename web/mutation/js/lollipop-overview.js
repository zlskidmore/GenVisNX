// ═════════════════════════════════════════════════════════════════
//  lollipop-overview.js · The whole gene, small, under the lollipop plot
// ═════════════════════════════════════════════════════════════════
//
//          ╷   ╷ ╷    ╷                   a tick per position with variants
//      ──▮▮─┌──▮▮▮─▮▮──┐───▮▮▮──▮▮──      the gene
//           └──────────┘                  the box: what the plot shows
//
//  Drag to draw a box, slide it, or pull its edges; click outside it to
//  see the whole gene again. (d3.brushX does all of that.)
//
//  USE IT
//      const overview = createOverview(container, { margin, onWindow });
//      overview.draw(lp, model, axis, view)        view: [from, to), or null
//      onWindow(view | null, done)                 done: you've let go
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { clampView, exonParts } from "./gene-model.js";

const HEIGHT = 44;
const MID = HEIGHT / 2;                              // the gene's line
const EXON_H = { cds: 10, utr: 6 };
const TICK = { from: 8, to: 14 };                    // px from the line, above or below it


//  margin   { left, right }: the plot's own, so the two line up
export function createOverview(container, { margin, onWindow }) {
  // ── 1. The layers (made once) ────────────────────────────────────
  const svg = d3.select(container).append("svg").attr("class", "lollipop lollipop-overview");
  const line = svg.append("g").attr("class", "gene-line").append("line");
  const gTicks = svg.append("g").attr("class", "ticks");
  const gExons = svg.append("g").attr("class", "exons");
  const gBrush = svg.append("g").attr("class", "brush");

  let axis = null;
  let plotW = 0;
  let dragging = false;

  // ── 2. The box ───────────────────────────────────────────────────
  //    We also move the box ourselves (draw, below). Only a move by a
  //    PERSON has a sourceEvent, and only that changes the plot.
  const brush = d3.brushX().on("start brush end", (event) => {
    if (!event.sourceEvent) return;
    dragging = event.type !== "end";
    if (event.type === "start") return;
    const view = event.selection?.map((px) => axis.toPos((px - margin.left) / plotW));
    onWindow(view ? clampView(view, axis) : null, !dragging);
  });

  // ── 3. Draw ──────────────────────────────────────────────────────
  function draw(lp, model, newAxis, view) {
    if (dragging) return;                            // it's under your hand: leave it alone
    axis = newAxis;
    const width = container.clientWidth;
    plotW = Math.max(200, width - margin.left - margin.right);
    const x = (pos0) => margin.left + axis.toU(pos0) * plotW;
    svg.attr("width", width).attr("height", HEIGHT).attr("viewBox", `0 0 ${width} ${HEIGHT}`);

    // ── a. the gene ───────────────────────────────────────────────
    line.attr("x1", x(axis.start)).attr("x2", x(axis.end)).attr("y1", MID).attr("y2", MID);
    gExons.selectAll("rect").data(exonParts(model)).join("rect")
      .attr("class", (p) => `exon ${p.kind}`)
      .attr("x", (p) => x(p.start)).attr("width", (p) => Math.max(1, x(p.end) - x(p.start)))
      .attr("y", (p) => MID - EXON_H[p.kind] / 2).attr("height", (p) => EXON_H[p.kind]);

    // ── b. a tick per site, on its own side of the gene ───────────
    const sign = (s) => (s.side === "up" ? -1 : 1);
    gTicks.selectAll("line").data(lp.sites).join("line")
      .attr("x1", (s) => x(s.pos0 + 0.5)).attr("x2", (s) => x(s.pos0 + 0.5))
      .attr("y1", (s) => MID + sign(s) * TICK.from).attr("y2", (s) => MID + sign(s) * TICK.to);

    // ── c. the box ────────────────────────────────────────────────
    brush.extent([[margin.left, 2], [margin.left + plotW, HEIGHT - 2]]);
    gBrush.call(brush).call(brush.move, view ? view.map(x) : null);
  }

  return { draw };
}

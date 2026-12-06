// ═════════════════════════════════════════════════════════════════
//  oncoprint-plot.js · Drawing the oncoprint with D3 (SVG), animated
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
//      const plot = createOncoprint(container, { onGeneClick });
//      plot.draw(oncoprint)                      first drawing, a resize: no animation
//      plot.draw(oncoprint, { animate: true })   a new cohort: everything MOVES there
//      plot.draw(oncoprint, { selectedGene })    that gene's label is marked
//
//  CLICKING A GENE (its label, its row, or its bar) calls
//  onGeneClick("TP53"): the page opens that gene's lollipop plot.
//
//  Colours: CSS classes .mut-missense etc. → var(--mut-1)… (index.html),
//  so dark mode needs no JavaScript.
//
// ─────────────────────────────────────────────────────────────────
//  HOW THE ANIMATION WORKS
// ─────────────────────────────────────────────────────────────────
//
//  1. KEYED JOINS: D3 remembers which element is which sample.
//
//       .data(op.samples, (s) => s)          ← the key: the sample ID
//
//     Next time draw() runs, D3 matches the new list against the
//     elements already on screen BY KEY and splits them three ways
//     (like merge(old, new, all = TRUE) in R, then asking which side
//     each row came from):
//
//       enter    in the new data only   → new elements, faded in
//       update   in both                → existing elements, MOVED
//       exit     in the old data only   → faded out, then removed
//
//     Without a key, D3 would match by position: element 1 = sample 1,
//     whoever that is now, and every column would just repaint.
//
//  2. STAGES: a cohort change moves almost everything at once, which
//     reads as noise. So it happens in three steps:
//
//       time →  0        EXIT        EXIT+ROWS               end
//               ├─ 1 ────┼─ 2 ───────┼─ 3 ─────────────────────┤
//               │ leaving │ gene rows │ columns slide into their │
//               │ samples │ reorder;  │ new order, one after the │
//               │ fade    │ right bars│ other (the CASCADE); top │
//               │         │ rescale   │ bars grow to new heights │
//
//     Each column starts a little after the one to its left:
//         delay = start of stage 3 + (column index × stagger)
//
//  3. NAMED TRANSITIONS: an element can move in y (stage 2) and in x
//     (stage 3) without one cancelling the other, because each has its
//     own name: .transition("rows") and .transition("cols").
//
//  4. INTERRUPTIONS: a click mid-animation stops every transition where
//     it is, and the new one starts from there. No jumps.
//
//  5. REDUCED MOTION: if the computer asks for less motion (a system
//     setting), every change is instant.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { CLASSES, CLASS_BY_ID } from "./consequence.js";
import { cellKey } from "./oncoprint-data.js";


// ─────────────────────────────────────────────────────────────────
//  1. Layout (pixels) and timing (milliseconds)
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

const TIME = {
  exit: 220,          // stage 1: leaving samples / genes fade
  rows: 380,          // stage 2: gene rows move
  cols: 480,          // stage 3: one column's slide…
  spread: 520,        // …and the cascade: first column to last column starts
};

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;


// ─────────────────────────────────────────────────────────────────
//  2. Stacking: { missense: 3, nonsense: 1 } → [{ classId, from, to }, …]
// ─────────────────────────────────────────────────────────────────
//
//  Like cumsum() in R: each class starts where the previous ended.
//  Classes go in legend order, so a colour is always in the same place.
//  `owner` (the sample or gene) travels with each piece, so a piece
//  knows which column's delay to use.
// ─────────────────────────────────────────────────────────────────
function stack(byClass, owner) {
  const pieces = [];
  let from = 0;
  for (const c of CLASSES) {
    const n = byClass[c.id] ?? 0;
    if (n > 0) pieces.push({ owner, classId: c.id, from, to: from + n });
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
export function createOncoprint(container, { onGeneClick = null } = {}) {
  // ── a. the tooltip: one <div> that follows the pointer ───────
  const tooltip = document.createElement("div");
  tooltip.className = "tooltip";
  tooltip.hidden = true;
  container.append(tooltip);

  function showTooltip(event, html) {
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    // keep it inside the container: flip to the left near the right edge
    const box = container.getBoundingClientRect();
    const px = event.clientX - box.left;
    const py = event.clientY - box.top;
    const flip = px > box.width - 260;
    tooltip.style.left = `${flip ? px - tooltip.offsetWidth - 14 : px + 14}px`;
    tooltip.style.top = `${py + 14}px`;
  }
  function hideTooltip() { tooltip.hidden = true; }

  // ── b. the SVG and its layers, made ONCE ─────────────────────
  //    Elements now live from one draw to the next (that's what lets
  //    them move), so each kind of mark gets a permanent layer.
  //    Order = paint order: later layers draw on top.
  const svg = d3.select(container).append("svg").attr("class", "oncoprint");
  const layer = (name) => svg.append("g").attr("class", name);

  const topGrid = layer("grid");
  const topAxis = layer("axis");
  const topBars = layer("top-bars");
  const rowBands = layer("row-bands");
  const cellLayer = layer("cells");
  const dotLayer = layer("multi-hits");
  const labelLayer = layer("gene-labels");
  const rightGrid = layer("grid");
  const rightAxis = layer("axis");
  const rightBars = layer("right-bars");
  const belowLayer = layer("axis below");
  const titles = layer("titles");
  const hitLayer = layer("hits");                   // invisible hover targets
  const hl = layer("highlight").attr("pointer-events", "none");

  const topTitle = titles.append("text").attr("class", "panel-title")
    .attr("text-anchor", "end").attr("dominant-baseline", "middle").text("Mutations");
  const rightTitle = titles.append("text").attr("class", "panel-title").text("Mutations per gene");
  const colBox = hl.append("rect").attr("hidden", true);
  const rowBox = hl.append("rect").attr("hidden", true);


  // ═══════════════════════════════════════════════════════════════
  //  draw(): join the new oncoprint onto what's on screen
  // ═══════════════════════════════════════════════════════════════
  function draw(op, { animate = false, selectedGene = null } = {}) {
    const motion = animate && !reducedMotion();
    const L = LAYOUT;
    const nSamples = op.samples.length;
    const nGenes = op.genes.length;

    // ── c. stop whatever was still moving, drop what was leaving ──
    //    interrupt() freezes a transition where it is; the new ones
    //    below start from there. Elements that were fading out are
    //    removed outright (their fade would never finish now).
    svg.selectAll("*").interrupt("fade").interrupt("rows").interrupt("cols");
    svg.selectAll(".exiting").remove();
    hideTooltip();

    // ── d. sizes ─────────────────────────────────────────────────
    const width = container.clientWidth;
    const gridW = Math.max(120, width - L.labelW - L.gap - L.rightW - L.rightPad);
    const colW = gridW / Math.max(1, nSamples);
    const showSampleNames = colW >= L.minColForLabels;
    const gridTop = L.topH + L.gap;
    const gridH = nGenes * L.rowH;
    const height = gridTop + gridH + (showSampleNames ? 60 : L.bottomH);
    svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

    // ── e. scales ────────────────────────────────────────────────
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
    const barH = L.rowH - 6;

    // ── f. timing: when each stage starts, and each column's delay ─
    const start = { rows: TIME.exit, cols: TIME.exit + TIME.rows };
    const column = new Map(op.samples.map((s, i) => [s, i]));
    const stagger = nSamples > 1 ? TIME.spread / (nSamples - 1) : 0;
    const colDelay = (sample) => start.cols + (column.get(sample) ?? 0) * stagger;

    // ── g. three helpers that make "animate or not" one switch ────
    //    move()    a transition when animating, else the selection
    //              itself (same .attr/.style API, applied at once)
    //    hidden()  a new element's starting opacity
    //    leave()   fade out, then remove (or remove at once)
    const move = (sel, name, delay, duration) => (motion
      ? sel.transition(name).delay(delay).duration(duration).ease(d3.easeCubicInOut)
      : sel);
    const hidden = motion ? 0 : 1;
    const leave = (exit) => {
      exit.classed("exiting", true);
      if (motion) exit.transition("fade").duration(TIME.exit).style("opacity", 0).remove();
      else exit.remove();
    };


    // ─────────────────────────────────────────────────────────────
    //  h. TOP: mutations per sample (stacked), one <g> per sample
    // ─────────────────────────────────────────────────────────────
    //    The column's <g> carries x (stage 3, cascading); its rects
    //    carry the heights (also stage 3, so a bar grows as it lands).
    const columns = topBars.selectAll("g.col")
      .data(op.samples, (s) => s)
      .join(
        (enter) => enter.append("g").attr("class", "col")
          .attr("transform", (s) => `translate(${x(s)},0)`)
          .style("opacity", hidden),
        (update) => update,
        (exit) => leave(exit),
      );
    move(columns, "cols", colDelay, TIME.cols)
      .attr("transform", (s) => `translate(${x(s)},0)`)
      .style("opacity", 1);

    const segments = columns.selectAll("rect")
      .data((s) => stack(op.perSample.get(s).byClass, s), (p) => p.classId)
      .join(
        (enter) => enter.append("rect")
          .attr("class", (p) => `mut-${p.classId}`)
          .attr("y", yTop(0)).attr("height", 0),          // grows up from the baseline
        (update) => update,
        (exit) => {                                       // a class this sample no longer has
          exit.classed("exiting", true);
          move(exit, "cols", (p) => colDelay(p.owner), TIME.cols)
            .attr("y", yTop(0)).attr("height", 0).remove();
        },
      );
    move(segments, "cols", (p) => colDelay(p.owner), TIME.cols)
      .attr("width", cellW)
      .attr("y", (p) => yTop(p.to))
      .attr("height", (p) => Math.max(0, yTop(p.from) - yTop(p.to) - (cellGap ? 0.5 : 0)));

    // the axis and gridlines rescale in stage 2, ahead of the bars
    topGrid.selectAll("line").data(yTop.ticks(3)).join("line")
      .attr("x1", L.labelW).attr("x2", L.labelW + gridW)
      .attr("y1", (d) => yTop(d)).attr("y2", (d) => yTop(d));
    move(topAxis.attr("transform", `translate(${L.labelW - 4},0)`), "rows", start.rows, TIME.rows)
      .call(d3.axisLeft(yTop).ticks(3).tickSize(0).tickFormat(d3.format("d")));
    topTitle.attr("x", L.labelW - 30).attr("y", L.topH / 2);


    // ─────────────────────────────────────────────────────────────
    //  i. GRID: row bands, cells, multi-hit dots
    // ─────────────────────────────────────────────────────────────
    //    Rows (bands, and every cell's y) move in stage 2.
    //    Cells' x moves in stage 3 with their column.
    const bands = rowBands.selectAll("rect")
      .data(op.genes, (g) => g.gene)
      .join(
        (enter) => enter.append("rect").attr("class", "row-band")
          .attr("y", (g) => y(g.gene) + 1).style("opacity", hidden),
        (update) => update,
        (exit) => leave(exit),
      );
    bands.attr("x", L.labelW).attr("height", cellH);
    move(bands, "rows", start.rows, TIME.rows)
      .attr("y", (g) => y(g.gene) + 1)
      .attr("width", gridW)
      .style("opacity", 1);

    const cellData = [...op.cells.values()];
    const cells = cellLayer.selectAll("rect")
      .data(cellData, (c) => cellKey(c.sample, c.gene))
      .join(
        (enter) => enter.append("rect")
          .attr("x", (c) => x(c.sample)).attr("y", (c) => y(c.gene) + 1)
          .attr("width", cellW).attr("height", cellH)
          .style("opacity", hidden),
        (update) => update,
        (exit) => leave(exit),
      )
      .attr("class", (c) => `mut-${c.classId}`);
    move(cells, "rows", start.rows, TIME.rows).attr("y", (c) => y(c.gene) + 1);
    move(cells, "cols", (c) => colDelay(c.sample), TIME.cols)
      .attr("x", (c) => x(c.sample))
      .attr("width", cellW)
      .style("opacity", 1);

    // multi-hit: a dot in the middle of the cell (only if there's room)
    const dotR = Math.min(2.5, cellW / 3);
    const dots = dotLayer.selectAll("circle")
      .data(colW >= 4 ? cellData.filter((c) => c.mutations.length > 1) : [],
            (c) => cellKey(c.sample, c.gene))
      .join(
        (enter) => enter.append("circle").attr("class", "multi-hit")
          .attr("cx", (c) => x(c.sample) + cellW / 2).attr("cy", (c) => y(c.gene) + L.rowH / 2)
          .attr("r", dotR).style("opacity", hidden),
        (update) => update,
        (exit) => leave(exit),
      );
    move(dots, "rows", start.rows, TIME.rows).attr("cy", (c) => y(c.gene) + L.rowH / 2);
    move(dots, "cols", (c) => colDelay(c.sample), TIME.cols)
      .attr("cx", (c) => x(c.sample) + cellW / 2)
      .attr("r", dotR)
      .style("opacity", 1);


    // ─────────────────────────────────────────────────────────────
    //  j. Gene labels: "42%  TP53", moving with their rows
    // ─────────────────────────────────────────────────────────────
    const labelRows = labelLayer.selectAll("g.label")
      .data(op.genes, (g) => g.gene)
      .join(
        (enter) => {
          const g = enter.append("g").attr("class", "label")
            .attr("transform", (d) => `translate(0,${y(d.gene) + L.rowH / 2})`)
            .style("opacity", hidden);
          g.append("text").attr("class", "pct").attr("x", 4).attr("dominant-baseline", "middle");
          g.append("text").attr("class", "gene").attr("text-anchor", "end").attr("dominant-baseline", "middle")
            .text((d) => d.gene);
          return g;
        },
        (update) => update,
        (exit) => leave(exit),
      );
    labelRows.select("text.gene").attr("x", L.labelW - 6);
    labelRows.classed("selected", (g) => g.gene === selectedGene);     // its lollipop is open
    labelRows.select("text.pct").text((g) => `${Math.round((100 * g.nSamples) / Math.max(1, nSamples))}%`);
    move(labelRows, "rows", start.rows, TIME.rows)
      .attr("transform", (g) => `translate(0,${y(g.gene) + L.rowH / 2})`)
      .style("opacity", 1);


    // ─────────────────────────────────────────────────────────────
    //  k. RIGHT: mutations per gene (stacked), moving with their rows
    // ─────────────────────────────────────────────────────────────
    const geneBars = rightBars.selectAll("g.bar")
      .data(op.genes, (g) => g.gene)
      .join(
        (enter) => enter.append("g").attr("class", "bar")
          .attr("transform", (g) => `translate(0,${y(g.gene) + 3})`)
          .style("opacity", hidden),
        (update) => update,
        (exit) => leave(exit),
      );
    move(geneBars, "rows", start.rows, TIME.rows)
      .attr("transform", (g) => `translate(0,${y(g.gene) + 3})`)
      .style("opacity", 1);

    const pieces = geneBars.selectAll("rect")
      .data((g) => stack(g.byClass, g.gene), (p) => p.classId)
      .join(
        (enter) => enter.append("rect")
          .attr("class", (p) => `mut-${p.classId}`)
          .attr("x", rightX0).attr("width", 0).attr("height", barH),
        (update) => update,
        (exit) => {
          exit.classed("exiting", true);
          move(exit, "rows", start.rows, TIME.rows).attr("width", 0).remove();
        },
      );
    move(pieces, "rows", start.rows, TIME.rows)
      .attr("x", (p) => xRight(p.from))
      .attr("width", (p) => Math.max(0, xRight(p.to) - xRight(p.from) - 1))
      .attr("height", barH);

    rightGrid.selectAll("line").data(xRight.ticks(3)).join("line")
      .attr("x1", (d) => xRight(d)).attr("x2", (d) => xRight(d))
      .attr("y1", gridTop).attr("y2", gridTop + gridH);
    move(rightAxis.attr("transform", `translate(0,${gridTop + gridH + 2})`), "rows", start.rows, TIME.rows)
      .call(d3.axisBottom(xRight).ticks(3).tickSize(0).tickFormat(d3.format("d")));
    rightTitle.attr("x", rightX0).attr("y", gridTop - 6);


    // ─────────────────────────────────────────────────────────────
    //  l. Below the grid: sample names (moving with their columns),
    //     or a caption if the columns are too narrow for names
    // ─────────────────────────────────────────────────────────────
    const nameY = gridTop + gridH + 6;
    const names = belowLayer.selectAll("text.sample")
      .data(showSampleNames ? op.samples : [], (s) => s)
      .join(
        (enter) => enter.append("text").attr("class", "sample")
          .attr("text-anchor", "end").attr("dominant-baseline", "middle")
          .attr("transform", (s) => `translate(${x(s) + colW / 2},${nameY}) rotate(-90)`)
          .style("opacity", hidden)
          .text((s) => s),
        (update) => update,
        (exit) => leave(exit),
      );
    move(names, "cols", colDelay, TIME.cols)
      .attr("transform", (s) => `translate(${x(s) + colW / 2},${nameY}) rotate(-90)`)
      .style("opacity", 1);

    belowLayer.selectAll("text.caption")
      .data(showSampleNames ? [] : [nSamples])
      .join("text").attr("class", "caption")
      .attr("x", L.labelW).attr("y", gridTop + gridH + 16)
      .text((n) => `${n} samples, sorted by the genes above (hover for names) →`);


    // ─────────────────────────────────────────────────────────────
    //  m. Hover: invisible targets, rebuilt every draw
    // ─────────────────────────────────────────────────────────────
    //    These never animate (they're invisible), so the simplest
    //    thing is to throw them away and make them again for the
    //    new layout.
    hitLayer.selectAll("*").remove();
    hitLayer.classed("clickable", !!onGeneClick);
    const clickHint = onGeneClick ? `<br><span class="muted">Click: this gene's lollipop plot</span>` : "";
    const openGene = (gene) => { hideTooltip(); onGeneClick?.(gene); };

    // ── the top bars: one target per column, the full panel height ─
    hitLayer.append("g").selectAll("rect").data(op.samples).join("rect")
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

    // ── the grid: ONE target; the pointer's position picks the cell
    //    (cheaper than a target per cell, and empty cells answer too)
    hitLayer.append("rect").attr("class", "hit")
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
        showTooltip(event, `<strong>${s}</strong> · <em>${g.gene}</em><br>${body}${clickHint}`);
      })
      .on("pointerleave", () => { highlight(null, null); hideTooltip(); })
      .on("click", (event) => {
        const g = op.genes[Math.floor((d3.pointer(event)[1] - gridTop) / L.rowH)];
        if (g) openGene(g.gene);
      });

    // ── the right bars: one target per gene row ──────────────────
    hitLayer.append("g").selectAll("rect").data(op.genes).join("rect")
      .attr("class", "hit")
      .attr("x", rightX0).attr("width", L.rightW)
      .attr("y", (g) => y(g.gene)).attr("height", L.rowH)
      .on("pointermove", (event, g) => {
        highlight(null, g.gene);
        const pct = Math.round((100 * g.nSamples) / nSamples);
        showTooltip(event, `<em><strong>${g.gene}</strong></em><br>`
          + `mutated in ${g.nSamples} of ${nSamples} samples (${pct}%)<br>`
          + `${g.nMutations} mutation${g.nMutations === 1 ? "" : "s"}:<br>${describeClasses(g.byClass)}${clickHint}`);
      })
      .on("pointerleave", () => { highlight(null, null); hideTooltip(); })
      .on("click", (event, g) => openGene(g.gene));

    // ── the gene labels: one target per row, a real button for the
    //    keyboard too (Tab to it, Enter opens the lollipop plot) ──
    hitLayer.append("g").selectAll("rect").data(op.genes).join("rect")
      .attr("class", "hit gene-hit")
      .attr("x", 0).attr("width", L.labelW).attr("y", (g) => y(g.gene)).attr("height", L.rowH)
      .attr("tabindex", onGeneClick ? 0 : null).attr("role", onGeneClick ? "button" : null)
      .attr("aria-label", (g) => `${g.gene}: open its lollipop plot`)
      .on("pointermove", (event, g) => {
        highlight(null, g.gene);
        showTooltip(event, `<em><strong>${g.gene}</strong></em>${clickHint}`);
      })
      .on("pointerleave", () => { highlight(null, null); hideTooltip(); })
      .on("click", (event, g) => openGene(g.gene))
      .on("keydown", (event, g) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openGene(g.gene); }
      });


    // ─────────────────────────────────────────────────────────────
    //  n. The hover highlight: an outline round the column and/or row
    // ─────────────────────────────────────────────────────────────
    colBox.attr("y", 0).attr("height", gridTop + gridH).attr("hidden", true);
    rowBox.attr("x", 0).attr("height", L.rowH).attr("width", rightX0 + L.rightW).attr("hidden", true);

    function highlight(sample, gene) {
      colBox.attr("hidden", sample ? null : true);
      if (sample) colBox.attr("x", x(sample) - 0.5).attr("width", colW);
      rowBox.attr("hidden", gene ? null : true);
      if (gene) rowBox.attr("y", y(gene));
    }
  }

  return { draw };
}

// ═════════════════════════════════════════════════════════════════
//  lollipop-plot.js · One gene, its structure, and where its variants fall
// ═════════════════════════════════════════════════════════════════
//
//      samples
//        6 ┤          ●  R175H              protein-changing variants,
//          │      •   │      ●              coloured by class
//        1 ┤  •   │   │   •  │
//            ─┄┄──▬▮▮──▮▮▮▮──▮▮▮▮▮───▮▮▬┄┄─  the gene: CDS tall, UTR short,
//              5′ │   12  │ 11 …   │    3′    intron a line, flanks dashed
//        1 ┤      ∘       ∘        ∘        everything else, in one ink
//          │                                (intron, UTR, synonymous, promoter)
//
//  • A STICK stands on the gene at the variant's position. Its length
//    and its head's AREA both grow with the number of samples there.
//  • ONE SCALE for both sides: a stick 3 samples long is the same length
//    above and below, so the two halves can be compared. Each side is
//    only as tall as its own longest stick needs (TP53's lower half is
//    short; TERT's UPPER half is).
//  • Exon numbers follow the gene's own direction: exon 1 is at the 5′
//    end, which is on the RIGHT for a − strand gene like TP53.
//
//  USE IT
//      const plot = createLollipop(container, { onSelect, onZoom });
//      plot.draw(lollipop, model, axis, { animate, selectedKey, view })
//      onSelect(site)   a head was clicked
//      onZoom(view)     you dragged across the plot; null: double-clicked it
//
//  ZOOM
//    view = [from, to), the bases on screen; null = the whole gene. All
//    that changes is x(): everything is still drawn, and what falls
//    outside is clipped. The samples axis stays put, so a stick is as
//    tall zoomed in as zoomed out.
//
//  MOTION (same rules as the oncoprint, oncoprint-plot.js)
//    Keyed joins: a site keeps its element while the cohort changes, so
//    its stick grows or shrinks; new sites grow out of the gene, left to
//    right; leaving sites sink back into it. Switching the scale slides
//    everything sideways. Reduced motion: every change is instant.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { CLASS_BY_ID, OTHER_BY_ID, prettyConsequence } from "./consequence.js";
import { clampView, exonParts } from "./gene-model.js";
import { siteClass } from "./lollipop-data.js";
import { formatCount, reducedMotion } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Layout (pixels) and timing (milliseconds)
// ─────────────────────────────────────────────────────────────────
export const LAYOUT = {
  left: 58,          // room for the samples axis
  right: 22,
  sideH: 130,        // the taller side's stick area (above or below the gene)
  minSideH: 46,      // …and the shortest a side gets
  labelRoom: 18,     // above the tallest stick, for its label
  trackH: 30,        // the gene itself
  bottomH: 46,       // exon numbers + coordinates
  stickGap: 8,       // a 1-sample stick is this far from the gene, plus its share
  cdsH: 16,          // exon heights: coding…
  utrH: 8,           // …and UTR
  rMin: 4.5,         // head radius for 1 sample (a 9px marker)
  rMax: 11,          // …for the most
  maxLabels: 6,      // direct labels: the biggest few protein changes only
};

const TIME = { move: 520, spread: 380, fade: 220 };
const MIN_DRAG = 5;      // px: a shorter drag was meant as a click


// ─────────────────────────────────────────────────────────────────
//  2. The plot
// ─────────────────────────────────────────────────────────────────
export function createLollipop(container, { onSelect = () => {}, onZoom = () => {} } = {}) {
  // ── a. the tooltip (same pattern as the oncoprint) ───────────
  const tooltip = document.createElement("div");
  tooltip.className = "tooltip";
  tooltip.hidden = true;
  container.append(tooltip);

  function showTooltip(event, html) {
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    const box = container.getBoundingClientRect();
    const px = event.clientX - box.left;
    const py = event.clientY - box.top;
    const flip = px > box.width - 260;
    tooltip.style.left = `${flip ? px - tooltip.offsetWidth - 14 : px + 14}px`;
    tooltip.style.top = `${py + 14}px`;
  }
  const hideTooltip = () => { tooltip.hidden = true; };

  // ── b. the SVG and its layers, made ONCE (elements outlive a draw) ─
  const svg = d3.select(container).append("svg").attr("class", "lollipop");
  const clip = svg.append("clipPath").attr("id", "lollipop-clip").append("rect");
  const layer = (name) => svg.append("g").attr("class", name);
  const clipped = (name) => layer(name).attr("clip-path", "url(#lollipop-clip)");

  const gridLayer = layer("grid");
  const axisLayer = layer("axis");
  const lineLayer = clipped("gene-line");       // intron line + dashed flanks
  const chevronLayer = clipped("chevrons");     // strand arrows on the introns
  const exonLayer = clipped("exons");
  const stickLayer = clipped("sticks");
  const headLayer = clipped("heads");
  const labelLayer = layer("site-labels");
  const belowLayer = layer("below");             // exon numbers, coordinates, 5′/3′
  const brushLayer = layer("brush");             // drag to zoom; UNDER the hits, so heads still hover
  const hitLayer = layer("hits");
  const ringLayer = layer("selected-ring").attr("pointer-events", "none");
  const ring = ringLayer.append("circle").attr("class", "ring").attr("hidden", true);

  // ── c. the brush: drag across the plot to zoom in ────────────
  //    A click is a drag of no width: ignore it. Wiping the box off
  //    afterwards fires "end" again, without a sourceEvent: ignore too.
  let toPosition = null;                         // pixel → genomic position (set by draw)
  let shown = null;                              // the last draw's { gene, axis, view }
  const brush = d3.brushX().on("start", hideTooltip).on("end", (event) => {
    if (!event.sourceEvent || !event.selection) return;
    const [from, to] = event.selection;
    brushLayer.call(brush.move, null);
    if (to - from >= MIN_DRAG) onZoom(clampView([from, to].map(toPosition), shown.axis));
  });
  brushLayer.on("dblclick", () => onZoom(null));


  // ═══════════════════════════════════════════════════════════════
  //  draw(): join this gene's sites onto what's on screen
  // ═══════════════════════════════════════════════════════════════
  function draw(lp, model, axis, { animate = false, selectedKey = null, view = null } = {}) {
    const motion = animate && !reducedMotion();
    const L = LAYOUT;

    svg.selectAll("*").interrupt("move").interrupt("fade");
    svg.selectAll(".exiting").remove();
    hideTooltip();

    // ── d. sizes ─────────────────────────────────────────────────
    //    n: samples → distance from the gene; ONE scale for both sides,
    //    and each side as tall as its own longest stick needs
    const maxOf = (side) => d3.max(lp.sites.filter((s) => s.side === side), (s) => s.nSamples) ?? 0;
    const maxN = Math.max(1, maxOf("up"), maxOf("down"));
    const reach = d3.scaleLinear().domain([0, maxN]).range([L.stickGap, L.sideH - 16]);
    const sideH = (side) => Math.max(L.minSideH, reach(Math.max(1, maxOf(side))) + 16);

    const width = container.clientWidth;
    const plotW = Math.max(200, width - L.left - L.right);
    const trackTop = L.labelRoom + sideH("up");
    const mid = trackTop + L.trackH / 2;            // the gene's centre line
    const trackBottom = trackTop + L.trackH;
    const height = trackBottom + sideH("down") + L.bottomH;
    svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

    // ── e. scales ────────────────────────────────────────────────
    //    x: genomic position → pixels, through the axis (gene-model.js).
    //    The axis gives 0…1 across the whole gene; zoomed in, u0…u1 is
    //    the part that fills the plot.
    const [from, to] = view ?? [axis.start, axis.end];
    const [u0, u1] = [axis.toU(from), axis.toU(to)];
    const x = (pos0) => L.left + ((axis.toU(pos0) - u0) / (u1 - u0)) * plotW;
    toPosition = (px) => axis.toPos(u0 + ((px - L.left) / plotW) * (u1 - u0));
    const onScreen = (s) => s.pos0 >= from && s.pos0 < to;
    //    the middle of what you can SEE of a piece (an exon may run off the edge)
    const xVisibleMiddle = (a, b) => x((Math.max(a, from) + Math.min(b, to)) / 2);
    const visibleWidth = (a, b) => x(Math.min(b, to)) - x(Math.max(a, from));

    //    Not zoomed: a little spare, so a head at the very edge isn't cut
    const spare = view ? 0 : L.rMax;
    clip.attr("x", L.left - spare).attr("width", plotW + 2 * spare).attr("y", 0).attr("height", height);
    brush.extent([[L.left, 0], [L.left + plotW, height - L.bottomH]]);
    brushLayer.call(brush);
    const xSite = (s) => x(s.pos0 + 0.5);           // the middle of the base
    const yHead = (s) => (s.side === "up" ? trackTop - reach(s.nSamples) : trackBottom + reach(s.nSamples));
    const yBase = (s) => (s.side === "up" ? mid - L.cdsH / 2 : mid + L.cdsH / 2);
    const r = d3.scaleSqrt().domain([1, Math.max(2, maxN)]).range([L.rMin, L.rMax]).clamp(true);

    // ── f. "animate or not" as one switch (as in the oncoprint) ──
    //    a left-to-right cascade: each site waits a little, by position.
    //    Not when zooming: then the gene and its sites must move as one.
    const zooming = shown?.gene === model.name && String(shown.view) !== String(view);
    const delay = (pos0) => (motion && !zooming ? axis.toU(pos0) * TIME.spread : 0);
    shown = { gene: model.name, axis, view };
    const move = (sel, delayOf = () => 0) => (motion
      ? sel.transition("move").delay(delayOf).duration(TIME.move).ease(d3.easeCubicInOut)
      : sel);
    const leave = (exit, then = (t) => t.style("opacity", 0)) => {
      exit.classed("exiting", true);
      if (motion) then(exit.transition("fade").duration(TIME.fade)).remove();
      else exit.remove();
    };
    const start = (motion ? 0 : 1);                  // a new element's first opacity


    // ─────────────────────────────────────────────────────────────
    //  g. The samples axis and its gridlines, mirrored
    // ─────────────────────────────────────────────────────────────
    const ticks = reach.ticks(Math.min(4, maxN)).filter((t) => Number.isInteger(t) && t > 0);
    const fits = (side) => (t) => reach(t) <= sideH(side) - 10;    // a short side gets fewer
    const tickRows = [
      ...ticks.filter(fits("up")).map((t) => ({ key: `up${t}`, t, y: trackTop - reach(t) })),
      ...ticks.filter(fits("down")).map((t) => ({ key: `down${t}`, t, y: trackBottom + reach(t) })),
    ];
    gridLayer.selectAll("line").data(tickRows, (d) => d.key).join(
      (enter) => enter.append("line").attr("y1", (d) => d.y).attr("y2", (d) => d.y).style("opacity", start),
      (update) => update,
      (exit) => leave(exit),
    ).attr("x1", L.left).attr("x2", L.left + plotW)
      .call((sel) => move(sel).attr("y1", (d) => d.y).attr("y2", (d) => d.y).style("opacity", 1));

    axisLayer.selectAll("text.tick").data(tickRows, (d) => d.key).join(
      (enter) => enter.append("text").attr("class", "tick").attr("y", (d) => d.y).style("opacity", start),
      (update) => update,
      (exit) => leave(exit),
    ).attr("x", L.left - 8).attr("text-anchor", "end").attr("dominant-baseline", "middle")
      .text((d) => d.t)
      .call((sel) => move(sel).attr("y", (d) => d.y).style("opacity", 1));

    // the side captions (static text, drawn once per draw)
    axisLayer.selectAll("text.side").data([
      { text: "Protein-changing", y: L.labelRoom + 4 },
      { text: "Not protein-changing", y: height - L.bottomH - 2 },
    ]).join("text").attr("class", "side panel-title")
      .attr("x", L.left).attr("y", (d) => d.y).text((d) => d.text);
    axisLayer.selectAll("text.unit").data(["samples"]).join("text").attr("class", "unit panel-title")
      .attr("transform", `translate(14,${mid}) rotate(-90)`).attr("text-anchor", "middle").text((d) => d);


    // ─────────────────────────────────────────────────────────────
    //  h. The gene: a line through it, dashed flanks, exon blocks
    // ─────────────────────────────────────────────────────────────
    //    Keys include the gene's name, so a NEW gene fades in rather
    //    than morphing out of the old one.
    const lines = [
      { key: `${model.name}:flankL`, kind: "flank", from: axis.start, to: model.start },
      { key: `${model.name}:body`, kind: "body", from: model.start, to: model.end },
      { key: `${model.name}:flankR`, kind: "flank", from: model.end, to: axis.end },
    ];
    lineLayer.selectAll("line").data(lines, (d) => d.key).join(
      (enter) => enter.append("line").attr("class", (d) => d.kind)
        .attr("x1", (d) => x(d.from)).attr("x2", (d) => x(d.to)).style("opacity", start),
      (update) => update,
      (exit) => leave(exit),
    ).attr("y1", mid).attr("y2", mid)
      .call((sel) => move(sel).attr("x1", (d) => x(d.from)).attr("x2", (d) => x(d.to)).style("opacity", 1));

    // ── strand chevrons: one in the middle of each intron wide enough ─
    const chevrons = axis.segments
      .filter((seg) => seg.kind === "intron" && visibleWidth(seg.start, seg.end) >= 22)
      .map((seg) => ({ key: `${model.name}:${seg.start}`, px: xVisibleMiddle(seg.start, seg.end) }));
    const arrow = model.strand === "-" ? "M3,-3.5 L-1,0 L3,3.5" : "M-3,-3.5 L1,0 L-3,3.5";
    chevronLayer.selectAll("path").data(chevrons, (d) => d.key).join(
      (enter) => enter.append("path").attr("transform", (d) => `translate(${d.px},${mid})`).style("opacity", start),
      (update) => update,
      (exit) => leave(exit),
    ).attr("d", arrow)
      .call((sel) => move(sel).attr("transform", (d) => `translate(${d.px},${mid})`).style("opacity", 1));

    // ── exons: CDS pieces tall, UTR pieces short ─────────────────
    const parts = exonParts(model).map((p) => ({ ...p, key: `${model.name}:${p.start}:${p.kind}` }));
    const partH = (p) => (p.kind === "cds" ? L.cdsH : L.utrH);
    exonLayer.selectAll("rect").data(parts, (d) => d.key).join(
      (enter) => enter.append("rect")
        .attr("x", (d) => x(d.start)).attr("width", (d) => Math.max(1, x(d.end) - x(d.start)))
        .style("opacity", start),
      (update) => update,
      (exit) => leave(exit),
    ).attr("class", (d) => `exon ${d.kind}`)
      .attr("y", (d) => mid - partH(d) / 2).attr("height", partH).attr("rx", 1.5)
      .call((sel) => move(sel)
        .attr("x", (d) => x(d.start)).attr("width", (d) => Math.max(1, x(d.end) - x(d.start)))
        .style("opacity", 1));


    // ─────────────────────────────────────────────────────────────
    //  i. Below the gene: exon numbers, 5′ / 3′, coordinates
    // ─────────────────────────────────────────────────────────────
    //    Exon numbers only where there's room for them (≥ 14 px).
    const exonCentres = d3.rollups(parts, (ps) => ({
      from: d3.min(ps, (p) => p.start), to: d3.max(ps, (p) => p.end),
    }), (p) => p.exon).map(([exon, e]) => ({ key: `${model.name}:exon${exon}`, exon, ...e }));
    const numberY = height - L.bottomH + 14;
    belowLayer.selectAll("text.exon-number").data(exonCentres, (d) => d.key).join(
      (enter) => enter.append("text").attr("class", "exon-number")
        .attr("x", (d) => xVisibleMiddle(d.from, d.to)).style("opacity", 0),
      (update) => update,
      (exit) => leave(exit),
    ).attr("y", numberY).attr("text-anchor", "middle").text((d) => d.exon)
      .call((sel) => move(sel).attr("x", (d) => xVisibleMiddle(d.from, d.to))
        .style("opacity", (d) => (visibleWidth(d.from, d.to) >= 14 ? 1 : 0)));

    const leftEnd = model.strand === "-" ? "3′" : "5′";
    const rightEnd = model.strand === "-" ? "5′" : "3′";
    const coordY = height - 6;
    belowLayer.selectAll("text.coord").data([
      { text: `${model.chrom}:${formatCount(from + 1)}`, x: L.left, anchor: "start" },
      { text: `exons of ${model.transcript ?? "the canonical transcript"} · ${model.strand} strand`,
        x: L.left + plotW / 2, anchor: "middle" },
      { text: formatCount(to), x: L.left + plotW, anchor: "end" },
    ]).join("text").attr("class", "coord").attr("y", coordY)
      .attr("x", (d) => d.x).attr("text-anchor", (d) => d.anchor).text((d) => d.text);
    //    5′ and 3′ in the margins, at the ends of the gene's line
    belowLayer.selectAll("text.end-label").data([
      { text: leftEnd, x: L.left - 8, anchor: "end" },
      { text: rightEnd, x: L.left + plotW + 6, anchor: "start" },
    ]).join("text").attr("class", "end-label").attr("y", mid).attr("dominant-baseline", "middle")
      .attr("x", (d) => d.x).attr("text-anchor", (d) => d.anchor).text((d) => d.text);


    // ─────────────────────────────────────────────────────────────
    //  j. The sticks and heads: keyed by site
    // ─────────────────────────────────────────────────────────────
    //    Big heads are drawn first, so a small one beside them stays
    //    visible on top (paint order = data order).
    const sites = [...lp.sites].sort((a, b) => b.nSamples - a.nSamples);

    stickLayer.selectAll("line").data(sites, (s) => s.key).join(
      (enter) => enter.append("line")
        .attr("x1", xSite).attr("x2", xSite).attr("y1", yBase).attr("y2", yBase),   // starts flat on the gene
      (update) => update,
      (exit) => leave(exit, (t) => t.attr("y2", (s) => yBase(s)).style("opacity", 0)),
    ).call((sel) => move(sel, (s) => delay(s.pos0))
      .attr("x1", xSite).attr("x2", xSite).attr("y1", yBase).attr("y2", yHead));

    headLayer.selectAll("circle").data(sites, (s) => s.key).join(
      (enter) => enter.append("circle")
        .attr("cx", xSite).attr("cy", yBase).attr("r", 0),
      (update) => update,
      (exit) => leave(exit, (t) => t.attr("cy", (s) => yBase(s)).attr("r", 0)),
    ).attr("class", siteClass)
      .call((sel) => move(sel, (s) => delay(s.pos0))
        .attr("cx", xSite).attr("cy", yHead).attr("r", (s) => r(s.nSamples)));


    // ─────────────────────────────────────────────────────────────
    //  k. Direct labels: the biggest few protein changes
    // ─────────────────────────────────────────────────────────────
    //    Greedy: biggest first; a label that would overlap one already
    //    placed is skipped (hover still names every site). Zoomed in
    //    there's room, so a site with one sample can have a label too.
    const minSamples = view ? 1 : 2;
    const placed = [];
    const labelled = sites
      .filter((s) => s.side === "up" && s.label && s.nSamples >= minSamples && onScreen(s))
      .filter((s) => {
        const lx = xSite(s);
        const ly = yHead(s) - r(s.nSamples) - 5;
        const w = s.label.length * 6.5;
        const hit = placed.some((p) => Math.abs(p.x - lx) < (p.w + w) / 2 + 4 && Math.abs(p.y - ly) < 16);
        if (hit || placed.length >= L.maxLabels) return false;
        placed.push({ x: lx, y: ly, w });
        return true;
      });
    labelLayer.selectAll("text").data(labelled, (s) => s.key).join(
      (enter) => enter.append("text").attr("x", xSite).attr("y", (s) => yHead(s) - r(s.nSamples) - 5)
        .style("opacity", 0),
      (update) => update,
      (exit) => leave(exit),
    ).attr("text-anchor", "middle").text((s) => s.label)
      .call((sel) => move(sel, (s) => delay(s.pos0) + (motion ? TIME.move * 0.6 : 0))
        .attr("x", xSite).attr("y", (s) => yHead(s) - r(s.nSamples) - 5).style("opacity", 1));


    // ─────────────────────────────────────────────────────────────
    //  l. Hover and click: invisible circles, bigger than the heads
    // ─────────────────────────────────────────────────────────────
    //    Rebuilt every draw (they never animate), at the FINAL place of
    //    each head. Keyboard: each is focusable; Enter or Space selects.
    hitLayer.selectAll("*").remove();
    hitLayer.selectAll("circle").data(sites.filter(onScreen)).join("circle")
      .attr("class", "hit").attr("tabindex", 0).attr("role", "button")
      .attr("aria-label", (s) => `${s.label || kindOf(s)} at ${s.chrom}:${formatCount(s.pos)}, ${s.nSamples} samples`)
      .attr("cx", xSite).attr("cy", yHead).attr("r", (s) => r(s.nSamples) + 5)
      .on("pointermove", (event, s) => showTooltip(event, tooltipHtml(s, lp.nSamples)))
      .on("pointerleave", hideTooltip)
      .on("click", (event, s) => onSelect(s))
      .on("keydown", (event, s) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(s); }
      });

    // ── the selected site: a ring round its head ─────────────────
    const chosen = lp.sites.find((s) => s.key === selectedKey && onScreen(s));
    ring.attr("hidden", chosen ? null : true);
    if (chosen) {
      move(ring, () => delay(chosen.pos0))
        .attr("cx", xSite(chosen)).attr("cy", yHead(chosen)).attr("r", r(chosen.nSamples) + 3.5);
    }
  }

  return { draw };
}


// ─────────────────────────────────────────────────────────────────
//  3. Words for a site
// ─────────────────────────────────────────────────────────────────
function kindOf(site) {
  return site.classId ? CLASS_BY_ID[site.classId].label : OTHER_BY_ID[site.group]?.label ?? "Non-coding";
}

// The hover box for one lollipop:
//      ■ Missense
//      R175H C>T (3)              ← each allele: protein change, bases, carriers
//      chr17:7,675,088 · missense variant
//      3 samples (2%) · click for details
function tooltipHtml(site, nSamples) {
  const pct = nSamples ? Math.round((100 * site.nSamples) / nSamples) : 0;
  const swatch = `<span class="swatch ${siteClass(site)}"></span>`;
  const alleles = site.alleles.map((a) =>
    `${a.protein ? `<strong>${a.protein}</strong> ` : ""}${a.ref}>${a.alt}`
    + ` <span class="muted">(${a.carriers.length})</span>`).join("<br>");
  return `${swatch}${kindOf(site)}<br>${alleles}`
    + `<br><span class="muted">${site.chrom}:${formatCount(site.pos)} · ${prettyConsequence(site.alleles[0].consequence)}</span>`
    + `<br>${site.nSamples} sample${site.nSamples === 1 ? "" : "s"} (${pct}%) · click for details`;
}

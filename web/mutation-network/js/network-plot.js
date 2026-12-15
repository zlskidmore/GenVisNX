// ═════════════════════════════════════════════════════════════════
//  network-plot.js · The mutation network: a force diagram (D3, SVG)
// ═════════════════════════════════════════════════════════════════
//
//                      ● APC
//            ╭────╮   ╱            BUBBLE AREA   samples with that gene mutated
//            │TP53│━━━━━● PIK3CA   LINE          two genes mutated in some of the
//            ╰────╯                              same samples (or, in the other
//                                                mode, more / less than by chance)
//               ┃                  DISTANCE      bigger bubbles push harder, so
//            ╭────╮                              recurrent genes get more room
//            │KRAS│   ● IDH1
//            ╰────╯
//
//  POSITION ISN'T A MEASUREMENT. The layout is a balance of pushes and
//  pulls (§3), so "at the edge" means nothing by itself. Only AREA and
//  LINES carry numbers.
//
//  USE IT
//      const plot = createNetwork(container, { onGeneClick });
//      const { radius } = plot.draw(network, { animate, selectedGene });
//
//  INTERACTION
//    hover a bubble   its lines and neighbours stay, the rest fades
//    hover a line     how many samples the two genes share
//    drag a bubble    move it; the others make room
//    click a bubble   onGeneClick("TP53"): its lollipop plot
//    keyboard         Tab to a bubble, Enter to open it
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { make, reducedMotion } from "../../shared/dom.js";
import { oddsText, pText } from "./words.js";


// ─────────────────────────────────────────────────────────────────
//  1. Settings
// ─────────────────────────────────────────────────────────────────
const LAYOUT = {
  minH: 420, maxH: 680, aspect: 0.58,   // height = width × aspect, within limits
  fill: 0.13,        // all the bubbles together cover this share of the plot…
  maxR: 74,          // …but none is bigger than this
  pad: 14,           // keep bubbles this far from the edge
  charW: 8.4,        // one letter of a gene name
  labelH: 15,        // a name under a small bubble
  minHit: 12,        // the smallest hover / click target
  lineMin: 1, lineMax: 8,
};

// How hard each force acts (change these and watch)
const FORCE = {
  push: 0.75,        // repulsion per unit of radius²  (so: per sample)
  pushMin: 40,       // …plus this much for everyone
  pull: 0.12,        // a line pulling its two genes together
  linkGap: 60,       // a line's resting length, edge to edge
  centre: 0.1,       // a gentle pull to the middle, so nothing drifts off
};

const TIME = { size: 500, fade: 250 };


// ─────────────────────────────────────────────────────────────────
//  2. The plot
// ─────────────────────────────────────────────────────────────────
export function createNetwork(container, { onGeneClick }) {
  // ── a. the tooltip ───────────────────────────────────────────
  const tooltip = make("div", "tooltip");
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

  // ── b. the SVG. (0, 0) is the MIDDLE of the plot, so a resize
  //       only moves `root` and the bubbles keep their places ────
  const svg = d3.select(container).append("svg").attr("class", "network");
  const root = svg.append("g");
  const linkLayer = root.append("g").attr("class", "links");
  const nodeLayer = root.append("g").attr("class", "nodes");

  // ── c. what lives from one draw to the next ──────────────────
  let nodes = [];                       // d3 adds x, y, vx, vy to each
  let links = [];
  let half = { w: 0, h: 0 };            // half the plot's size
  let lastLayout = "";                  // to spot "nothing moved" (§2g)
  let nSamples = 0;
  let dragging = false;


  // ═══════════════════════════════════════════════════════════════
  //  3. THE FORCES
  // ═══════════════════════════════════════════════════════════════
  //
  //  d3.forceSimulation moves every bubble a little, many times (one
  //  "tick" each). On each tick, every force nudges every bubble;
  //  alpha, the "temperature", cools until nothing moves.
  //
  //    push     every bubble pushes every other away, in proportion to
  //             its AREA: the repulsion that gives big genes room
  //    pull     a line draws its two genes together
  //    collide  bubbles (and their names) never overlap
  //    centre   stops the whole thing flying apart
  //    box      …and off the edge of the plot
  // ═══════════════════════════════════════════════════════════════
  const pull = d3.forceLink().id((d) => d.gene)
    .distance((l) => l.source.r + l.target.r + FORCE.linkGap)
    //  genes that AVOID each other have a line, but it doesn't pull
    .strength((l) => (l.kind === "less" ? 0 : FORCE.pull));
  const sideways = d3.forceX(0);
  const upDown = d3.forceY(0);

  function box() {
    for (const d of nodes) {
      const x = Math.max(0, half.w - room(d) - LAYOUT.pad);
      const y = Math.max(0, half.h - d.r - LAYOUT.labelH - LAYOUT.pad);
      // at a wall: stop there, and lose the speed that was pushing into
      // it, so the bubble is free to slide sideways out of a crowd
      if (Math.abs(d.x) > x) { d.x = Math.sign(d.x) * x; d.vx = 0; }
      if (Math.abs(d.y) > y) { d.y = Math.sign(d.y) * y; d.vy = 0; }
    }
  }

  const simulation = d3.forceSimulation().stop()
    .force("push", d3.forceManyBody().strength((d) => -(FORCE.pushMin + FORCE.push * d.r * d.r)).distanceMax(500))
    .force("pull", pull)
    .force("collide", d3.forceCollide((d) => room(d) + 4).strength(1).iterations(4))
    .force("x", sideways)
    .force("y", upDown)
    .force("box", box)                  // last, so it has the final word
    .on("tick", place);

  // A gene's name goes inside its bubble if it fits, else underneath
  const nameHalf = (d) => (d.gene.length * LAYOUT.charW) / 2;
  const nameInside = (d) => nameHalf(d) + 3 <= d.r;
  const room = (d) => (nameInside(d) ? d.r : Math.max(d.r + LAYOUT.labelH / 2, nameHalf(d)));

  // Put the SVG elements where the simulation says they are
  function place() {
    nodeLayer.selectAll("g.node:not(.exiting)").attr("transform", (d) => `translate(${d.x},${d.y})`);
    linkLayer.selectAll("g.link:not(.exiting)").selectAll("line")
      .attr("x1", (l) => l.source.x).attr("y1", (l) => l.source.y)
      .attr("x2", (l) => l.target.x).attr("y2", (l) => l.target.y);
  }


  // ═══════════════════════════════════════════════════════════════
  //  draw(): join a new network onto what's on screen
  // ═══════════════════════════════════════════════════════════════
  function draw(network, { animate = false, selectedGene = null, mode = "shared" } = {}) {
    // A hidden tab has no animation frames: just draw the end result
    const motion = animate && !reducedMotion() && !document.hidden;
    const L = LAYOUT;
    hideTooltip();
    highlight(null);
    nSamples = network.nSamples;

    // ── d. sizes ─────────────────────────────────────────────────
    const width = container.clientWidth;
    const height = Math.max(L.minH, Math.min(L.maxH, width * L.aspect));
    half = { w: width / 2, h: height / 2 };
    svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);
    root.attr("transform", `translate(${half.w},${half.h})`);

    // ── e. scales ────────────────────────────────────────────────
    //    AREA ∝ samples, exactly: area = π r², so r = k × √samples.
    //    (Radius ∝ samples would make 2× the samples look 4× as big.)
    //    k is chosen so the bubbles fill a set share of the plot.
    const total = d3.sum(network.nodes, (d) => d.nSamples) || 1;
    const most = d3.max(network.nodes, (d) => d.nSamples) || 1;
    const k = Math.min(
      Math.sqrt((L.fill * width * height) / (Math.PI * total)),
      L.maxR / Math.sqrt(most),
    );
    const radius = (n) => k * Math.sqrt(n);
    const lineWidth = d3.scaleLinear().domain([0, 1]).range([L.lineMin, L.lineMax]);

    // ── f. the new nodes and links; a gene already on screen keeps
    //       its place, so a new cohort MOVES the picture ──────────
    const old = new Map(nodes.map((d) => [d.gene, d]));
    nodes = network.nodes.map((d) => Object.assign(old.get(d.gene) ?? {}, d, { r: radius(d.nSamples) }));
    //  kind: "shared", or in the chance mode "more" / "less" (CSS: colour, dashes)
    const chance = mode === "chance";
    links = network.links.map((l) => ({ ...l, kind: chance ? l.direction : "shared", source: l.a, target: l.b }));
    simulation.nodes(nodes);
    pull.links(links);                                // turns gene names into node objects
    //  a wide plot: pull harder up-and-down than sideways, to fill it
    sideways.strength(FORCE.centre * (height / width));
    upDown.strength(FORCE.centre);

    // ── g. the lines: a thin visible one, a fat invisible one to hover ─
    linkLayer.selectAll("g.link").data(links, (l) => l.key).join(
      (enter) => {
        const g = enter.append("g").attr("class", "link");
        g.append("line").attr("class", "shown").attr("stroke-width", 0);
        g.append("line").attr("class", "hover-target");
        return g;
      },
      (update) => update.classed("exiting", false),
      (exit) => leave(exit, motion),
    );
    const lines = linkLayer.selectAll("g.link:not(.exiting)");
    lines.classed("more", (l) => l.kind === "more").classed("less", (l) => l.kind === "less");
    lines.each(function copyDown(l) { d3.select(this).selectAll("line").datum(l); });
    lines.select("line.hover-target")
      .on("pointermove", (event, l) => { highlightLink(l); showTooltip(event, linkWords(l)); })
      .on("pointerleave", () => { highlight(null); hideTooltip(); });
    grow(lines.select("line.shown"), motion).attr("stroke-width", (l) => lineWidth(l.weight));

    // ── h. the bubbles ───────────────────────────────────────────
    nodeLayer.selectAll("g.node").data(nodes, (d) => d.gene).join(
      (enter) => {
        const g = enter.append("g").attr("class", "node").attr("tabindex", 0).attr("role", "button");
        g.append("circle").attr("class", "hit");
        g.append("circle").attr("class", "bubble").attr("r", 0);
        g.append("text").attr("text-anchor", "middle").attr("dominant-baseline", "central");
        return g.call(drag);
      },
      (update) => update.classed("exiting", false),
      (exit) => leave(exit, motion),
    );
    const bubbles = nodeLayer.selectAll("g.node:not(.exiting)");
    bubbles
      .classed("selected", (d) => d.gene === selectedGene)
      .attr("aria-label", (d) => `${d.gene}: mutated in ${d.nSamples} of ${nSamples} samples, `
        + `${d.degree} lines. Open its lollipop plot`)
      .on("pointermove", (event, d) => {
        if (dragging) return;
        highlight(d.gene);
        showTooltip(event, nodeWords(d));
      })
      .on("pointerleave", () => { if (!dragging) highlight(null); hideTooltip(); })
      .on("focus", (event, d) => highlight(d.gene))
      .on("blur", () => highlight(null))
      .on("click", (event, d) => { hideTooltip(); onGeneClick(d.gene); })
      .on("keydown", (event, d) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onGeneClick(d.gene); }
      });
    bubbles.select("circle.hit").attr("r", (d) => Math.max(L.minHit, d.r + 3));
    grow(bubbles.select("circle.bubble"), motion).attr("r", (d) => d.r);
    bubbles.select("text").text((d) => d.gene)
      .classed("inside", nameInside)
      .attr("y", (d) => (nameInside(d) ? 0 : d.r + 9));

    // ── i. lay it out ────────────────────────────────────────────
    //    Choosing a gene redraws the page too, but moves nothing here:
    //    same bubbles, same lines, same size → leave the layout alone.
    const layout = JSON.stringify([width, nodes.map((d) => [d.gene, d.nSamples]), links.map((l) => [l.key, l.kind])]);
    if (layout !== lastLayout) {
      lastLayout = layout;
      simulation.stop().alpha(motion ? 0.7 : 1);
      if (motion) simulation.restart();               // …settling on screen
      else simulation.tick(300);                      // …settled, before you see it
    }
    place();
    return { radius };
  }


  // ─────────────────────────────────────────────────────────────
  //  4. Helpers: growing, leaving
  // ─────────────────────────────────────────────────────────────
  function grow(selection, motion) {
    return motion ? selection.transition("size").duration(TIME.size) : selection.interrupt("size");
  }

  function leave(exit, motion) {
    exit.classed("exiting", true);
    if (motion) exit.transition("leave").duration(TIME.fade).style("opacity", 0).remove();
    else exit.remove();
  }


  // ─────────────────────────────────────────────────────────────
  //  5. Hover: keep what's connected, fade the rest (CSS: .faded)
  // ─────────────────────────────────────────────────────────────
  function showOnly(genes, keepLink) {
    nodeLayer.selectAll("g.node").classed("faded", (d) => genes !== null && !genes.has(d.gene));
    linkLayer.selectAll("g.link")
      .classed("faded", (l) => genes !== null && !keepLink(l))
      .classed("lit", (l) => genes !== null && keepLink(l));
  }

  // One gene and its neighbours; null = everything back to normal
  function highlight(gene) {
    if (gene === null) return showOnly(null);
    const touches = (l) => l.a === gene || l.b === gene;
    return showOnly(new Set([gene, ...links.filter(touches).flatMap((l) => [l.a, l.b])]), touches);
  }

  const highlightLink = (link) => showOnly(new Set([link.a, link.b]), (l) => l.key === link.key);


  // ─────────────────────────────────────────────────────────────
  //  6. Dragging: the simulation stays warm while you hold a bubble
  // ─────────────────────────────────────────────────────────────
  //    fx / fy "pin" a bubble to the pointer; clearing them lets go.
  //    It waits for a real movement, so a plain click disturbs nothing
  //    (and d3 doesn't send a click after a drag).
  const drag = d3.drag()
    .on("drag", (event, d) => {
      if (!dragging) {
        dragging = true;
        hideTooltip();
        simulation.alphaTarget(0.25).restart();
      }
      d.fx = event.x;
      d.fy = event.y;
    })
    .on("end", (event, d) => {
      d.fx = null;
      d.fy = null;
      if (!dragging) return;
      dragging = false;
      simulation.alphaTarget(0);
      highlight(null);
    });


  // ─────────────────────────────────────────────────────────────
  //  7. Words for the tooltips
  // ─────────────────────────────────────────────────────────────
  const percent = (n) => `${Math.round((100 * n) / Math.max(1, nSamples))}%`;

  function nodeWords(d) {
    const listOf = (words, kind) => {
      const found = links.filter((l) => l.kind === kind && (l.a === d.gene || l.b === d.gene)).slice(0, 5)
        .map((l) => `<em>${l.a === d.gene ? l.b : l.a}</em> ${l.shared}`);
      return found.length ? `<br><span class="muted">${words}</span> ${found.join(", ")}` : "";
    };
    return `<strong><em>${d.gene}</em></strong><br>`
      + `mutated in ${d.nSamples} of ${nSamples} samples (${percent(d.nSamples)})`
      + listOf("Shares most samples with:", "shared")
      + listOf("Overlaps more than chance:", "more")
      + listOf("Overlaps less than chance:", "less")
      + `<br><span class="muted">Click: lollipop plot</span>`;
  }

  function linkWords(l) {
    return `<strong><em>${l.a}</em> and <em>${l.b}</em></strong><br>`
      + `both mutated in ${l.shared} sample${l.shared === 1 ? "" : "s"}<br>`
      + `<span class="muted">By chance: about ${l.expected.toFixed(1)}</span>`
      + (l.p === undefined ? "" : `<br><span class="muted">Odds ratio ${oddsText(l.odds)} · `
        + `p ${pText(l.p)} · FDR ${pText(l.fdr)}</span>`);
  }

  return { draw };
}

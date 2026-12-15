// ═════════════════════════════════════════════════════════════════
//  subject-view.js · One subject: its PhyClone tree beside its fish plot
// ═════════════════════════════════════════════════════════════════
//
//     tree                         fish
//                                ┌──────────────────────────────────┐
//            0 TET2   1 SF3B1    │   ╭━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━│
//     ○ root ──●────────●        <    ╭──────────────────╮          │
//                                │   ╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━│
//                                └──────────────────────────────────┘
//                                    day 0            day 180
//                                    S1               S2
//
//  The geometry is fish-layout.js's (tested); this file only draws it:
//    the tree   d3.hierarchy + d3.tree, left to right (root where the nose is)
//    the fish   d3.area through fishPaths' points, one band per clone,
//               parents first so children paint on top
//
//  HOVER A CLONE, in the tree or the fish: both pick it out (the rest
//  fade) and onHover(clone) tells the page, which fills the readout.
//
//  view.pick(clone) picks a clone out WITHOUT telling the page: the
//  scatter uses it, so hovering a dot lights its clone up here but
//  leaves the readout alone (a readout filling in as you sweep across
//  the dots made the page jump).
//
//  CLICK A CLONE, in the tree or the fish, to LOCK it: onSelect(clone)
//  tells the page, which keeps it picked out here, in the scatter and
//  in the readout. Hovering another clone still shows it for a moment;
//  moving off goes back to the locked one, not to nothing. Click ROOT
//  (or the locked clone again) to unlock: onSelect(null).
//  view.lock(clone | null) draws the lock (a dark ring in the tree).
//
//  USE IT
//      const view = createSubjectView(element, { onHover(clone) {}, onSelect(clone | null) {} });
//      view.update({ fish, labels })    fish: fishLayout(…); labels: { clone: "TET2, SF3B1" }
//      view.update(null)                empty
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { fishPaths } from "./fish-layout.js";


// ─────────────────────────────────────────────────────────────────
//  1. Sizes (px) and colours
// ─────────────────────────────────────────────────────────────────
const LAYOUT = {
  treeWidth: 230,        // the tree, on the left (at most; less in a narrow column)
  treeShare: 0.4,        // …and never more than this share of the column
  gap: 12,               // between the tree and the fish
  height: 300,           // the fish (and the tree beside it)
  lead: 60,              // the nose: room before the first sample
  right: 24,             // room after the last sample
  axis: 46,              // two lines under the fish: day, then sample
  oneSample: 220,        // a one-sample fish is this wide, not the whole column
};

// One colour per clone, in tree order (the founder first). The CSS
// classes .clone-0 … .clone-5 set them from the site's six --mut-N
// colours (index.html), so the light / dark switch reaches them;
// after 6 they repeat, lighter.
export const N_COLOURS = 6;
const colourClass = (order) => `clone-${order % N_COLOURS}${order >= N_COLOURS ? " lighter" : ""}`;


// ─────────────────────────────────────────────────────────────────
//  2. The view
// ─────────────────────────────────────────────────────────────────
export function createSubjectView(container, { onHover = () => {}, onSelect = () => {} } = {}) {
  const root = d3.select(container);
  const treeSvg = root.append("svg").attr("class", "clone-tree");
  const fishSvg = root.append("svg").attr("class", "fish");
  let locked = null;                                     // the clicked clone, or null

  // ── pick one clone out in both pictures (the look only) ─────────
  //    null means "nothing hovered": back to the locked clone, if any
  function pick(clone) {
    const shown = clone ?? locked;
    root.classed("has-focus", shown !== null);
    root.selectAll("[data-clone]").classed("focused", function () { return this.dataset.clone === shown; });
  }

  // ── a hover in the tree or fish: pick it out, and tell the page ─
  function highlight(clone) {
    pick(clone);
    onHover(clone);
  }

  // ── a click: lock that clone; root, or the locked one again, unlocks ─
  function select(clone) {
    onSelect(clone === locked ? null : clone);
  }

  // ── draw the lock (the page calls this, after onSelect) ─────────
  function lock(clone) {
    locked = clone;
    root.classed("has-lock", clone !== null);
    root.selectAll(".clone-node").classed("locked", (d) => d.data.id === clone);
    pick(null);
  }

  function update(data) {
    treeSvg.selectAll("*").remove();
    fishSvg.selectAll("*").remove();
    root.classed("has-focus", false);
    if (!data) return;

    // ── share the column: the tree first, the fish gets the rest ──
    const column = container.clientWidth;
    const treeWidth = Math.min(LAYOUT.treeWidth, Math.round(column * LAYOUT.treeShare));
    drawTree(treeSvg, data, treeWidth, highlight, select);
    drawFish(fishSvg, data, Math.max(160, column - treeWidth - LAYOUT.gap), highlight, select);
    lock(locked);                                        // redrawn: keep the lock showing
  }

  // pick is for the page: a dot hovered in the scatter picks its clone
  // out here too, without filling the readout. lock draws a click.
  return { update, pick, lock };
}


// ─────────────────────────────────────────────────────────────────
//  3. The tree: root on the left, each clone to the right of its parent
// ─────────────────────────────────────────────────────────────────
//
//  Sideways, like the fish: the root is where the fish's nose is, and
//  siblings are stacked bottom-up in the same order as their bands.
//
//  d3.hierarchy wants nested objects ({ id, children: [...] }); the
//  layout has { clone: [its children] }, so we build them once. Then
//  d3.tree() gives every node two numbers (like igraph's
//  layout_as_tree in R): `x` across the siblings and `y` down the
//  levels. We draw it sideways, so d3's x becomes our up-down.
//
//      ○ root ─┬─ ● 0 TET2 ──── ● 1 SF3B1
//              └─ ● 2 NRAS               (a second founder)
// ─────────────────────────────────────────────────────────────────
function drawTree(svg, { fish, labels }, width, highlight, select) {
  const order = Object.fromEntries(fish.clones.map((c) => [c.clone, c.order]));
  const nest = (id) => ({ id, children: fish.children[id].map(nest) });
  const hierarchy = d3.hierarchy(nest("root"));

  const height = LAYOUT.height;
  const plotHeight = height - LAYOUT.axis;              // line up with the fish's plot area
  svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

  // the levels across (room for the last label on the right), siblings down
  const levels = Math.max(hierarchy.height, 1);
  const step = Math.min(90, (width - 100) / levels);
  d3.tree().size([plotHeight - 30, levels * step])(hierarchy);

  // d3's x → our y, flipped so the first child is at the bottom (as in the fish)
  const at = (d) => [40 + d.y, plotHeight - 15 - d.x];      // 40: room for "root" on the left
  const g = svg.append("g");

  // ── the links: elbows from parent to child ──────────────────────
  g.append("g").attr("class", "links").selectAll("path")
    .data(hierarchy.links())
    .join("path")
    .attr("d", ({ source, target }) => {
      const [x0, y0] = at(source);
      const [x1, y1] = at(target);
      const mid = (x0 + x1) / 2;
      return `M${x0},${y0} H${mid} V${y1} H${x1}`;
    });

  // ── the nodes: root is a small open circle; each clone its colour ─
  const node = g.append("g").selectAll("g")
    .data(hierarchy.descendants())
    .join("g")
    .attr("transform", (d) => `translate(${at(d)})`);

  // root: click it (or press Enter on it) to unlock, showing every clone again
  const rootNode = node.filter((d) => d.data.id === "root")
    .attr("class", "root-hit")
    .attr("tabindex", 0)
    .attr("role", "button")
    .on("click", () => select(null))
    .on("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(null); } });
  rootNode.append("circle").attr("class", "root-target").attr("r", 12);      // a bigger, invisible target
  rootNode.append("circle").attr("class", "root-node").attr("r", 4);
  rootNode.append("text")
    .attr("class", "node-label muted").attr("x", -8).attr("dy", "0.32em").attr("text-anchor", "end").text("root");
  rootNode.append("title").text("Root: click to show every clone again");

  const clones = node.filter((d) => d.data.id !== "root")
    .attr("data-clone", (d) => d.data.id)
    .attr("class", (d) => `clone-node ${colourClass(order[d.data.id])}`)
    .attr("tabindex", 0)
    .attr("role", "button")
    .on("pointerenter focus", (event, d) => highlight(d.data.id))
    .on("pointerleave blur", () => highlight(null))
    .on("click", (event, d) => select(d.data.id))
    .on("keydown", (event, d) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(d.data.id); } });
  clones.append("circle").attr("r", 7);

  // Labels sit off the line, so they never cover a link: above the node
  // on odd levels, below it on even ones. Neighbours along a chain are
  // then on opposite sides, and a label has two steps of room before
  // the next one on its side. A gene list too long for that room is cut
  // to its first gene and a count ("TET2 +2"). Hover names only the
  // clone: a full gene list made the tooltip too long to read.
  const room = 2 * step - 16;                            // px, before the next label on the same side
  const CHAR = 7;                                        // ≈ px per character at 13px
  const fit = (id) => {
    const full = labels[id] ?? "";
    if ((id.length + 1 + full.length) * CHAR <= room || !full) return full;
    const genes = full.replace(/ \+\d+$/, "").split(", ");
    const extra = Number(full.match(/\+(\d+)$/)?.[1] ?? 0) + genes.length - 1;
    return `${genes[0]} +${extra}`;
  };
  const text = clones.append("text").attr("class", "node-label")
    .attr("text-anchor", "middle")
    .attr("y", (d) => (d.depth % 2 ? -12 : 21));
  text.append("tspan").attr("class", "clone-id").text((d) => d.data.id);
  text.append("tspan").attr("class", "clone-genes").attr("dx", 4).text((d) => fit(d.data.id));
  clones.append("title").text((d) => `Clone ${d.data.id}: click to lock it (root unlocks)`);
}


// ─────────────────────────────────────────────────────────────────
//  4. The fish: time across, one band per clone
// ─────────────────────────────────────────────────────────────────
function drawFish(svg, { fish }, total, highlight, select) {
  const samples = fish.columns.slice(1);                   // the real columns (not the nose)
  const width = samples.length === 1 ? Math.min(total, LAYOUT.oneSample) : total;
  const plotHeight = LAYOUT.height - LAYOUT.axis;
  svg.attr("width", width).attr("height", LAYOUT.height).attr("viewBox", `0 0 ${width} ${LAYOUT.height}`);

  // ── a. x: the nose, then days on a linear scale ─────────────────
  const days = samples.map((c) => c.day);
  const day = d3.scaleLinear()
    .domain(days.length > 1 ? d3.extent(days) : [days[0], days[0] + 1])
    .range([LAYOUT.lead, width - LAYOUT.right]);
  const xs = [0, ...days.map((d) => (samples.length === 1 ? width - LAYOUT.right : day(d)))];

  // ── b. y: 0 at the bottom, 1 at the top ─────────────────────────
  const y = d3.scaleLinear().domain([0, 1]).range([plotHeight, 0]);

  // ── c. the bands, parents first ─────────────────────────────────
  const paths = fishPaths(fish, xs);
  const area = d3.area().x((p) => p.x).y0((p) => y(p.y0)).y1((p) => y(p.y1));
  svg.append("rect").attr("class", "fish-bg").attr("width", width).attr("height", plotHeight);
  svg.append("g").attr("class", "bands").selectAll("path")
    .data(fish.clones)
    .join("path")
    .attr("data-clone", (c) => c.clone)
    .attr("class", (c) => `band ${colourClass(c.order)}`)
    .attr("d", (c) => area(paths[c.clone]))
    .on("pointerenter", (event, c) => highlight(c.clone))
    .on("pointerleave", () => highlight(null))
    .on("click", (event, c) => select(c.clone));

  // ── d. a tick at each sample: day, then the sample(s) ───────────
  const ticks = svg.append("g").attr("class", "sample-ticks").selectAll("g")
    .data(samples.map((c, i) => ({ ...c, x: xs[i + 1] })))
    .join("g")
    .attr("transform", (c) => `translate(${c.x}, 0)`);
  ticks.append("line").attr("y1", 0).attr("y2", plotHeight + 4);
  ticks.append("text").attr("class", "tick-day").attr("y", plotHeight + 18)
    .text((c) => (fish.evenlySpaced ? "" : `day ${c.day}`));
  ticks.append("text").attr("class", "tick-sample").attr("y", plotHeight + (fish.evenlySpaced ? 18 : 34))
    .text((c) => c.samples.join(" + "));

  // keep the first and last labels inside the picture
  ticks.selectAll("text").attr("text-anchor", (c) => (
    c.x < 50 ? "start" : c.x > width - 50 ? "end" : "middle"));
}

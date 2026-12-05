// ═════════════════════════════════════════════════════════════════
//  drag-pan.js · Grab a panel and drag it to move along the chromosome
// ═════════════════════════════════════════════════════════════════
//
//  Used by the samples panel and the log2 panel. It's the same
//  "scroll" as sliding the overview box on the chromosome track:
//
//      press ──► drag ──────────────────────► let go
//                onPan(window, "move")         onPan(window, "end")
//                on every movement: the        the samples list
//                plot follows your hand        updates now
//
//  A press that hardly moves (< 4 px) is still a CLICK, so clicking a
//  sample's row keeps working. D3's drag swallows the click after a
//  real drag, so a drag never opens a sample by accident.
//
//  Touch is left alone on purpose: on a phone, a finger on these tall
//  panels should scroll the page, not the genome.
// ═════════════════════════════════════════════════════════════════

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { shiftWindow } from "./track-layout.js";

const CLICK_DISTANCE = 4;     // px a press may wander and still be a click


//  target      the element to grab (a d3 selection, e.g. the overlay)
//  getView()   → { x, chromInfo } as the panel draws them right now,
//                or null when there's nothing to drag
//  onPan(window, "move" | "end")   window = [lo, hi] in bp on the chromosome
export function enableDragPan(target, { getView, onPan }) {
  let start = null;           // { px, window, bpPerPx, length } at the press
  let last = null;            // the latest window, sent again on "end"

  const drag = d3.drag()
    .touchable(false)                         // fingers scroll the page
    .clickDistance(CLICK_DISTANCE)

    // ── press: remember where the window was ───────────────────────
    .on("start", (event) => {
      const view = getView();
      if (!view?.x) { start = null; return; }
      const { x, chromInfo } = view;
      const [g0, g1] = x.domain();            // genome coordinates
      const [p0, p1] = x.range();             // pixels
      start = {
        px: event.x,
        window: [g0 - chromInfo.offset, g1 - chromInfo.offset],
        bpPerPx: (g1 - g0) / (p1 - p0),
        length: chromInfo.length,
      };
      last = null;
    })

    // ── drag: slide the window by however far the pointer has moved ─
    .on("drag", (event) => {
      if (!start) return;
      const movedPx = event.x - start.px;
      if (!last && Math.abs(movedPx) < CLICK_DISTANCE) return;   // still a click
      d3.select(target.node().ownerSVGElement ?? target.node()).classed("grabbing", true);
      // drag right → see what's to the left → the window moves LEFT
      last = shiftWindow(start.window, -movedPx * start.bpPerPx, start.length);
      onPan(last, "move");
    })

    // ── let go: tell the page we're done (only if we actually moved) ─
    .on("end", () => {
      d3.select(target.node().ownerSVGElement ?? target.node()).classed("grabbing", false);
      if (start && last) onPan(last, "end");
      start = null;
      last = null;
    });

  target.call(drag);
}

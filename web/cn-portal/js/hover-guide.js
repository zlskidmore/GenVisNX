// ═════════════════════════════════════════════════════════════════
//  hover-guide.js · One dashed line through every panel
// ═════════════════════════════════════════════════════════════════
//
//  Hover ANY panel and a dashed vertical line marks the same genome
//  position in ALL of them:
//
//      cohort plot    ┆
//      track          ┆        ← all four panels share one x-axis,
//      samples        ┆          so one position = one column
//      log2           ┆
//
//  How it's wired (main.js):
//    a panel's pointermove  → onHover(genomeBp)   → every panel's showGuide(bp)
//    a panel's pointerleave → onHover(null)       → every panel hides its line
//
//  Positions are GENOME bp (chromosome offset included), the same units
//  as the shared x-scale every panel gets in drawWindow({ x }).
// ═════════════════════════════════════════════════════════════════


//  svg      the panel's d3 <svg> selection (the line is added on top)
//  returns  { show(px, top, bottom), hide() }
export function createGuideLine(svg) {
  const line = svg.append("line")
    .attr("class", "hover-line")            // dashed, no pointer events (CSS)
    .style("display", "none");

  return {
    show(px, top, bottom) {
      line.style("display", null)
        .attr("x1", px).attr("x2", px)
        .attr("y1", top).attr("y2", bottom);
    },
    hide() {
      line.style("display", "none");
    },
  };
}


//  Where should the line go in a panel, if anywhere?
//    x            the panel's x-scale (genome bp → px), or null
//    bp           the hovered genome position, or null
//    left, right  the panel's plotting area, in px
//  returns  px, or null when there's nothing to draw
export function guidePx(x, bp, left, right) {
  if (!x || bp === null || bp === undefined) return null;
  const px = x(bp);
  return px >= left && px <= right ? px : null;
}

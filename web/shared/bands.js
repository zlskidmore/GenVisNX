// ═════════════════════════════════════════════════════════════════
//  bands.js · How a cytoband is painted (CN track and SV circos)
// ═════════════════════════════════════════════════════════════════
//
//  Two ways, decided by the cytoband file (make_annotation.py):
//
//    the file has colours   each band is painted in ITS colour, at full
//                           strength: gneg #FFFFFF, gpos100 #000000,
//                           acen #660033, gvar #660099, …
//    no colours (UCSC's     each band is the page's ink at a strength
//    plain cytoBand.txt)    set by its Giemsa stain (the page's STAIN
//                           table), so it follows light / dark mode
//
//  A band here is a row object: { start, end, name, stain, color? }.
//  Use both on a d3 selection:
//      .style("fill", bandFill)
//      .style("fill-opacity", (b) => bandOpacity(b, STAIN))
// ═════════════════════════════════════════════════════════════════

// The file's colour, or null: null leaves the CSS fill (the ink) in charge
export const bandFill = (band) => band.color ?? null;

// Full strength for a file colour; otherwise the stain's strength
export const bandOpacity = (band, stainTable) =>
  band.color ? 1 : (stainTable[band.stain] ?? 0.1);

// One chromosome's columns → row objects (the colour only if the file had one)
//   bands  { start: [...], end: [...], name: [...], stain: [...], color?: [...] }
export function bandRowsOf(bands) {
  return bands.start.map((start, i) => ({
    start,
    end: bands.end[i],
    name: bands.name[i],
    stain: bands.stain[i],
    color: bands.color?.[i] ?? null,
  }));
}

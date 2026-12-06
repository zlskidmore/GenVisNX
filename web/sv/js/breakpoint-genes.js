// ═════════════════════════════════════════════════════════════════
//  breakpoint-genes.js · Which gene is at a breakpoint?
// ═════════════════════════════════════════════════════════════════
//
//  The VCF doesn't say (Manta doesn't annotate genes), so we look the
//  position up in the same gene files the CN track and the lollipop
//  plot use: one JSON per chromosome, made from the GTF by
//  cn-portal/tools/make_annotation.py.
//
//      genes/chr9.json   { name: […], type: […], strand: […], start: […], end: […], … }
//
//  The files are big (chr1 is ~1 MB), so a chromosome is fetched only
//  the first time a breakpoint on it is looked at, then kept.
//  If the files were never made, the panel just says so: the page
//  works without them, it only loses the gene names.
//
//  COORDINATES
//    The files are ZERO-based, half-open [start, end), like the engine
//    and BED. The VCF is ONE-based. A VCF position p is base p − 1 in
//    the files' terms, so it is inside a gene when start ≤ p − 1 < end.
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Settings
// ─────────────────────────────────────────────────────────────────
//  Protein-coding genes are named first; lncRNAs only if no protein-
//  coding gene is there. "Nearest" looks this far either side.
const TYPE_RANK = { protein_coding: 0, lncRNA: 1 };
const NEAREST_WITHIN = 250_000;


// ─────────────────────────────────────────────────────────────────
//  2. The lookup itself (PURE: tested)
// ─────────────────────────────────────────────────────────────────
//
//  table   a parsed genes/<chrom>.json
//  pos     one-based VCF position
//
//  Returns
//    { inside: [ {name, strand, type}, … ],      genes the breakpoint is IN
//      nearest: {name, strand, distance, side} | null }
//                                             only when `inside` is empty:
//                                             the closest protein-coding gene
//                                             within NEAREST_WITHIN, and whether
//                                             the breakpoint is "upstream" of it
//                                             (before its 5′ end) or "downstream"
// ─────────────────────────────────────────────────────────────────
export function genesAt(table, pos) {
  const base = pos - 1;                                 // one-based → zero-based
  const inside = [];
  let nearest = null;

  for (let i = 0; i < table.start.length; i += 1) {
    const start = table.start[i];
    const end = table.end[i];
    const type = table.type?.[i] ?? "protein_coding";
    const gene = { name: table.name[i], strand: table.strand[i], type };

    // ── a. inside the gene ─────────────────────────────────────
    if (start <= base && base < end) {
      inside.push(gene);
      continue;
    }

    // ── b. near it (protein-coding only, so the hint is useful) ─
    if (type !== "protein_coding") continue;
    const distance = base < start ? start - base : base - end + 1;
    if (distance <= NEAREST_WITHIN && (!nearest || distance < nearest.distance)) {
      // "upstream" = on the gene's 5′ side, which depends on its strand
      const before = base < start;
      const upstream = gene.strand === "-" ? !before : before;
      nearest = { ...gene, distance, side: upstream ? "upstream" : "downstream" };
    }
  }

  inside.sort((x, y) => (TYPE_RANK[x.type] ?? 9) - (TYPE_RANK[y.type] ?? 9) || x.name.localeCompare(y.name));
  return { inside, nearest: inside.length ? null : nearest };
}

// The one gene to name a breakpoint by (for fusion names): the first
// gene it's inside, or null
export const mainGene = (hit) => hit?.inside[0] ?? null;


// ─────────────────────────────────────────────────────────────────
//  3. Fetching the files, once each
// ─────────────────────────────────────────────────────────────────
//
//  baseUrl   the genes/ folder (a URL)
//
//  Returns  lookup(chrom, pos) → Promise of genesAt()'s result,
//           or of null when that chromosome's file can't be loaded
// ─────────────────────────────────────────────────────────────────
export function createGeneLookup(baseUrl) {
  const tables = new Map();                             // chrom → Promise of the table (or null)

  return async function lookup(chrom, pos) {
    if (!tables.has(chrom)) {
      tables.set(chrom, fetch(new URL(`${chrom}.json`, baseUrl))
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null));
    }
    const table = await tables.get(chrom);
    return table ? genesAt(table, pos) : null;
  };
}

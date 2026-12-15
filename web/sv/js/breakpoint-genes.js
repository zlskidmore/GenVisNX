// ═════════════════════════════════════════════════════════════════
//  breakpoint-genes.js · Which gene is at a breakpoint, and which exon?
// ═════════════════════════════════════════════════════════════════
//
//  The VCF doesn't say (Manta doesn't annotate genes), so we look the
//  position up in the same gene files the CN track and the lollipop
//  plot use: one JSON per chromosome, made from the GTF by
//  cn-portal/tools/make_annotation.py.
//
//      genes/chr9.json   { name: […], type: […], strand: […], start: […], end: […],
//                          exons: [[s0, e0, s1, e1, …], …], … }
//
//  Each gene is drawn from ONE transcript (GENCODE's "Ensembl canonical"),
//  whose exons are stored flat and in genome order.
//
//  The files are big (chr1 is ~1 MB), so a chromosome is fetched only
//  the first time it's needed, then kept. If the files were never made,
//  the page still works; it only loses the gene names and the exons.
//
//  COORDINATES
//    The files are ZERO-based, half-open [start, end), like the engine
//    and BED. The VCF is ONE-based. A VCF position p is base p − 1 in
//    the files' terms, so it is inside a gene when start ≤ p − 1 < end.
//
//  PURE except §5 (fetching). Tested by  node --test web/sv/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Settings
// ─────────────────────────────────────────────────────────────────
//  Protein-coding genes are named first; lncRNAs only if no protein-
//  coding gene is there. "Nearest" looks this far either side.
const TYPE_RANK = { protein_coding: 0, lncRNA: 1 };
const NEAREST_WITHIN = 250_000;


// ─────────────────────────────────────────────────────────────────
//  2. A gene's exons, numbered the way biologists number them
// ─────────────────────────────────────────────────────────────────
//
//  flat    [s0, e0, s1, e1, …] in GENOME order (left to right)
//  strand  "+" or "-"
//
//  Returns [{ start, end, number }, …] still left to right, where
//  exon 1 is at the gene's 5′ end: the LEFT for a + strand gene, the
//  RIGHT for a − strand gene.
//
//      + strand   ▮1──▮2──▮3──▮4  →
//      − strand   ▮4──▮3──▮2──▮1  ←
// ─────────────────────────────────────────────────────────────────
export function numberedExons(flat, strand) {
  const n = flat.length / 2;
  const exons = [];
  for (let k = 0; k < n; k += 1) {
    exons.push({ start: flat[2 * k], end: flat[2 * k + 1], number: strand === "-" ? n - k : k + 1 });
  }
  return exons;
}


// ─────────────────────────────────────────────────────────────────
//  3. Where in the gene a breakpoint falls
// ─────────────────────────────────────────────────────────────────
//
//  base    ZERO-based position (already converted from the VCF)
//
//  Returns one of
//    { kind: "exon",   number: 5,  of: 23 }     inside exon 5
//    { kind: "intron", number: 13, of: 23 }     in intron 13: after exon 13
//                                               (in the gene's own direction)
//    { kind: "outside", of: 23 }                in the gene's span, but outside
//                                               the drawn transcript
//
//  Intron k is the one between exons k and k + 1, counted 5′ → 3′.
//  On the − strand that intron sits to the LEFT of exon k.
// ─────────────────────────────────────────────────────────────────
export function regionInGene(flat, strand, base) {
  const exons = numberedExons(flat, strand);
  const of = exons.length;
  if (!of || base < exons[0].start || base >= exons[of - 1].end) return { kind: "outside", of };

  for (let k = 0; k < of; k += 1) {
    const exon = exons[k];
    if (base >= exon.start && base < exon.end) return { kind: "exon", number: exon.number, of };
    const next = exons[k + 1];
    if (next && base >= exon.end && base < next.start) {
      // between two exons: name the intron by the exon on its 5′ side
      return { kind: "intron", number: Math.min(exon.number, next.number), of };
    }
  }
  return { kind: "outside", of };
}

// "intron 13 of 23", "exon 5 of 23", "outside the canonical transcript"
export function regionWords(region) {
  if (!region) return "";
  if (region.kind === "outside") return "outside its canonical transcript";
  return `${region.kind} ${region.number} of ${region.of}`;
}


// ─────────────────────────────────────────────────────────────────
//  4. The lookup itself
// ─────────────────────────────────────────────────────────────────
//
//  table   a parsed genes/<chrom>.json
//  pos     ONE-based VCF position
//
//  Returns
//    { inside: [ {name, strand, type, start, end, region}, … ],
//                                     genes the breakpoint is IN, each with
//                                     where in it (§3)
//      nearest: {name, strand, distance, side} | null }
//                                     only when `inside` is empty: the closest
//                                     protein-coding gene within NEAREST_WITHIN,
//                                     and whether the breakpoint is "upstream"
//                                     of it (before its 5′ end) or "downstream"
// ─────────────────────────────────────────────────────────────────
export function genesAt(table, pos) {
  const base = pos - 1;                                 // one-based → zero-based
  const inside = [];
  let nearest = null;

  for (let i = 0; i < table.start.length; i += 1) {
    const start = table.start[i];
    const end = table.end[i];
    const type = table.type?.[i] ?? "protein_coding";
    const gene = { name: table.name[i], strand: table.strand[i], type, start, end };

    // ── a. inside the gene: which exon or intron ─────────────────
    if (start <= base && base < end) {
      const flat = table.exons?.[i];
      inside.push({ ...gene, region: flat ? regionInGene(flat, gene.strand, base) : null });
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
//  4b. Which exons a fusion keeps
// ─────────────────────────────────────────────────────────────────
//
//  A fusion transcript is the 5′ partner's exons up to the breakpoint,
//  spliced onto the 3′ partner's exons from the breakpoint on:
//
//      5′ partner, break in intron 13      keeps exons 1 … 13
//      3′ partner, break in intron 19      keeps exons 20 … last
//      a break INSIDE exon k               keeps exon k, cut short
//
//  role     "5" or "3": which partner this gene is
//  region   regionInGene()'s answer
//
//  Returns { from, to, partial } (exon numbers, inclusive), or null
//  when the break is outside the transcript.
// ─────────────────────────────────────────────────────────────────
export function keptExons(role, region) {
  if (!region || region.kind === "outside") return null;
  const k = region.number;
  const partial = region.kind === "exon";
  if (role === "5") return { from: 1, to: k, partial };
  return { from: region.kind === "intron" ? k + 1 : k, to: region.of, partial };
}


// ─────────────────────────────────────────────────────────────────
//  5. Fetching the files, once each
// ─────────────────────────────────────────────────────────────────
//
//  baseUrl   the genes/ folder (a URL)
//
//  Returns  lookup(chrom, pos) → Promise of genesAt()'s result,
//           or of null when that chromosome's file can't be loaded.
//           lookup.table(chrom) → Promise of the whole table (or null),
//           for the gene track of the unrolled chromosome.
// ─────────────────────────────────────────────────────────────────
export function createGeneLookup(baseUrl) {
  const tables = new Map();                             // chrom → Promise of the table (or null)

  function table(chrom) {
    if (!tables.has(chrom)) {
      tables.set(chrom, fetch(new URL(`${chrom}.json`, baseUrl))
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null));
    }
    return tables.get(chrom);
  }

  async function lookup(chrom, pos) {
    const t = await table(chrom);
    return t ? genesAt(t, pos) : null;
  }
  lookup.table = table;
  return lookup;
}

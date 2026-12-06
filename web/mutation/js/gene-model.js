// ═════════════════════════════════════════════════════════════════
//  gene-model.js · One gene's structure, and an axis to draw it on
// ═════════════════════════════════════════════════════════════════
//
//  WHERE THE GENES COME FROM
//    The GTF, via the CN portal's tool, which writes one small file per
//    chromosome (cn-portal/tools/make_annotation.py):
//
//      genes/chr17.json   { id: […], name: […], strand: […], start: […],
//                           end: […], transcript: […], exons: [[…]…],
//                           cds: [[start, end] or null, …] }
//
//    Columnar (one array per column), like cohort.json. A gene is
//    drawn from ONE transcript: GENCODE's "Ensembl canonical" one.
//
//  COORDINATES
//    The files are ZERO-based, half-open [start, end), like the engine.
//    A VCF is ONE-based. variantStart() (§3) converts.
//
//  THE AXIS (§4): why not just a straight genomic scale?
//    TP53 spans ~26 kb, but its exons add up to ~2.5 kb. On a true
//    scale the exons, where almost every mutation that matters sits,
//    get a tenth of the width. So by default:
//
//      exons    share 70% of the width, in proportion to their length
//      introns  share the other 30% (with the flanks), in proportion
//               to √length: a long intron is still longer, but not 20×
//
//      true:        ▮────────────────────▮▮───▮──────────────▮
//      compressed:  ▮▮▮───────▮▮▮▮▮──▮▮▮▮▮───▮▮▮▮──────▮▮▮▮▮▮
//
//    Inside one piece the scale is still linear, so every position has
//    exactly one place. A switch on the page shows the true scale.
//
//  PURE: no page, no fetch. Tested by  node --test web/mutation/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Settings
// ─────────────────────────────────────────────────────────────────
export const FLANK = 2000;            // bp shown either side of the gene (promoters!)
const EXON_SHARE = 0.7;               // compressed axis: the exons' share of the width


// ─────────────────────────────────────────────────────────────────
//  2. One gene out of a chromosome's file
// ─────────────────────────────────────────────────────────────────
//
//  "17" and "chr17" are the same chromosome; the files say "chr17".
// ─────────────────────────────────────────────────────────────────
export function normalizeChrom(name) {
  return String(name).startsWith("chr") ? String(name) : `chr${name}`;
}

//  table   a genes/<chrom>.json, already parsed
//  name    a gene symbol, "TP53"
//
//  Returns
//    { id, name, chrom, strand, start, end, transcript,
//      exons: [[start, end], …]   in genome order (left to right)
//      cds:   [start, end] or null }
//  or null if the chromosome has no gene by that name.
export function geneFromTable(table, name, chrom) {
  const i = table.name.indexOf(name);
  if (i === -1) return null;

  // exons are stored flat, [s0, e0, s1, e1, …]: pair them up
  const flat = table.exons[i];
  const exons = [];
  for (let k = 0; k < flat.length; k += 2) exons.push([flat[k], flat[k + 1]]);
  exons.sort((a, b) => a[0] - b[0]);

  return {
    id: table.id[i],
    name,
    chrom: normalizeChrom(chrom),
    strand: table.strand[i],
    start: table.start[i],
    end: table.end[i],
    transcript: table.transcript?.[i] ?? null,     // older files have no transcript column
    exons,
    cds: table.cds?.[i] ?? null,
  };
}


// ─────────────────────────────────────────────────────────────────
//  3. Where a variant sits
// ─────────────────────────────────────────────────────────────────
//
//  variantStart: the first changed base, zero-based.
//
//      VCF                         change starts at   zero-based
//      POS 100  C > T              base 100           99
//      POS 100  CAG > C            base 101 (AG gone) 100     the "C" is padding
//      POS 100  C > CT             after base 100     100
//
//  regionOf: what part of the gene that base is in.
//      "cds"     coding part of an exon
//      "utr"     non-coding part of an exon (5′ or 3′ UTR)
//      "intron"  between two exons
//      "gene"    inside the gene, but outside the drawn transcript
//                (another transcript of the gene reaches further)
//      "flank"   outside the gene (the promoter, upstream)
// ─────────────────────────────────────────────────────────────────
export function variantStart(pos, ref, alt) {
  const padded = ref.length !== alt.length && ref[0] === alt[0];
  return padded ? pos : pos - 1;
}

// Where a 0-based position falls:
//   "cds" / "utr"   in an exon (coding part / untranslated part)
//   "intron"        between this transcript's first and last exon
//   "gene"          inside the gene, beyond this transcript's exons
//   "flank"         outside the gene altogether
export function regionOf(model, pos0) {
  if (pos0 < model.start || pos0 >= model.end) return "flank";
  const inExon = model.exons.some(([s, e]) => pos0 >= s && pos0 < e);
  if (inExon) {
    const coding = model.cds && pos0 >= model.cds[0] && pos0 < model.cds[1];
    return coding ? "cds" : "utr";
  }
  const first = model.exons[0]?.[0] ?? model.start;
  const last = model.exons.at(-1)?.[1] ?? model.end;
  return pos0 >= first && pos0 < last ? "intron" : "gene";
}


// ─────────────────────────────────────────────────────────────────
//  3b. The exons, split into coding and UTR pieces, and numbered
// ─────────────────────────────────────────────────────────────────
//
//  Exon 1 is the 5′ one: the LEFTMOST on the + strand, the RIGHTMOST
//  on the − strand (TP53 is on −, so its exon 1 is on the right).
//
//      exon  [100 ──────────── 400)        cds [250, 900)
//      →     utr [100, 250)  cds [250, 400)
// ─────────────────────────────────────────────────────────────────
export function exonParts(model) {
  const n = model.exons.length;
  const parts = [];
  model.exons.forEach(([s, e], k) => {
    const exon = model.strand === "-" ? n - k : k + 1;
    const [c0, c1] = model.cds ?? [Infinity, -Infinity];
    // up to three pieces: UTR before the CDS, the CDS, UTR after it
    const cuts = [s, Math.min(Math.max(c0, s), e), Math.min(Math.max(c1, s), e), e];
    for (let p = 0; p < 3; p++) {
      if (cuts[p + 1] > cuts[p]) {
        parts.push({ start: cuts[p], end: cuts[p + 1], kind: p === 1 ? "cds" : "utr", exon });
      }
    }
  });
  return parts;
}


// ─────────────────────────────────────────────────────────────────
//  4. The axis: genomic position → a fraction of the width (0…1)
// ─────────────────────────────────────────────────────────────────
//
//  The window is the gene ± FLANK, cut into pieces at every exon edge:
//
//      flank │ gene │ exon │ intron │ exon │ … │ exon │ gene │ flank
//
//  Each piece gets [u0, u1), a slice of 0…1. mode "true" makes every
//  base the same width; mode "compressed" is the 70 / 30 split above.
//
//  Returns { start, end, segments, toU(pos0) }
// ─────────────────────────────────────────────────────────────────
export function buildAxis(model, { flank = FLANK, mode = "compressed" } = {}) {
  const start = Math.max(0, model.start - flank);
  const end = model.end + flank;

  // ── a. the pieces, left to right ─────────────────────────────
  const segments = [];
  const push = (s, e, kind) => { if (e > s) segments.push({ start: s, end: e, kind }); };
  push(start, model.start, "flank");
  let cursor = model.start;
  for (const [s, e] of model.exons) {
    push(cursor, s, cursor === model.start ? "gene" : "intron");
    push(Math.max(s, cursor), e, "exon");
    cursor = Math.max(cursor, e);
  }
  push(cursor, model.end, model.exons.length ? "gene" : "intron");
  push(model.end, end, "flank");

  // ── b. each piece's weight, then its slice of 0…1 ────────────
  const length = (seg) => seg.end - seg.start;
  const hasExons = segments.some((seg) => seg.kind === "exon");
  const exonTotal = segments.filter((seg) => seg.kind === "exon").reduce((a, seg) => a + length(seg), 0);
  const otherTotal = segments.filter((seg) => seg.kind !== "exon").reduce((a, seg) => a + Math.sqrt(length(seg)), 0);

  const weight = (seg) => {
    if (mode !== "compressed" || !hasExons || otherTotal === 0) return length(seg) / (end - start);
    return seg.kind === "exon"
      ? EXON_SHARE * length(seg) / exonTotal
      : (1 - EXON_SHARE) * Math.sqrt(length(seg)) / otherTotal;
  };

  let u = 0;
  for (const seg of segments) {
    seg.u0 = u;
    u += weight(seg);
    seg.u1 = u;
  }
  segments.at(-1).u1 = 1;                         // no rounding gap at the right edge

  // ── c. the look-up: find the piece, then go linearly inside it ─
  function toU(pos0) {
    if (pos0 <= start) return 0;
    if (pos0 >= end) return 1;
    const seg = segments.find((x) => pos0 < x.end) ?? segments.at(-1);
    return seg.u0 + ((pos0 - seg.start) / length(seg)) * (seg.u1 - seg.u0);
  }

  return { start, end, segments, toU };
}

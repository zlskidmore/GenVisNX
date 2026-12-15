// ═════════════════════════════════════════════════════════════════
//  vcf.js · Reading a VEP-annotated VCF into a list of mutations
// ═════════════════════════════════════════════════════════════════
//
//  IN    the text of a VCF that Ensembl VEP annotated (INFO/CSQ)
//  OUT   {
//          samples:   ["S003", "S007", …]        every sample column, in file order
//          variants:  [ { sample, gene, classId, group, consequence, chrom, pos,
//                         ref, alt, hgvsp, proteinPosition, vaf, csq }, … ]
//                     one row per sample × allele, EVERY passing call
//                     (the lollipop plot draws them all)
//          mutations: the variants that change the protein (classId not
//                     null): what the oncoprint draws
//          skipped:   { filtered, notCoding, noAnnotation }   counts, for the page's note
//        }
//
//  Like the engine's plan (LEARNING.md, stage 1) but in the browser, so
//  the page can open a VCF with no Python step. One row per mutation is
//  the "long" table you'd build in R with tidyr::separate_rows().
//
//  THE FOUR GOTCHAS, each handled in its own section below
//    §2  the CSQ field ORDER is in the header, not fixed
//    §4  the CSQ Allele isn't the ALT: VEP trims the shared first base
//    §5  one allele has one CSQ entry PER TRANSCRIPT: pick one
//    §6  a multiallelic GT like 1/2 carries TWO different mutations
//
//  WHAT COUNTS (the same rule everywhere on the page)
//    • FILTER is PASS or "."               (filtered calls never count)
//    • the sample's genotype has the allele (0/1, 1/1, 1|0, 1/2…)
//    • for the ONCOPRINT, also: the picked transcript's consequence is
//      a plotted class (consequence.js). Synonymous, intron… are kept
//      in `variants` for the lollipop plot, and counted in
//      skipped.notCoding for the oncoprint's note.
//
//  PURE: no page, no fetch. Tested by  node --test web/mutation/test/
// ═════════════════════════════════════════════════════════════════

import { classify, otherGroup, severityRank } from "./consequence.js";


// ─────────────────────────────────────────────────────────────────
//  1. The fixed VCF columns (0-based, like Python; R would say 1–9)
// ─────────────────────────────────────────────────────────────────
const COL = { CHROM: 0, POS: 1, ID: 2, REF: 3, ALT: 4, QUAL: 5, FILTER: 6, INFO: 7, FORMAT: 8 };
const FIRST_SAMPLE = 9;


// ─────────────────────────────────────────────────────────────────
//  2. The header: sample names and the CSQ field names
// ─────────────────────────────────────────────────────────────────
//
//  VEP writes the order of its fields into the header line for CSQ:
//
//    ##INFO=<ID=CSQ,…,Description="Consequence annotations from Ensembl VEP.
//            Format: Allele|Consequence|IMPACT|SYMBOL|…">
//
//  The order depends on how VEP was run (--fields, plugins…), so we
//  always READ it rather than assume it.
// ─────────────────────────────────────────────────────────────────
export function csqFieldsFromHeader(line) {
  const match = line.match(/^##INFO=<ID=CSQ,.*Format: ([^">]+)/);
  return match ? match[1].trim().split("|") : null;
}

// From the ## lines: the CSQ field names; from #CHROM: the sample names
export function parseHeader(lines) {
  let csqFields = null;
  let samples = null;
  for (const line of lines) {
    if (line.startsWith("##INFO=<ID=CSQ,")) csqFields = csqFieldsFromHeader(line);
    if (line.startsWith("#CHROM")) {
      samples = line.split("\t").slice(FIRST_SAMPLE);
      break;                                           // the data starts next
    }
  }
  if (!samples) throw new Error("No #CHROM line: is this a VCF?");
  if (!csqFields) throw new Error("No INFO/CSQ in the header: was this VCF annotated with VEP?");
  return { samples, csqFields };
}


// ─────────────────────────────────────────────────────────────────
//  3. INFO/CSQ → a list of entries, each a { field: value } object
// ─────────────────────────────────────────────────────────────────
//
//    CSQ=T|missense_variant|…,A|missense_variant|…
//        └── entry 1 ───────┘ └── entry 2 ───────┘    split on ","
//         Allele|Consequence|…                         then on "|"
// ─────────────────────────────────────────────────────────────────
export function readCsq(info, csqFields) {
  const part = info.split(";").find((p) => p.startsWith("CSQ="));
  if (!part) return [];
  return part.slice(4).split(",").map((entry) => {
    const values = entry.split("|");
    return Object.fromEntries(csqFields.map((field, i) => [field, values[i] ?? ""]));
  });
}


// ─────────────────────────────────────────────────────────────────
//  4. Gotcha: matching an ALT to its CSQ Allele
// ─────────────────────────────────────────────────────────────────
//
//  For indels VCF repeats one base before the change; VEP drops it:
//
//      REF   ALT    CSQ Allele
//      C     T      T          SNV: nothing to trim
//      CAG   C      -          deletion: "C" shared → trimmed → empty → "-"
//      C     CT     T          insertion: "C" shared → trimmed → "T"
//
//  VEP decides ONCE PER RECORD: it trims only if the REF and EVERY ALT
//  start with the same base. So in a record with ALT = T,CT the SNV
//  stops the trimming, and the insertion's CSQ Allele stays "CT".
//  That's why this takes ALL the ALTs, not one.
//
//  (If VEP was run with --allele_number, each entry also has
//   ALLELE_NUM, which §5 prefers: no guessing at all.)
// ─────────────────────────────────────────────────────────────────
export function vepAlleles(ref, alts) {
  const first = ref[0];
  const trim = alts.every((alt) => alt[0] === first && alt !== "*");
  if (!trim) return alts.slice();
  return alts.map((alt) => alt.slice(1) || "-");
}


// ─────────────────────────────────────────────────────────────────
//  5. Gotcha: one annotation per allele
// ─────────────────────────────────────────────────────────────────
//
//  An allele gets one CSQ entry PER TRANSCRIPT, and they can disagree
//  (missense in one transcript, intron in another). We pick ONE:
//
//      1. the entry VEP flagged PICK=1 (if VEP ran with --pick / --flag_pick)
//      2. else a canonical transcript (CANONICAL=YES)
//      3. else any of them
//
//  Several left? The most severe plotted class, then the first. There
//  can be several CANONICAL ones, one per GENE: a missense change in
//  one gene may also be "upstream" of the gene next door, and we want
//  the missense. (engine/genvisnx/mut_bundle.py follows the same rules.)
//
//  `alleleNumber` is 1 for the first ALT, 2 for the second…
// ─────────────────────────────────────────────────────────────────
export function entriesForAllele(entries, alleleNumber, csqAllele) {
  // ALLELE_NUM, when present, is exact
  if (entries.length && "ALLELE_NUM" in entries[0]) {
    return entries.filter((e) => Number(e.ALLELE_NUM) === alleleNumber);
  }
  return entries.filter((e) => e.Allele === csqAllele);
}

// VEP writes one CSQ entry per transcript. Pick the one to plot:
// VEP's own PICK flag, else the canonical transcript, else the most
// severe plotted class
export function pickEntry(entries) {
  if (!entries.length) return null;
  const flagged = entries.filter((e) => e.PICK === "1");
  const canonical = entries.filter((e) => e.CANONICAL === "YES");
  const candidates = flagged.length ? flagged : canonical.length ? canonical : entries;

  // sort() keeps ties in their old order, so equal entries stay "first wins"
  const rank = (e) => severityRank(classify(e.Consequence));
  return candidates.slice().sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)))[0];
}

// ─────────────────────────────────────────────────────────────────
//  6. Gotcha: which ALT alleles does a sample carry?
// ─────────────────────────────────────────────────────────────────
//
//      GT     alleles   carries
//      0/0    0,0       nothing
//      0/1    0,1       ALT 1
//      1|1    1,1       ALT 1        ("|" means phased; same for us)
//      1/2    1,2       ALT 1 AND ALT 2   ← two mutations from one record
//      ./.    .,.       nothing (no call)
//
//  Returns a Set of allele numbers (1, 2…), never 0.
// ─────────────────────────────────────────────────────────────────
export function carriedAlleles(gt) {
  const carried = new Set();
  if (!gt) return carried;
  for (const allele of gt.split(/[/|]/)) {
    const n = Number(allele);
    if (allele !== "." && Number.isInteger(n) && n > 0) carried.add(n);
  }
  return carried;
}


// ─────────────────────────────────────────────────────────────────
//  6b. The variant allele fraction, from FORMAT/AD (when there is one)
// ─────────────────────────────────────────────────────────────────
//
//  AD = reads supporting each allele: REF first, then each ALT.
//
//      AD 30,10      ALT 1 → 10 / (30 + 10) = 0.25
//      AD 20,5,15    ALT 2 → 15 / 40        = 0.375
//
//  null when there's no AD, or no reads at all.
// ─────────────────────────────────────────────────────────────────
export function alleleFraction(ad, alleleNumber) {
  if (!ad || ad === ".") return null;
  const depths = ad.split(",").map(Number);
  const total = depths.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const alt = depths[alleleNumber];
  return total > 0 && Number.isFinite(alt) ? alt / total : null;
}


// ─────────────────────────────────────────────────────────────────
//  7. One data line → its variants
// ─────────────────────────────────────────────────────────────────
//
//  `skipped` is updated in place, so the page can say how many calls
//  it read but didn't draw, and why.
// ─────────────────────────────────────────────────────────────────
export function isPassing(filter) {
  return filter === "PASS" || filter === ".";
}

// One variant, from its VEP annotation and where it was found.
// (Also how mutation-source.js makes them, from a prepared folder.)
export function makeVariant(entry, { sample, vaf, chrom, pos, ref, alt }) {
  return {
    sample,
    gene: entry.SYMBOL || entry.Gene || "(no symbol)",
    classId: classify(entry.Consequence),           // null = doesn't change the protein…
    group: otherGroup(entry.Consequence),           // …and then this says what it is
    consequence: entry.Consequence,
    hgvsp: entry.HGVSp ?? "",
    proteinPosition: entry.Protein_position ?? "",
    vaf,
    csq: entry,                                     // every VEP field (shared, not copied)
    chrom, pos, ref, alt,
  };
}

// One data line → one variant per (ALT allele × sample that carries it).
// Lines and alleles we leave out are counted in `skipped`, by reason.
export function parseRecord(line, { samples, csqFields }, skipped) {
  const cols = line.split("\t");
  const chrom = cols[COL.CHROM];
  const pos = Number(cols[COL.POS]);
  const ref = cols[COL.REF];
  const alts = cols[COL.ALT].split(",");

  // ── a. filtered calls never count ────────────────────────────
  if (!isPassing(cols[COL.FILTER])) {
    skipped.filtered += 1;
    return [];
  }

  // ── b. one picked annotation per ALT allele ──────────────────
  //    annotations[k] is for allele number k + 1
  const entries = readCsq(cols[COL.INFO], csqFields);
  const csqAlleles = vepAlleles(ref, alts);
  const annotations = alts.map((alt, k) => {
    const entry = pickEntry(entriesForAllele(entries, k + 1, csqAlleles[k]));
    return entry ? { entry, classId: classify(entry.Consequence) } : null;
  });

  // ── c. walk the samples; GT (and AD) are wherever FORMAT says ─
  const format = cols[COL.FORMAT].split(":");
  const gtIndex = format.indexOf("GT");
  const adIndex = format.indexOf("AD");
  if (gtIndex === -1) return [];

  const variants = [];
  for (let s = 0; s < samples.length; s++) {
    const fields = cols[FIRST_SAMPLE + s]?.split(":") ?? [];
    for (const n of carriedAlleles(fields[gtIndex])) {
      const note = annotations[n - 1];
      if (!note) { skipped.noAnnotation += 1; continue; }
      if (note.classId === null) skipped.notCoding += 1;   // kept, but not in the oncoprint
      variants.push(makeVariant(note.entry, {
        sample: samples[s],
        vaf: adIndex === -1 ? null : alleleFraction(fields[adIndex], n),
        chrom, pos, ref, alt: alts[n - 1],
      }));
    }
  }
  return variants;
}


// ─────────────────────────────────────────────────────────────────
//  8. The whole file
// ─────────────────────────────────────────────────────────────────
export function parseVcf(text) {
  const lines = text.split(/\r?\n/);
  const header = parseHeader(lines);

  const skipped = { filtered: 0, notCoding: 0, noAnnotation: 0 };
  const variants = [];
  for (const line of lines) {
    if (!line || line.startsWith("#")) continue;       // header and blank lines
    for (const v of parseRecord(line, header, skipped)) variants.push(v);
  }
  //  The oncoprint's "mutations": only the protein-changing ones
  const mutations = variants.filter((v) => v.classId !== null);
  return { samples: header.samples, variants, mutations, skipped };
}

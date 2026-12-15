// ═════════════════════════════════════════════════════════════════
//  sv-vcf.js · Reading a structural-variant VCF into a list of events
// ═════════════════════════════════════════════════════════════════
//
//  IN    the text of an SV VCF (written the way Manta writes one; DELLY,
//        GRIDSS and SvABA use the same shapes)
//  OUT   {
//          samples:  ["S003", "S007", …]      every sample column, in file order
//          events:   [ event, … ]             ONE per structural variant
//          skipped:  { filtered, insertions, offGenome, unknownType }
//        }
//
//  ONE EVENT, TWO BREAKPOINTS
//    Every SV joins two places in the genome. An event is:
//
//      { key, id, type, a: {chrom, pos, ci}, b: {chrom, pos, ci},
//        join, svlen, qual, filter, imprecise, alt, carriers }
//
//    type     DEL, DUP, INV (one chromosome) or BND (a "breakend";
//             a translocation when a and b are on different chromosomes)
//    a, b     the two breakpoints, one-based like the VCF. ci is the
//             confidence interval from CIPOS ([-230, 230]), or null
//    join     which ends meet at the junction (§4): "3to5", "5to3",
//             "3to3" or "5to5"
//    carriers [ { sample, gt, pr: [ref, alt], sr: [ref, alt] }, … ]
//             only the samples that HAVE the event (§5)
//
//  THE THREE GOTCHAS, each in its own section below
//    §3  a translocation is TWO records (one per side) that point at
//        each other with INFO/MATEID: count it ONCE
//    §4  the BND ALT ("N[chr9:130854000[") hides the partner's position
//        AND the direction of the join inside its brackets
//    §5  read support comes as "ref,alt" pairs, and "." when missing
//
//  WHAT COUNTS (the same rule everywhere on the page)
//    • FILTER is PASS or "."                 (filtered calls never drawn)
//    • both breakpoints are on chr1-22, X or Y
//    • the sample's genotype has the variant (0/1, 1/1); with no GT, any
//      variant-supporting read (PR or SR alt > 0) counts instead
//    Insertions are read but not drawn: they have one breakpoint, so
//    there's nothing to connect. The page's note counts them.
//
//  PURE: no page, no fetch. Tested by  node --test web/sv/test/
// ═════════════════════════════════════════════════════════════════

import { normalizeChrom } from "./genome.js";


// ─────────────────────────────────────────────────────────────────
//  1. The fixed VCF columns (0-based, like Python; R would say 1-9)
// ─────────────────────────────────────────────────────────────────
const COL = { CHROM: 0, POS: 1, ID: 2, REF: 3, ALT: 4, QUAL: 5, FILTER: 6, INFO: 7, FORMAT: 8 };
const FIRST_SAMPLE = 9;

// The SV types the page draws. Callers spell a few of them differently:
// Manta writes "DUP:TANDEM", others "DUP". Only the part before ":" counts.
export const DRAWN_TYPES = ["DEL", "DUP", "INV", "BND"];


// ─────────────────────────────────────────────────────────────────
//  2. Small readers
// ─────────────────────────────────────────────────────────────────

// "END=100;SVTYPE=DEL;IMPRECISE" → { END: "100", SVTYPE: "DEL", IMPRECISE: true }
// Like strsplit() then setNames() in R. A flag (no "=") becomes true.
export function parseInfo(text) {
  const info = {};
  if (!text || text === ".") return info;
  for (const part of text.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) info[part] = true;
    else info[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return info;
}

// "23,11" → [23, 11];  "." or missing → null
export function parsePair(text) {
  if (text === undefined || text === "." || text === "") return null;
  const [ref, alt] = text.split(",").map(Number);
  return Number.isFinite(ref) && Number.isFinite(alt) ? [ref, alt] : null;
}

// "-230,230" → [-230, 230];  missing → null
function parseCi(text) {
  if (!text) return null;
  const pair = text.split(",").map(Number);
  return pair.length === 2 && pair.every(Number.isFinite) ? pair : null;
}


// ─────────────────────────────────────────────────────────────────
//  3. (see §6) Translocations come as TWO records
// ─────────────────────────────────────────────────────────────────
//
//      chr9   130854000  MantaBND:7:0:1:0:0:0:0  N  ]chr22:23290555]N  … MATEID=MantaBND:7:0:1:0:0:0:1
//      chr22  23290555   MantaBND:7:0:1:0:0:0:1  N  N[chr9:130854000[  … MATEID=MantaBND:7:0:1:0:0:0:0
//
//  Same event, seen from each side. We keep the FIRST record we meet
//  and remember its ID; when its mate turns up, we skip it. (Like
//  dplyr::distinct() on an unordered pair of IDs.)
// ─────────────────────────────────────────────────────────────────


// ─────────────────────────────────────────────────────────────────
//  4. Reading a breakend ALT
// ─────────────────────────────────────────────────────────────────
//
//  The VCF spec (§5.4) packs two facts into the brackets:
//
//    ALT          the partner p is …               the join
//    t[p[         joined AFTER t, going right      3to5   this side's left piece → p's right piece
//    t]p]         joined AFTER t, going left       3to3   this side's left piece → p's left piece (reversed)
//    ]p]t         joined BEFORE t, from the left   5to3   p's left piece → this side's right piece
//    [p[t         joined BEFORE t, from the right  5to5   p's right piece (reversed) → this side's right piece
//
//  "3" and "5" name the END of each piece that touches the junction
//  (Manta's INFO/CT uses the same words). Where t is tells you which
//  end of THIS side; the bracket tells you which end of the partner.
//
//  Returns { chrom, pos, join } or null if the ALT isn't a breakend.
// ─────────────────────────────────────────────────────────────────
const BND_ALT = /^([A-Za-z.]*)([[\]])([^[\]:]+):(\d+)([[\]])([A-Za-z.]*)$/;

export function parseBndAlt(alt) {
  const m = BND_ALT.exec(alt);
  if (!m) return null;
  const [, before, bracket, chrom, pos] = m;
  const tFirst = before.length > 0;                    // "t[p[" / "t]p]": t comes first
  const join = tFirst
    ? (bracket === "[" ? "3to5" : "3to3")
    : (bracket === "]" ? "5to3" : "5to5");
  return { chrom, pos: Number(pos), join };
}

//  The join of the one-record types, written in the same words, so the
//  side panel can say which ends meet for every type (fusionName in
//  sv-data.js uses it):
//    DEL   the left piece's 3′ end meets the right piece's 5′ end
//    DUP   a tandem copy: B's left piece runs on into A's right piece
//    INV   one of its two junctions (an inversion makes two)
const JOIN_OF_TYPE = { DEL: "3to5", DUP: "5to3", INV: "3to3" };


// ─────────────────────────────────────────────────────────────────
//  5. Who carries it, with how many reads
// ─────────────────────────────────────────────────────────────────
//
//  FORMAT says which fields each sample column holds, in order:
//      GT:PR:SR      0/1:23,11:30,9
//
//    GT  the genotype; any non-zero allele means "has it"
//    PR  read PAIRS that straddle the breakpoint (they ENCOMPASS it)
//    SR  SPLIT reads that cross the junction itself (they SPAN it)
//
//  Both as "ref,alt". An IMPRECISE call has no split reads: SR is ".".
// ─────────────────────────────────────────────────────────────────
export function readCarriers(formatText, sampleCols, samples) {
  const keys = formatText.split(":");
  const at = (name) => keys.indexOf(name);
  const iGT = at("GT");
  const iPR = at("PR");
  const iSR = at("SR");

  const carriers = [];
  sampleCols.forEach((col, k) => {
    const values = col.split(":");
    const gt = iGT === -1 ? null : values[iGT] ?? null;
    const pr = iPR === -1 ? null : parsePair(values[iPR]);
    const sr = iSR === -1 ? null : parsePair(values[iSR]);

    // ── has it? the genotype says, if there is one ──────────────
    const hasGt = gt !== null && /[0-9]/.test(gt);
    const carries = hasGt
      ? /[1-9]/.test(gt)                                // 0/1, 1/1, 0|1 … (not 0/0 or ./.)
      : (pr?.[1] ?? 0) + (sr?.[1] ?? 0) > 0;            // no GT: any variant read
    if (carries) carriers.push({ sample: samples[k], gt, pr, sr });
  });
  return carriers;
}


// ─────────────────────────────────────────────────────────────────
//  6. The whole file
// ─────────────────────────────────────────────────────────────────
export function parseSvVcf(text) {
  let samples = [];
  const events = [];
  const skipped = { filtered: 0, insertions: 0, offGenome: 0, unknownType: 0 };
  const seen = new Set();                              // IDs kept so far (for §3)

  for (const line of text.split(/\r?\n/)) {
    // ── a. header lines ──────────────────────────────────────────
    if (line.startsWith("##") || line === "") continue;
    if (line.startsWith("#CHROM")) {
      samples = line.split("\t").slice(FIRST_SAMPLE);
      continue;
    }

    // ── b. one record ────────────────────────────────────────────
    const cols = line.split("\t");
    const info = parseInfo(cols[COL.INFO]);
    const id = cols[COL.ID];
    const alt = cols[COL.ALT];
    const type = String(info.SVTYPE ?? alt.replace(/[<>]/g, "")).split(":")[0];

    // ── c. a translocation's second record: already counted (§3) ─
    const mates = String(info.MATEID ?? "").split(",").filter(Boolean);
    if (mates.some((m) => seen.has(m))) continue;
    if (id !== ".") seen.add(id);

    // ── d. filtered calls never count ───────────────────────────
    const filter = cols[COL.FILTER];
    if (filter !== "PASS" && filter !== ".") {
      skipped.filtered += 1;
      continue;
    }

    // ── e. the two breakpoints ───────────────────────────────────
    if (type === "INS") {
      skipped.insertions += 1;
      continue;
    }
    if (!DRAWN_TYPES.includes(type)) {
      skipped.unknownType += 1;
      continue;
    }
    const chromA = normalizeChrom(cols[COL.CHROM]);
    const posA = Number(cols[COL.POS]);
    let chromB;
    let posB;
    let join;
    if (type === "BND") {
      const partner = parseBndAlt(alt);
      if (!partner) {
        skipped.unknownType += 1;                      // a single breakend ("N.") has no partner
        continue;
      }
      chromB = normalizeChrom(partner.chrom);
      posB = partner.pos;
      join = partner.join;
    } else {
      chromB = chromA;
      posB = Number(info.END);
      join = JOIN_OF_TYPE[type];
    }
    if (!chromA || !chromB || !Number.isFinite(posA) || !Number.isFinite(posB)) {
      skipped.offGenome += 1;                          // chrM, alt contigs, a missing END …
      continue;
    }

    // ── f. who has it ────────────────────────────────────────────
    const carriers = cols.length > FIRST_SAMPLE
      ? readCarriers(cols[COL.FORMAT], cols.slice(FIRST_SAMPLE), samples)
      : [];

    // ── g. the event, in the shape every SV module reads ─────────
    //      No CIEND: the end gets the start's uncertainty (CIPOS),
    //      except a BND, whose other end is in another record.
    //      An event with no VCF ID gets a made-up key, unique in the file.
    const svlen = info.SVLEN !== undefined ? Number(String(info.SVLEN).split(",")[0]) : null;
    const qual = cols[COL.QUAL] === "." ? null : Number(cols[COL.QUAL]);
    events.push({
      key: id !== "." ? id : `${chromA}:${posA}:${type}:${events.length}`,
      id,
      type,
      a: { chrom: chromA, pos: posA, ci: parseCi(info.CIPOS) },
      b: { chrom: chromB, pos: posB, ci: parseCi(info.CIEND ?? (type === "BND" ? null : info.CIPOS)) },
      join,
      svlen: Number.isFinite(svlen) ? svlen : null,
      qual,
      filter,
      imprecise: info.IMPRECISE === true,
      alt,
      carriers,
    });
  }

  return { samples, events, skipped };
}

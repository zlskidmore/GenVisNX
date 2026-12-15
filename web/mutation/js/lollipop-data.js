// ═════════════════════════════════════════════════════════════════
//  lollipop-data.js · One gene's variants → the sites to draw
// ═════════════════════════════════════════════════════════════════
//
//  A lollipop plot has one STICK per position in the gene where the
//  cohort has variants. The stick's height and the head's size both
//  say how many SAMPLES carry a variant there.
//
//               ●  R175H (6)
//          •    │      ●            ← protein-changing: ABOVE the gene
//          │    │   •  │
//      ────▮▮▮──▮▮▮▮──▮▮▮▮▮───▮▮───  the gene (exons, introns, flanks)
//            │           │    │
//            ∘           ∘    ∘     ← everything else: BELOW the gene
//                                     (intron, UTR, synonymous, promoter)
//
//  IN    variants  every passing call (vcf.js: parseVcf().variants)
//        model     the gene (gene-model.js: geneFromTable)
//        samples   the cohort's samples (only their variants count)
//  OUT   { sites, nSamples, nCarriers, nProtein, nOther, top }
//
//  WHICH VARIANTS: everything ON THE GENE'S CHROMOSOME, INSIDE THE
//  GENE ± FLANK, by position. Not by VEP's SYMBOL: a promoter variant
//  can be annotated to a neighbouring gene, and it still belongs here.
//
//  PURE: no page, no fetch. Tested by  node --test web/mutation/test/
// ═════════════════════════════════════════════════════════════════

import { CLASS_BY_ID, mostSevere, severityRank } from "./consequence.js";
import { FLANK, normalizeChrom, regionOf, variantStart } from "./gene-model.js";


// ─────────────────────────────────────────────────────────────────
//  1. A short protein label: "ENSP0001.1:p.Arg175His" → "R175H"
// ─────────────────────────────────────────────────────────────────
//
//  VEP writes HGVSp with three-letter amino acids (and the protein
//  ID in front). Lollipop labels are tight, so one letter each.
// ─────────────────────────────────────────────────────────────────
const AA3 = {
  Ala: "A", Arg: "R", Asn: "N", Asp: "D", Cys: "C", Gln: "Q", Glu: "E", Gly: "G",
  His: "H", Ile: "I", Leu: "L", Lys: "K", Met: "M", Phe: "F", Pro: "P", Ser: "S",
  Thr: "T", Trp: "W", Tyr: "Y", Val: "V", Ter: "*", Sec: "U",
};

// "ENSP0001.1:p.Arg175His" → "R175H" (one-letter amino acids)
export function shortProtein(hgvsp) {
  if (!hgvsp) return "";
  const change = decodeURIComponent(hgvsp).split(":").pop().replace(/^p\./, "");
  return change.replace(/[A-Z][a-z]{2}/g, (aa) => AA3[aa] ?? aa);
}


// ─────────────────────────────────────────────────────────────────
//  2. The variants in the gene's window
// ─────────────────────────────────────────────────────────────────
export function variantsInRegion(variants, model, flank = FLANK) {
  const lo = model.start - flank;
  const hi = model.end + flank;
  return variants.filter((v) => {
    if (normalizeChrom(v.chrom) !== model.chrom) return false;
    const pos0 = variantStart(v.pos, v.ref, v.alt);
    return pos0 >= lo && pos0 < hi;
  });
}


// ─────────────────────────────────────────────────────────────────
//  3. Group by position → one site per position and side
// ─────────────────────────────────────────────────────────────────
//
//  A SITE is one position, on one side of the gene:
//    side "up"    protein-changing (classId is a class)
//    side "down"  everything else (classId null; `group` says what)
//
//  Its ALLELES are the different changes seen there (KRAS codon 12:
//  G12D and G12V), each with its CARRIERS (sample + VAF). A sample
//  with two alleles at one site counts once in nSamples.
//
//  The site's colour is its most severe class (as in the oncoprint).
// ─────────────────────────────────────────────────────────────────
export function buildLollipop(variants, model, samples, { flank = FLANK } = {}) {
  const inCohort = new Set(samples);
  const sites = new Map();                           // key → site

  for (const v of variantsInRegion(variants, model, flank)) {
    if (!inCohort.has(v.sample)) continue;
    const pos0 = variantStart(v.pos, v.ref, v.alt);
    const side = v.classId ? "up" : "down";
    const key = `${model.name}:${pos0}:${side}`;    // the gene in the key: a new gene never "moves" from an old one

    // ── a. the site ────────────────────────────────────────────
    if (!sites.has(key)) {
      sites.set(key, {
        key, side, pos0, pos: v.pos, chrom: v.chrom,
        region: regionOf(model, pos0),
        alleles: new Map(), samples: new Set(),
      });
    }
    const site = sites.get(key);
    site.samples.add(v.sample);

    // ── b. the allele within it ────────────────────────────────
    const alleleKey = `${v.ref}>${v.alt}`;
    if (!site.alleles.has(alleleKey)) {
      site.alleles.set(alleleKey, {
        ref: v.ref, alt: v.alt, pos: v.pos,
        classId: v.classId, group: v.group,
        consequence: v.consequence, hgvsp: v.hgvsp,
        protein: shortProtein(v.hgvsp), proteinPosition: v.proteinPosition,
        gene: v.gene, csq: v.csq, carriers: [],
      });
    }
    site.alleles.get(alleleKey).carriers.push({ sample: v.sample, vaf: v.vaf });
  }

  // ── c. finish each site: counts, colour, label ───────────────
  const list = [...sites.values()].map((site) => {
    const alleles = [...site.alleles.values()]
      .sort((a, b) => b.carriers.length - a.carriers.length || a.alt.localeCompare(b.alt));
    const classId = mostSevere(alleles.map((a) => a.classId));
    return {
      key: site.key, side: site.side, chrom: site.chrom, pos: site.pos, pos0: site.pos0,
      region: site.region,
      classId,                                       // null on the "down" side
      group: classId ? null : alleles[0].group,      // the commonest allele's group
      nSamples: site.samples.size,
      alleles,
      label: [...new Set(alleles.map((a) => a.protein).filter(Boolean))].slice(0, 2).join(" / "),
    };
  });
  list.sort((a, b) => a.pos0 - b.pos0 || a.side.localeCompare(b.side));

  // ── d. the totals the headline uses ──────────────────────────
  //    "up" sites change the protein; "down" sites are the rest
  const up = list.filter((s) => s.side === "up");
  const down = list.filter((s) => s.side === "down");

  //  samples with at least one protein-changing variant
  const carriers = new Set(up.flatMap((s) => s.alleles.flatMap((a) => a.carriers.map((c) => c.sample))));

  //  variants, counted as sample × allele   (R: sum(lengths(carriers)))
  const countVariants = (someSites) =>
    someSites.reduce((n, s) => n + s.alleles.reduce((m, a) => m + a.carriers.length, 0), 0);

  //  the most recurrent site: the most samples; on a tie, the more
  //  severe class, then the leftmost. Below the gene, class doesn't apply.
  const top = [...up].sort((a, b) =>
    b.nSamples - a.nSamples || severityRank(a.classId) - severityRank(b.classId) || a.pos0 - b.pos0)[0] ?? null;
  const topOther = [...down].sort((a, b) => b.nSamples - a.nSamples || a.pos0 - b.pos0)[0] ?? null;

  return {
    sites: list,
    nSamples: samples.length,                      // the denominator
    nCarriers: carriers.size,                      // samples with a protein-changing variant
    nProtein: countVariants(up),                   // protein-changing variants (sample × allele)
    nOther: countVariants(down),
    top,                                           // the most recurrent protein-changing site
    topOther,                                      // …and below the gene
  };
}

// A site's colour class name, for CSS: "mut-missense", or "nc" below the gene
export function siteClass(site) {
  return site.classId ? `mut-${site.classId}` : "nc";
}

// "Missense" / "Intron": the site's kind in words
export function siteKind(site, otherById) {
  return site.classId ? CLASS_BY_ID[site.classId].label : otherById[site.group]?.label ?? "Non-coding";
}

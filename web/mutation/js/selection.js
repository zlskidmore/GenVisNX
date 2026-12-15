// ═════════════════════════════════════════════════════════════════
//  selection.js · The mutation module's cohort rules
// ═════════════════════════════════════════════════════════════════
//
//  "Use these samples" on a mutation page adds a RULE to the cohort
//  (shared/cohort.js §13), which every page then follows:
//
//      @mut:gene,TP53,with              a protein-changing mutation in TP53
//      @mut:gene,TP53,without           …or none
//      @mut:gene,TET2+DNMT3A,with       in TET2 OR DNMT3A (either will do)
//      @mut:gene,TET2+DNMT3A,with-all   in TET2 AND DNMT3A (both)
//      @mut:gene,TET2+DNMT3A,without    in NEITHER
//      @mut:gene,TP53,with,missense+nonsense
//                                       …counting only these classes
//                                       (consequence.js); left out = all
//                                       the protein-changing ones
//      @mut:site,TP53,chr17,7675088,up  one lollipop: the first changed base
//                                       (counting from 1), and its side of the
//                                       gene: up = protein-changing, down = not
//      @mut:region,chr17,7660001,7690000,coding
//                                       a mutation in that region (first and last
//                                       base), of those types: coding, noncoding,
//                                       missense+nonsense…; left out = any type
//
//  Any page can work out who that is, through shared/selections.js, which
//  loads this file only when an address holds a mutation rule. (The Copy
//  number page has a file like this one: cn-portal/js/selection.js.)
//
//  "WITHOUT" MEANS SEQUENCED, AND NOT MUTATED. A sample with no mutation
//  data is in neither group: we don't know.
//
//  ALWAYS THE STUDY'S OWN DATA, even on a page showing a VCF you opened:
//  the other pages can't see that file.
// ═════════════════════════════════════════════════════════════════

import { CLASSES, CLASS_BY_ID } from "./consequence.js";
import { normalizeChrom, variantStart } from "./gene-model.js";
import { shortProtein } from "./lollipop-data.js";
import { studyMutations } from "./mutation-source.js";
import {
  ALL_TYPES, CODING_TYPES, NONCODING_TYPES, TYPES, chooseMutations,
} from "../../mutation-landscape/js/landscape-data.js";
import { formatCount } from "../../shared/dom.js";


// ─────────────────────────────────────────────────────────────────
//  1. Rule ⇄ args   (pure; tested)
// ─────────────────────────────────────────────────────────────────

//  A GENE RULE, as the code sees it:
//
//      { genes: ["TET2", "DNMT3A"],
//        which: "any" | "all" | "none",       (R: any(), all(), !any())
//        classes: ["missense", "nonsense"] }   the classes that count
//
//  In the address, "+" joins the genes and the classes (gene symbols
//  never hold a "+"), and `which` keeps its older words:
const WHICH_TO_TEXT = { any: "with", all: "with-all", none: "without" };
const TEXT_TO_WHICH = { with: "any", "with-all": "all", without: "none" };
export const ALL_CLASSES = CLASSES.map((c) => c.id);

// The args for makeRuleText("mut", …)
export function geneSetArgs({ genes, which, classes = ALL_CLASSES }) {
  // one gene: "all of" and "any of" are the same thing; say "with"
  const word = genes.length === 1 && which === "all" ? "with" : WHICH_TO_TEXT[which];
  const args = ["gene", genes.join("+"), word];
  return sameTypes(classes, ALL_CLASSES) ? args : [...args, classesInOrder(classes).join("+")];
}

// The short form, for one gene: with (has = true) or without a mutation
export const geneArgs = (gene, has, classes) =>
  geneSetArgs({ genes: [gene], which: has ? "any" : "none", classes });

// The classes that cut the protein short: a named shortcut on the Cohort
// page's "Mutated genes" card (home/gene-card.js)
export const TRUNCATING = ["frameshift", "nonsense", "splice", "startstop"];

// The classes in legend order, so the same choice is always the same text
const classesInOrder = (classes) => ALL_CLASSES.filter((id) => classes.includes(id));
export const siteArgs = (gene, site) =>
  ["site", gene, normalizeChrom(site.chrom), String(site.pos0 + 1), site.side];

//   start, end: zero-based, end excluded; rounded outward, to whole bases
export function regionArgs({ chrom, start, end, types }) {
  const args = ["region", chrom, String(Math.floor(start) + 1), String(Math.ceil(end))];
  const text = typesToText(types);
  return text === "" ? args : [...args, text];
}

// The types, as short as we can: [all of them] → ""   [the coding ones] → "coding"
const TYPE_SETS = { "": ALL_TYPES, coding: CODING_TYPES, noncoding: NONCODING_TYPES };
const sameTypes = (a, b) => [...a].sort().join() === [...b].sort().join();

function typesToText(types) {
  const named = Object.keys(TYPE_SETS).find((name) => sameTypes(TYPE_SETS[name], types));
  return named ?? types.join("+");
}

// …and back; a type we don't know → null
function typesFromText(text) {
  if (Object.hasOwn(TYPE_SETS, text)) return TYPE_SETS[text];
  const types = text.split("+");
  return types.every((t) => ALL_TYPES.includes(t)) ? types : null;
}

// …and back. Anything that isn't a rule we know → null
export function parseMutRule([kind, ...rest]) {
  if (kind === "gene" && (rest.length === 2 || rest.length === 3)) {
    const [geneText, whichText, classText] = rest;
    const genes = geneText.split("+");
    const which = TEXT_TO_WHICH[whichText];
    const classes = classText === undefined ? ALL_CLASSES : classText.split("+");
    const known = classes.every((id) => Object.hasOwn(CLASS_BY_ID, id));
    if (!which || genes.some((g) => g === "") || !classes.length || !known) return null;
    return { kind, genes, which, classes };
  }
  if (kind === "site" && rest.length === 4) {
    const [gene, chrom, pos, side] = rest;
    if (!/^[1-9]\d*$/.test(pos) || !["up", "down"].includes(side)) return null;
    return { kind, gene, chrom, pos0: Number(pos) - 1, side };
  }
  if (kind === "region" && (rest.length === 3 || rest.length === 4)) {
    const [chrom, first, last, typeText = ""] = rest;
    const types = typesFromText(typeText);
    if (![first, last].every((n) => /^[1-9]\d*$/.test(n)) || Number(last) < Number(first) || !types) return null;
    return { kind, chrom, start: Number(first) - 1, end: Number(last), types };
  }
  return null;
}


// ─────────────────────────────────────────────────────────────────
//  2. Who does a rule pick?   (pure; tested)
// ─────────────────────────────────────────────────────────────────

// vcf: { samples, mutations } (mutation-source.js) → a Set of sample IDs
//
//   Like R:   hits <- table(sample, gene) > 0   for the chosen classes, then
//             any: rowSums(hits) > 0   all: rowSums(hits) == n   none: == 0
//
//   "none" is out of the SEQUENCED samples (vcf.samples): a sample with
//   no mutation data isn't known to be unmutated.
export function samplesForGenes(vcf, { genes, which, classes = ALL_CLASSES }) {
  const wanted = new Set(genes);
  const counted = new Set(classes);

  // ── sample → the wanted genes it has a mutation in ──────────────
  const hit = new Map();
  for (const m of vcf.mutations) {
    if (!wanted.has(m.gene) || !counted.has(m.classId)) continue;
    if (!hit.has(m.sample)) hit.set(m.sample, new Set());
    hit.get(m.sample).add(m.gene);
  }

  // ── keep the samples that pass ───────────────────────────────────
  const nHit = (sample) => hit.get(sample)?.size ?? 0;
  const passes = {
    any: (sample) => nHit(sample) > 0,
    all: (sample) => nHit(sample) === wanted.size,
    none: (sample) => nHit(sample) === 0,
  }[which];
  return new Set(vcf.samples.filter(passes));
}

// One gene, with (has = true) or without a mutation
export const samplesForGene = (vcf, gene, has, classes) =>
  samplesForGenes(vcf, { genes: [gene], which: has ? "any" : "none", classes });

// "TP53 mutated", "TET2 or DNMT3A mutated", "Neither TET2 nor DNMT3A
// mutated", "TP53 mutated (missense or nonsense)"
export function geneSetLabel({ genes, which, classes = ALL_CLASSES }) {
  const list = (word) => (genes.length === 1 ? genes[0]
    : `${genes.slice(0, -1).join(", ")} ${word} ${genes.at(-1)}`);
  const text = {
    any: `${list("or")} mutated`,
    all: genes.length === 1 ? `${genes[0]} mutated`
      : genes.length === 2 ? `${genes[0]} and ${genes[1]} both mutated`
        : `${list("and")} all mutated`,
    none: genes.length === 1 ? `${genes[0]} not mutated`
      : genes.length === 2 ? `Neither ${genes[0]} nor ${genes[1]} mutated`
        : `None of ${genes.join(", ")} mutated`,
  }[which];

  //  the classes: name the shorter side, the ones counted or the ones left out
  //  "(missense or nonsense)"   "(not missense)"
  if (sameTypes(classes, ALL_CLASSES)) return text;
  if (sameTypes(classes, TRUNCATING)) return `${text} (truncating)`;
  const name = (ids) => ids.map((id) => CLASS_BY_ID[id].label.toLowerCase());
  const or = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);
  const counted = classesInOrder(classes);
  const left = ALL_CLASSES.filter((id) => !classes.includes(id));
  return counted.length <= left.length ? `${text} (${or(name(counted))})` : `${text} (not ${or(name(left))})`;
}

// The genes with at least one protein-changing mutation, most often
// mutated first:  [{ gene: "TP53", nSamples: 63 }, …]
//   Not vcf.geneNames: that's every gene VEP named on ANY variant (an
//   intron, 5 kb upstream…), tens of thousands on a whole genome, and
//   most have nothing a gene rule would count.
export function mutatedGenes(vcf) {
  const samples = new Map();                          // gene → Set of samples
  for (const m of vcf.mutations) {
    if (!samples.has(m.gene)) samples.set(m.gene, new Set());
    samples.get(m.gene).add(m.sample);
  }
  return [...samples].map(([gene, who]) => ({ gene, nSamples: who.size }))
    .sort((a, b) => b.nSamples - a.nSamples || a.gene.localeCompare(b.gene));
}

// "TET2, dnmt3a  asxl1" → ["TET2", "DNMT3A", "ASXL1"] as the data spells
// them; a name not in the data goes into `unknown`
export function readGeneList(text, geneNames) {
  const bySpelling = new Map(geneNames.map((g) => [g.toUpperCase(), g]));
  const genes = [];
  const unknown = [];
  for (const word of text.split(/[\s,;+]+/).filter(Boolean)) {
    const gene = bySpelling.get(word.toUpperCase());
    if (!gene) unknown.push(word);
    else if (!genes.includes(gene)) genes.push(gene);
  }
  return { genes, unknown };
}

// The variants in one lollipop: the same ones lollipop-data.js puts there
export function variantsAtSite(variants, { chrom, pos0, side }) {
  return variants.filter((v) => normalizeChrom(v.chrom) === chrom
    && variantStart(v.pos, v.ref, v.alt) === pos0
    && (v.classId ? "up" : "down") === side);
}

// "TP53 R175H", or "TP53 at chr17:7,675,088" where no protein changes
export function siteLabel({ gene, chrom, pos0 }, variants) {
  const changes = [...new Set(variants.map((v) => shortProtein(v.hgvsp)).filter(Boolean))].sort();
  return changes.length ? `${gene} ${changes.join(" / ")}` : `${gene} at ${chrom}:${formatCount(pos0 + 1)}`;
}

// landscape: every mutation in the study (mutation-source.js)
export function samplesInRegion(landscape, { chrom, start, end, types }) {
  const found = new Set();
  const c = landscape.chromosomes.find((x) => x.chrom === chrom);
  if (!c) return found;
  const { kinds } = chooseMutations(landscape, landscape.samples, types);
  for (let i = c.start; i < c.start + c.count; i++) {
    const here = landscape.pos[i] >= start && landscape.pos[i] < end;
    if (here && kinds[landscape.kind[i]]) found.add(landscape.samples[landscape.who[i]]);
  }
  return found;
}

// "Mutation in chr17:7,660,001–7,690,000 (protein-changing)"
export function regionLabel({ chrom, start, end, types }) {
  const names = {
    "": "", coding: " (protein-changing)", noncoding: " (not protein-changing)",
  }[typesToText(types)] ?? (types.length <= 2
    ? ` (${types.map((id) => TYPES.find((t) => t.id === id).label.toLowerCase()).join(", ")})`
    : ` (${types.length} types)`);
  return `Mutation in ${chrom}:${formatCount(start + 1)}–${formatCount(end)}${names}`;
}


// ─────────────────────────────────────────────────────────────────
//  3. The evaluator (what shared/selections.js calls)
// ─────────────────────────────────────────────────────────────────
//
//  args  the rule's parts after "@mut:"
//  →     { label, samples: Set of sample IDs }, or null for a rule
//        that doesn't fit this study (an unknown gene, say)
// ─────────────────────────────────────────────────────────────────
export async function evaluateRule(args) {
  const rule = parseMutRule(args);
  if (!rule) return null;
  const data = await studyMutations();

  //  every gene must be in the data: "TET2 or TYPO" would quietly
  //  become "TET2", which isn't what the address says
  if (rule.kind === "gene") {
    if (!rule.genes.every((g) => data.chromOf(g))) return null;
    return { label: geneSetLabel(rule), samples: samplesForGenes(data.vcf, rule) };
  }

  if (rule.kind === "region") {
    const landscape = await data.landscape();
    if (!landscape.chromosomes.some((c) => c.chrom === rule.chrom)) return null;
    return { label: regionLabel(rule), samples: samplesInRegion(landscape, rule) };
  }

  const nearby = await data.variantsIn(rule.chrom, rule.pos0, rule.pos0 + 1);
  const variants = variantsAtSite(nearby, rule);
  if (!variants.length) return null;
  return { label: siteLabel(rule, variants), samples: new Set(variants.map((v) => v.sample)) };
}

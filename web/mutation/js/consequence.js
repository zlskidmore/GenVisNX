// ═════════════════════════════════════════════════════════════════
//  consequence.js · VEP consequence terms → the classes the plot shows
// ═════════════════════════════════════════════════════════════════
//
//  VEP describes each variant with Sequence Ontology (SO) terms:
//  "missense_variant", "stop_gained", "splice_region_variant&intron_variant"…
//  There are ~40 of them. An oncoprint shows a handful of CLASSES:
//
//      SO term(s)                                   class
//      ─────────────────────────────────────────    ─────────────────
//      missense_variant, protein_altering_variant   Missense
//      frameshift_variant                           Frameshift
//      stop_gained                                  Nonsense
//      splice_acceptor_variant, splice_donor_…      Splice site
//      inframe_insertion, inframe_deletion          In-frame indel
//      start_lost, stop_lost                        Start/stop lost
//      anything else (synonymous, intron, UTR…)     null → not plotted
//
//  ONE ENTRY CAN HAVE SEVERAL TERMS joined by "&". We keep the most
//  severe one (SEVERITY below), like VEP's own "most severe consequence".
//
//  NOT PROTEIN-CHANGING (§5): the oncoprint leaves these out, but the
//  lollipop plot draws them BELOW its gene (intron, UTR, promoter…),
//  so they get their own, coarser groups.
//
//  Everything here is PURE (no page, no fetch): node --test web/mutation/test/
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. The classes, in LEGEND order
// ─────────────────────────────────────────────────────────────────
//
//  `slot` is the colour: --mut-1 … --mut-6 in index.html. The slots
//  follow the app's validated categorical order (blue, orange, aqua,
//  yellow, magenta, green), checked for colour-blind separation.
//  Colour follows the CLASS, never its rank, so a class keeps its
//  colour whatever else is on screen.
// ─────────────────────────────────────────────────────────────────
export const CLASSES = [
  { id: "missense",   label: "Missense",        slot: 1 },
  { id: "frameshift", label: "Frameshift",      slot: 2 },
  { id: "nonsense",   label: "Nonsense",        slot: 3 },
  { id: "splice",     label: "Splice site",     slot: 4 },
  { id: "inframe",    label: "In-frame indel",  slot: 5 },
  { id: "startstop",  label: "Start/stop lost", slot: 6 },
];

// id → the class object, for quick look-up
export const CLASS_BY_ID = Object.fromEntries(CLASSES.map((c) => [c.id, c]));


// ─────────────────────────────────────────────────────────────────
//  2. SO term → class id
// ─────────────────────────────────────────────────────────────────
const TERM_TO_CLASS = {
  missense_variant:         "missense",
  protein_altering_variant: "missense",
  frameshift_variant:       "frameshift",
  stop_gained:              "nonsense",
  splice_acceptor_variant:  "splice",
  splice_donor_variant:     "splice",
  inframe_insertion:        "inframe",
  inframe_deletion:         "inframe",
  start_lost:               "startstop",
  stop_lost:                "startstop",
};


// ─────────────────────────────────────────────────────────────────
//  3. Severity: which class wins when there's more than one
// ─────────────────────────────────────────────────────────────────
//
//  Used twice:
//    • one CSQ entry with several terms ("stop_gained&splice_region_variant")
//    • one sample with several mutations in one gene (the cell shows the
//      most severe; the tooltip lists them all)
//
//  Truncating first (they usually destroy the protein), then the rest.
//  Lower number = more severe.
// ─────────────────────────────────────────────────────────────────
export const SEVERITY = ["nonsense", "frameshift", "splice", "startstop", "inframe", "missense"];

// 0 for the most severe class; unknown classes sort last
export function severityRank(classId) {
  const rank = SEVERITY.indexOf(classId);
  return rank === -1 ? Infinity : rank;
}

// The most severe of several class ids (null if none of them count)
export function mostSevere(classIds) {
  let best = null;
  for (const id of classIds) {
    if (id && (best === null || severityRank(id) < severityRank(best))) best = id;
  }
  return best;
}


// ─────────────────────────────────────────────────────────────────
//  4. The one function the parser calls
// ─────────────────────────────────────────────────────────────────
//
//  "stop_gained&splice_region_variant"  →  "nonsense"
//  "synonymous_variant"                 →  null   (read, but not plotted)
// ─────────────────────────────────────────────────────────────────
export function classify(consequence) {
  if (!consequence) return null;
  const classes = consequence.split("&").map((term) => TERM_TO_CLASS[term] ?? null);
  return mostSevere(classes);
}



// ─────────────────────────────────────────────────────────────────
//  5. The variants classify() says null to: "other" groups
// ─────────────────────────────────────────────────────────────────
//
//  The lollipop plot shows every variant in a gene's region. Those
//  that don't change the protein hang BELOW the gene, in one neutral
//  colour: WHERE they sit (intron line, UTR block, promoter) already
//  says most of what kind they are. The group names the rest, in the
//  tooltip and the side panel.
//
//      SO term(s)                                     group
//      ───────────────────────────────────────────    ─────────────────
//      synonymous_variant, stop_retained_variant…     Synonymous
//      splice_region_variant, splice_donor_5th_base…  Splice region
//      5_prime_UTR_variant, 3_prime_UTR_variant       UTR
//      intron_variant                                 Intron
//      upstream_gene_variant, downstream_gene_variant Up/downstream
//      intergenic_variant                             Between genes
//      anything else                                  Other non-coding
//
//  Order = precedence: "splice_region_variant&intron_variant" is a
//  splice-region variant (closer to the exon is the more telling term).
// ─────────────────────────────────────────────────────────────────
export const OTHER_GROUPS = [
  { id: "synonymous", label: "Synonymous",
    terms: ["synonymous_variant", "stop_retained_variant", "start_retained_variant"] },
  { id: "splice_region", label: "Splice region",
    terms: ["splice_region_variant", "splice_donor_5th_base_variant", "splice_donor_region_variant",
            "splice_polypyrimidine_tract_variant"] },
  { id: "utr", label: "UTR",
    terms: ["5_prime_UTR_variant", "3_prime_UTR_variant"] },
  { id: "intron", label: "Intron",
    terms: ["intron_variant"] },
  { id: "flank", label: "Up/downstream",
    terms: ["upstream_gene_variant", "downstream_gene_variant"] },
  { id: "intergenic", label: "Between genes",
    terms: ["intergenic_variant"] },
  { id: "other", label: "Other non-coding", terms: [] },
];

export const OTHER_BY_ID = Object.fromEntries(OTHER_GROUPS.map((g) => [g.id, g]));

//  "splice_region_variant&intron_variant"  →  "splice_region"
//  "missense_variant"                      →  null  (classify() handles it)
export function otherGroup(consequence) {
  if (classify(consequence) !== null) return null;
  const terms = (consequence ?? "").split("&");
  const group = OTHER_GROUPS.find((g) => g.terms.some((t) => terms.includes(t)));
  return (group ?? OTHER_BY_ID.other).id;
}

//  A readable consequence: "splice_region_variant&intron_variant"
//  → "splice region variant, intron variant"
export function prettyConsequence(consequence) {
  return (consequence ?? "").split("&").map((t) => t.replaceAll("_", " ")).join(", ");
}

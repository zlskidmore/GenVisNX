// ═════════════════════════════════════════════════════════════════
//  site-panel.js · The side panel: everything about one clicked site
// ═════════════════════════════════════════════════════════════════
//
//    ┌──────────────────────────────┐
//    │ R175H                     ×  │   the protein change (or the kind)
//    │ TP53 · Missense              │
//    │ chr17:7,675,088              │
//    │ 6 of 61 samples (10%)        │
//    │                              │
//    │ C > T  missense variant      │   one block per allele seen here
//    │   Impact       MODERATE      │   …with every field VEP wrote
//    │   Transcript   ENST…         │
//    │                              │
//    │ Samples                      │
//    │   S012  ▮▮▮▯▯ 0.32  Subtype A│   carriers, with their VAF and
//    │   …                          │   your PINNED cohort fields
//    └──────────────────────────────┘
//
//  Plain DOM, no D3: it's a list, not a chart. Text uses the text inks;
//  only the swatch carries the class colour.
//
//  USE IT
//      renderSitePanel(container, site, { nSamples, gene, describe, onClose, useButton })
//      renderSitePanel(container, null)          the empty hint
//
//  describe(sampleId) → ["Subtype A", "primary"]: extra words per sample
//  useButton            "Use these samples" (use-samples.js), or null
// ═════════════════════════════════════════════════════════════════

import { CLASS_BY_ID, OTHER_BY_ID, prettyConsequence } from "./consequence.js";
import { siteClass } from "./lollipop-data.js";
import { make, formatCount } from "../../shared/dom.js";



//  VEP fields shown first, in this order; anything else VEP wrote
//  follows. Allele and SYMBOL are already said elsewhere.
const FIRST_FIELDS = ["Consequence", "IMPACT", "HGVSp", "HGVSc", "Protein_position",
                      "Feature", "BIOTYPE", "CANONICAL", "Existing_variation"];
const HIDDEN_FIELDS = new Set(["Allele", "SYMBOL", "ALLELE_NUM"]);

// One transcript's VEP annotation → [label, value] rows for the panel's
// table: FIRST_FIELDS first (in that order), then every other field VEP
// wrote, minus the hidden ones and any left empty. "Protein_position"
// is shown as "Protein position"; the consequence in plain words.
function vepRows(csq) {
  const keys = [...FIRST_FIELDS.filter((k) => k in csq),
                ...Object.keys(csq).filter((k) => !FIRST_FIELDS.includes(k))];
  return keys
    .filter((k) => !HIDDEN_FIELDS.has(k) && csq[k] !== "" && csq[k] !== undefined)
    .map((k) => [k.replaceAll("_", " "), k === "Consequence" ? prettyConsequence(csq[k]) : csq[k]]);
}


// ─────────────────────────────────────────────────────────────────
//  1. The panel
// ─────────────────────────────────────────────────────────────────
export function renderSitePanel(container, site, { nSamples = 0, gene = "", describe = () => [], onClose, useButton = null } = {}) {
  // ── a. nothing chosen: say what to do ────────────────────────
  if (!site) {
    container.replaceChildren(make("p", "panel-hint",
      "Click a lollipop for the details of that position: its alleles, VEP's annotation, and which samples carry it."));
    return;
  }

  // ── b. the head: what, where, how many ───────────────────────
  const kind = site.classId ? CLASS_BY_ID[site.classId].label : OTHER_BY_ID[site.group]?.label ?? "Non-coding";
  const head = make("div", "panel-head");
  const title = make("h3", null, site.label || kind);
  const close = make("button", "panel-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close the details");
  close.addEventListener("click", () => onClose?.());
  head.append(title, close);

  const sub = make("p", "panel-sub");
  sub.append(make("span", `swatch ${siteClass(site)}`), make("em", null, gene), ` · ${kind}`);
  const where = make("p", "panel-sub muted", `${site.chrom}:${formatCount(site.pos)} · ${regionWords[site.region] ?? site.region}`);
  const pct = nSamples ? Math.round((100 * site.nSamples) / nSamples) : 0;
  const count = make("p", "panel-count");
  count.append(make("strong", null, `${site.nSamples} of ${nSamples}`), ` samples (${pct}%)`);

  // ── c. one block per allele ──────────────────────────────────
  const alleles = site.alleles.map((a) => {
    const block = make("section", "panel-allele");
    const name = make("h4");
    name.append(make("span", "allele", `${a.ref} > ${a.alt}`),
      ` ${a.protein ? a.protein + " · " : ""}${a.carriers.length} sample${a.carriers.length === 1 ? "" : "s"}`);
    const table = make("dl", "panel-fields");
    for (const [key, value] of vepRows(a.csq ?? {})) {
      table.append(make("dt", null, key), make("dd", null, value));
    }
    block.append(name, table);
    return block;
  });

  // ── d. the carriers: VAF bar + your pinned fields ────────────
  const carriers = site.alleles
    .flatMap((a) => a.carriers.map((c) => ({ ...c, allele: `${a.ref}>${a.alt}` })))
    .sort((a, b) => (b.vaf ?? -1) - (a.vaf ?? -1) || a.sample.localeCompare(b.sample));
  const list = make("ul", "panel-samples");
  for (const c of carriers) {
    const item = make("li");
    const bar = make("span", "vaf-bar");
    bar.title = "Variant allele fraction (from FORMAT/AD)";
    const fill = make("span");
    fill.style.width = `${Math.round(100 * (c.vaf ?? 0))}%`;
    bar.append(fill);
    item.append(
      make("span", "sample-id", c.sample),
      bar,
      make("span", "vaf", c.vaf === null ? "–" : c.vaf.toFixed(2)),
      make("span", "sample-notes muted", [...describe(c.sample), site.alleles.length > 1 ? c.allele : ""]
        .filter(Boolean).join(" · ")),
    );
    list.append(item);
  }
  const samplesHead = make("h4", "panel-samples-head", "Samples");
  samplesHead.append(make("span", "muted", "VAF · your pinned filters"));

  container.replaceChildren(head, sub, where, count, ...(useButton ? [useButton] : []), ...alleles, samplesHead, list);
}

const regionWords = {
  cds: "coding exon", utr: "UTR", intron: "intron",
  gene: "in the gene, outside the drawn transcript", flank: "outside the gene (flank)",
};

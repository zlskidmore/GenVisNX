// ═════════════════════════════════════════════════════════════════
//  mutation-source.js · Where the mutation pages' data comes from
// ═════════════════════════════════════════════════════════════════
//
//  TWO KINDS OF DATA, one shape, so the pages don't care which:
//
//    • a VCF           read whole, in the browser. Fine for a gene panel
//                      or a small exome cohort.
//    • a PREPARED      data/<study>/mut/, made by  uv run genvisnx-mut.
//      folder          Whole genomes: each page fetches only what it draws.
//
//  THE SHAPE
//    {
//      name        what to call it on the page
//      isStudy     true for the study's own data; left out for a VCF you opened
//      vcf         { samples, mutations, skipped }    (as vcf.js makes it;
//                  `mutations` = the protein-changing ones)
//      geneNames   ["A1BG", …]                        for the Gene box
//      chromOf(gene)                   "chr17", or null if it has no variants
//      variantsIn(chrom, start, end)   → Promise of every variant there,
//                                        coding or not (the lollipop plot)
//      landscape()                     → Promise of EVERY mutation, as bare
//                                        numbers (the Mutation landscape page):
//          { samples, consequences, chromosomes: [{ chrom, length, offset, start, count }],
//            pos, kind, who }    three lists, sorted by chromosome then position:
//                                where; consequences[kind]; samples[who]
//    }
// ═════════════════════════════════════════════════════════════════

import { FLANK, normalizeChrom } from "./gene-model.js";
import { makeVariant, parseVcf } from "./vcf.js";
import { GRCH38, normalizeChrom as mainChrom } from "../../sv/js/genome.js";
import { readText } from "../../shared/files.js";
import { APP_ROOT, noDataText, studyFile, studyPath } from "../../shared/study.js";

const FORMAT_VERSION = 1;              // of the prepared folder (engine: mut_bundle.py)


// ─────────────────────────────────────────────────────────────────
//  1. Reading files
// ─────────────────────────────────────────────────────────────────
//
//  readText (gzipped or not) is shared: shared/files.js.
//  fetchOk fails with the file's name, not just "Failed to fetch".
// ─────────────────────────────────────────────────────────────────

async function fetchOk(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't load ${url} (${response.status})`);
  return response;
}


// ─────────────────────────────────────────────────────────────────
//  2. A VCF: everything is already in memory
// ─────────────────────────────────────────────────────────────────
function fromVcf(name, vcf) {
  const chroms = new Map();                           // gene → chromosome
  for (const v of vcf.variants) {
    if (!chroms.has(v.gene)) chroms.set(v.gene, normalizeChrom(v.chrom));
  }
  return {
    name,
    vcf,
    geneNames: [...chroms.keys()].sort(),
    chromOf: (gene) => chroms.get(gene) ?? null,
    variantsIn: async () => vcf.variants,             // the lollipop picks out its own
    landscape: async () => landscapeFromVariants(vcf.samples, vcf.variants),
  };
}

// ── A VCF's variants → the landscape's lists ───────  (pure; tested) ─
export function landscapeFromVariants(samples, variants) {
  const sampleNumber = new Map(samples.map((s, i) => [s, i]));
  const kinds = new Map();                            // consequence → its number
  const byChrom = new Map(GRCH38.map((c) => [c.name, []]));
  for (const v of variants) {
    const rows = byChrom.get(mainChrom(v.chrom));
    if (!rows) continue;                              // chrM, unplaced pieces…
    if (!kinds.has(v.consequence)) kinds.set(v.consequence, kinds.size);
    rows.push([v.pos - 1, kinds.get(v.consequence), sampleNumber.get(v.sample)]);
  }

  // lay the chromosomes end to end
  let offset = 0;
  let start = 0;
  const all = [];
  const chromosomes = GRCH38.map(({ name, length }) => {
    const rows = byChrom.get(name).sort((a, b) => a[0] - b[0]);
    const info = { chrom: name, length, offset, start, count: rows.length };
    for (const row of rows) all.push(row);
    offset += length;
    start += rows.length;
    return info;
  });
  return {
    samples, chromosomes, consequences: [...kinds.keys()],
    pos: Uint32Array.from(all, (r) => r[0]),
    kind: Uint16Array.from(all, (r) => r[1]),
    who: Uint16Array.from(all, (r) => r[2]),
  };
}

// A VCF on the server, at a path under web/
export async function loadVcfFromServer(path) {
  const response = await fetch(new URL(path, APP_ROOT));
  // the study's own file isn't there: it hasn't been made yet
  if (response.status === 404 && path === studyPath("mut")) throw new Error(noDataText("mutations", "genvisnx-mut"));
  if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
  return fromVcf(path.split("/").pop(), parseVcf(await readText(response, path)));
}

// A VCF you picked with "Open a VCF…": read in the browser, never uploaded
export async function loadVcfFromFile(file) {
  return fromVcf(file.name, parseVcf(await readText(file, file.name)));
}


// ─────────────────────────────────────────────────────────────────
//  3. A prepared folder
// ─────────────────────────────────────────────────────────────────

// This study's prepared manifest, or null if it has none
export async function loadMutManifest() {
  const url = studyFile("mutPrepared");
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Couldn't load ${url} (${response.status})`);
  const manifest = await response.json();
  if (manifest.version !== FORMAT_VERSION) {
    throw new Error("The mutation files were made by another version of GenVisNX. Run genvisnx-mut again.");
  }
  return { ...manifest, url };
}

// ── One of its tables → variants, as vcf.js would have made them ──
//    columns: chrom  pos  ref  alt  sample (a number)  vaf  csq     (pure; tested)
export function parseTable(text, manifest) {
  return text.split("\n").slice(1).filter(Boolean).map((line) => {
    const [chrom, pos, ref, alt, sample, vaf, csq] = line.split("\t");
    const values = csq.split("|");
    const entry = Object.fromEntries(manifest.csqFields.map((field, i) => [field, values[i] ?? ""]));
    return makeVariant(entry, {
      chrom, pos: Number(pos), ref, alt,
      sample: manifest.samples[Number(sample)],
      vaf: vaf === "" ? null : Number(vaf),
    });
  });
}

// ── Which 1 Mb pieces cover [start, end)? ─────────  (pure; tested) ─
//    Only those that exist: a piece with no variants has no file.
export function tilesCovering(manifest, chrom, start, end) {
  const first = Math.floor(start / manifest.tileSize);
  const last = Math.floor(end / manifest.tileSize);
  return (manifest.tiles[chrom] ?? []).filter((t) => t >= first && t <= last);
}

async function loadPrepared(manifest) {
  const file = (path) => new URL(path, manifest.url);
  const table = async (path) => parseTable(await readText(await fetchOk(file(path)), path), manifest);

  const [mutations, chroms] = await Promise.all([
    table("coding.tsv.gz"),
    fetchOk(file("genes.json")).then((r) => r.json()),
  ]);

  const tiles = new Map();                            // path → Promise of its variants
  const tile = (path) => {
    if (!tiles.has(path)) tiles.set(path, table(path));
    return tiles.get(path);
  };

  // ── every mutation: landscape.bin is three lists, one after another ─
  let landscape = null;                               // fetched once, when first asked for
  const loadLandscape = async () => {
    const buffer = await (await fetchOk(file("landscape.bin"))).arrayBuffer();
    const n = manifest.nMutations;
    if (buffer.byteLength !== n * 8) throw new Error("landscape.bin is incomplete. Run genvisnx-mut again.");
    return {
      samples: manifest.samples, consequences: manifest.consequences, chromosomes: manifest.chromosomes,
      pos: new Uint32Array(buffer, 0, n),
      kind: new Uint16Array(buffer, n * 4, n),
      who: new Uint16Array(buffer, n * 6, n),
    };
  };

  return {
    name: "this study's VCFs",
    vcf: {
      samples: manifest.samples,
      // (parseTable agrees with Python about what's coding; filter in case)
      mutations: mutations.filter((m) => m.classId !== null),
      skipped: manifest.skipped,
    },
    geneNames: Object.keys(chroms),
    chromOf: (gene) => (Object.hasOwn(chroms, gene) ? chroms[gene] : null),
    async variantsIn(chrom, start, end) {
      const needed = tilesCovering(manifest, chrom, start - FLANK - 1, end + FLANK);
      const parts = await Promise.all(needed.map((t) => tile(`variants/${chrom}/${t}.tsv.gz`)));
      return parts.flat();
    },
    landscape: () => (landscape ??= loadLandscape()),
  };
}


// ─────────────────────────────────────────────────────────────────
//  4. What a mutation page opens with
// ─────────────────────────────────────────────────────────────────
//
//    ?vcf=…  in the address   that VCF
//    else  a prepared folder  if this study has one
//    else  the study's mutations.vep.vcf
// ─────────────────────────────────────────────────────────────────
export async function loadStudyMutations() {
  const asked = new URLSearchParams(location.search).get("vcf");
  return asked ? loadVcfFromServer(asked) : studyMutations();
}

// The study's own mutations, loaded once: the page and the cohort rules
// (selection.js) share them. A failed load can be tried again.
let study = null;

export function studyMutations() {
  study ??= loadStudy().catch((error) => {
    study = null;
    throw error;
  });
  return study;
}

async function loadStudy() {
  const manifest = await loadMutManifest();
  const data = await (manifest ? loadPrepared(manifest) : loadVcfFromServer(studyPath("mut")));
  return { ...data, isStudy: true };
}

// ═════════════════════════════════════════════════════════════════
//  study.js · Which study is the app showing: yours, or the demo?
// ═════════════════════════════════════════════════════════════════
//
//  A STUDY is one folder in web/data/. Its name goes in the address:
//
//      http://localhost:8800/?study=study    YOUR data: web/data/study/
//      http://localhost:8800/?study=demo     the demo:  web/data/demo/
//      http://localhost:8800/                yours if you've built it, else the demo
//
//  The demo is a made-up cohort (demo/README.md). Git ignores every
//  folder in web/data/ except demo/, so real data kept there can't be
//  committed by accident (see .gitignore).
//
//  WHAT'S IN A STUDY FOLDER
//
//      web/data/study/
//      ├── cohort.json            genvisnx-cohort makes it
//      ├── cn/manifest.json       the Copy number page's files
//      ├── mut/manifest.json      the mutation pages' files (genvisnx-mut makes them), or…
//      ├── mutations.vep.vcf      …one small VCF, for the Oncoprint and Mutation network
//      ├── sv.vcf                 the Structural variants page's VCF
//      └── clonal/manifest.json   the Clonal architecture page's files (genvisnx-clonal)
//
//  Two jobs, so no page has to know any of this:
//      studyFile("cohort")      → where THIS study's file is
//      appUrl("cn-portal/")     → a link that stays in this study
//
//  It's in the part of the address before "#", so it isn't mixed up
//  with the cohort filter (#cohort=…), and Back / Forward keep it.
//
//  Tested by   node --test web/shared/test/
// ═════════════════════════════════════════════════════════════════

// The app's root folder (…/web/), wherever the page using this lives:
// import.meta.url is the address of THIS file (…/web/shared/study.js)
export const APP_ROOT = new URL("../", import.meta.url);

export const DEMO = "demo";
export const YOURS = "study";


// ─────────────────────────────────────────────────────────────────
//  1. The study's name, from the address   (pure)
// ─────────────────────────────────────────────────────────────────
//
//  "?study=crc" → "crc". No name, or one that isn't a plain folder
//  name ("../secrets", "http://…") → null: "you choose".
// ─────────────────────────────────────────────────────────────────
export function studyFromSearch(search) {
  const name = new URLSearchParams(search).get("study") ?? "";
  return /^[A-Za-z0-9_-]+$/.test(name) ? name : null;
}

// ── No study in the address: yours, if it's there ────────────────
//    Your real data must never be quietly swapped for the demo, so
//    the demo is only the choice when there's nothing else to show.
async function defaultStudy() {
  if (!globalThis.location) return DEMO;                // the Node tests
  const response = await fetch(new URL(`data/${YOURS}/cohort.json`, APP_ROOT),
    { method: "HEAD", headers: { "X-Optional": "1" } })  // a 404 here is an answer (serve.py)
    .catch(() => null);
  return response?.ok ? YOURS : DEMO;
}

// The `await` makes every file that imports this one wait until we know
export const STUDY = studyFromSearch(globalThis.location?.search ?? "") ?? await defaultStudy();


// ─────────────────────────────────────────────────────────────────
//  2. Where a study's files are   (pure; relative to web/)
// ─────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────
export function studyPath(kind, study = STUDY) {
  const folder = `data/${study}`;
  const paths = {
    cohort: `${folder}/cohort.json`,
    cn: `${folder}/cn/manifest.json`,
    mut: `${folder}/mutations.vep.vcf`,
    mutPrepared: `${folder}/mut/manifest.json`,
    sv: `${folder}/sv.vcf`,
    svPrepared: `${folder}/sv.json`,         // genvisnx-sv's output (engine/genvisnx/sv_bundle.py)
    clonal: `${folder}/clonal/manifest.json`,  // genvisnx-clonal's output (engine/genvisnx/clonal_bundle.py)
  };
  return paths[kind];
}

// Where the genes and cytobands are, for the gene tracks and lollipops.
// Made by cn-portal/tools/make_annotation.py. The demo brings its own (only
// the demo's chromosomes, so they're small enough to commit); every other
// study shares the folder you make in README.md, §3b.
export function annotationPath(study = STUDY) {
  return study === DEMO ? `data/${DEMO}/annotation/GRCh38/` : "cn-portal/data/annotation/GRCh38/";
}

// The same, as a full address to fetch
export function studyFile(kind, study = STUDY) {
  return new URL(studyPath(kind, study), APP_ROOT);
}


// ─────────────────────────────────────────────────────────────────
//  3. A link to another page of the app, in the same study
// ─────────────────────────────────────────────────────────────────
export function appUrl(path, study = STUDY) {
  const url = new URL(path, APP_ROOT);
  url.searchParams.set("study", study);
  return url;
}


// ─────────────────────────────────────────────────────────────────
//  4. What a page says when its file isn't there yet   (pure)
// ─────────────────────────────────────────────────────────────────
//
//  noDataText("mutations", "genvisnx-mut")
//    → "This study has no mutations yet. Make them with genvisnx-mut (README.md, §4)."
//
//  Not an error in the app: the study, or this part of it, hasn't
//  been built. So say what's missing and what makes it, not "404".
// ─────────────────────────────────────────────────────────────────
export function noDataText(what, command) {
  return `This study has no ${what} yet. Make them with ${command} (README.md, §4).`;
}

// ═════════════════════════════════════════════════════════════════
//  sv-source.js · Where the study's structural variants come from
// ═════════════════════════════════════════════════════════════════
//
//  Two files ask for the study's events:
//    main.js        the Structural variants page, to draw them
//    selection.js   any page holding an @sv: rule in its address, to
//                   find who carries the event (shared/selections.js)
//
//  So the loading lives here, once, and both get the same events.
//
//    a study built with genvisnx-sv   data/<study>/sv.json: the events,
//                                     already read from one VCF per sample
//    otherwise                        data/<study>/sv.vcf: one multi-sample
//                                     VCF, read here
//
//  Both give the same shape:  { name, vcf: { samples, events, skipped } }
//  (sv-vcf.js describes `vcf`).
//
//  studySv() fetches once per page and hands every caller the same
//  promise, like loadCohort() in shared/cohort.js.
// ═════════════════════════════════════════════════════════════════

import { parseSvVcf } from "./sv-vcf.js";
import { readText } from "../../shared/files.js";
import { APP_ROOT, noDataText, studyPath } from "../../shared/study.js";


// ─────────────────────────────────────────────────────────────────
//  1. Where
// ─────────────────────────────────────────────────────────────────
const STUDY_VCF = studyPath("sv");                    // relative to web/
const STUDY_EVENTS = studyPath("svPrepared");          // genvisnx-sv's output, if built

// The format number genvisnx-sv writes into sv.json
const EVENTS_FORMAT = 1;


// ─────────────────────────────────────────────────────────────────
//  2. The loaders
// ─────────────────────────────────────────────────────────────────

// A VCF on the server (the study's, or ?vcf= on the SV page)
export async function loadFromServer(path) {
  const response = await fetch(new URL(path, APP_ROOT));
  if (!response.ok) {
    // the study's own file isn't there: it hasn't been made yet
    if (response.status === 404 && path === STUDY_VCF) {
      throw new Error(noDataText("structural variants", "genvisnx-sv"));
    }
    throw new Error(`Couldn't load ${path} (${response.status})`);
  }
  return { name: path.split("/").pop(), vcf: parseSvVcf(await readText(response, path)) };
}

// The study's events as genvisnx-sv wrote them: the same shape as
// parseSvVcf's answer, so everything after this is the same.
// null if the study has none (then we read its sv.vcf).
async function loadPrepared(path) {
  // "optional": a 404 just means "not built"; serve.py doesn't print it
  const response = await fetch(new URL(path, APP_ROOT), { headers: { "X-Optional": "1" } });
  if (!response.ok) return null;
  const data = await response.json();
  if (data.format !== EVENTS_FORMAT) {
    throw new Error(`${path} was made by another version of genvisnx-sv (format ${data.format}). `
      + "Run genvisnx-sv again.");
  }
  return { name: "sv.json (one VCF per sample)", vcf: data };
}


// ─────────────────────────────────────────────────────────────────
//  3. The study's data, fetched once per page
// ─────────────────────────────────────────────────────────────────
//
//  The prepared events if built, else the VCF. A failed load is
//  forgotten, so a later call can try again.
// ─────────────────────────────────────────────────────────────────
let studyPromise = null;

export function studySv() {
  if (!studyPromise) {
    studyPromise = (async () => (await loadPrepared(STUDY_EVENTS)) ?? loadFromServer(STUDY_VCF))();
    studyPromise.catch(() => { studyPromise = null; });
  }
  return studyPromise;
}

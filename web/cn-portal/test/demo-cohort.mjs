// ═════════════════════════════════════════════════════════════════
//  demo-cohort.mjs · The demo, for the tests (not a test itself)
//
//  The made-up cohort the app shows (demo/README.md) is also the test
//  data: one set of files, so there's nothing extra to keep in step.
//
//  PYTHON_COUNTS is the engine's count of the same CALLS, so the
//  browser's count can be compared with it.
// ═════════════════════════════════════════════════════════════════

import { readFileSync } from "node:fs";

const FOLDER = new URL("../../data/demo/", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, FOLDER)));

export const CALLER = "dragen";                        // it was run on every sample

export const COHORT = read("cohort.json");
export const MANIFEST = {
  ...read("cn/manifest.json"),
  baseUrl: new URL("cn/manifest.json", FOLDER).href,   // loadCalls finds the calls next to it
};
export const PYTHON_COUNTS = read(`cn/recurrence/${CALLER}.json`).chromosomes;

// { chr2: { sample_id: […], start: […], end: […], direction: […] }, … }
export const CALLS = Object.fromEntries(MANIFEST.chromosomes.map(({ chrom }) =>
  [chrom, read(`cn/calls/${CALLER}/${chrom}.json`)]));

// ═════════════════════════════════════════════════════════════════
//  selections.js · Turning cohort= text (fields AND rules) into rows
// ═════════════════════════════════════════════════════════════════
//
//  Fields (classification, purity, …) are answered by cohort.json
//  alone. RULES (@cn:…, @mut:…) need the module that made them: only the CN
//  module knows how to find "samples with a gain in chr8:100–101 Mb".
//
//  So each module that can make selections ships an EVALUATOR, a file
//  exporting one function:
//
//      evaluateRule(args) → { label, samples: Set of sample IDs }   or null
//
//  and this file keeps the list of them: the REGISTRY. A page imports
//  an evaluator only when the URL actually holds one of its rules, so
//  the home page never loads CN code just to show the cohort.
//
//    cohort= text ──► splitCohortText ──► field text ──► textToFilter ──┐
//                                    └──► rule texts ──► evaluators ───►├─► filter
//                                                        (by module)    │   (+ rule rows)
//                                                                       ▼
//                                                       rowsMatching, cards, overview…
//
//  Every page uses resolveCohortText() below, so "what is the cohort?"
//  has one answer everywhere.
// ═════════════════════════════════════════════════════════════════

import {
  APP_ROOT, filterToText, joinCohortText, parseRuleText, splitCohortText,
  subjectsOf, textToFilter, widenToSubjects, withRuleRows,
} from "./cohort.js";


// ─────────────────────────────────────────────────────────────────
//  1. The registry: module id → its evaluator file (from the app root)
// ─────────────────────────────────────────────────────────────────
//
//  A new module that makes selections adds one line here.
// ─────────────────────────────────────────────────────────────────
const EVALUATORS = {
  cn: "cn-portal/js/selection.js",
  mut: "mutation/js/selection.js",
  sv: "sv/js/selection.js",
};

// Has this module got an evaluator? (pure; tested)
export function canEvaluate(moduleId) {
  return Object.hasOwn(EVALUATORS, moduleId);
}

// Load a module's evaluator. import() caches modules by URL, so this
// is a real load only the first time.
function loadEvaluator(moduleId) {
  return import(new URL(EVALUATORS[moduleId], APP_ROOT).href);
}


// ─────────────────────────────────────────────────────────────────
//  2. A rule's scope: samples, or whole subjects   (pure; tested)
// ─────────────────────────────────────────────────────────────────
//
//  The module answers "which SAMPLES?". For a rule written with
//  ".subjects" (cohort.js §13) we then widen that here, so no module
//  has to know about subjects:
//
//      samples the module found  ──► their subjects ──► all their samples
//
//  result   what the module's evaluator returned: { label, samples }
//  scope    "samples" | "subjects"
//
//  Returns the rule as the banner and the counting see it:
//      { label, samples, scope, nSubjects }
//    samples     the sample IDs the rule allows (widened for subjects)
//    nSubjects   how many subjects that is (shown on the banner item)
//    label       for subjects, says so: "Subjects with: <module's label>"
// ─────────────────────────────────────────────────────────────────
export function scopedRule(cohort, result, scope) {
  if (scope !== "subjects") {
    return { ...result, scope: "samples", nSubjects: subjectsOf(cohort, result.samples).size };
  }
  return {
    ...result,
    scope,
    label: `Subjects with: ${result.label}`,
    samples: widenToSubjects(cohort, result.samples),
    nSubjects: subjectsOf(cohort, result.samples).size,
  };
}


// ─────────────────────────────────────────────────────────────────
//  3. Evaluate rule texts
// ─────────────────────────────────────────────────────────────────
//
//  Returns one entry per rule that made sense, in URL order:
//      [ { text: "@cn:…", module: "cn", scope: "samples",
//          label: "CNVkit gain in chr8:…", samples: Set, nSubjects }, … ]
//  A rule for an unknown module, or one its module refuses (a caller
//  that doesn't exist, say), is dropped, as unknown fields are.
//
//  cohort   cohort.json: needed to turn samples into subjects
// ─────────────────────────────────────────────────────────────────
export async function evaluateRules(ruleTexts, cohort) {
  const evaluated = await Promise.all(ruleTexts.map(async (text) => {
    const rule = parseRuleText(text);
    if (!rule || !canEvaluate(rule.module)) return null;
    const evaluator = await loadEvaluator(rule.module);
    const result = await evaluator.evaluateRule(rule.args);
    if (!result) return null;
    return { text, module: rule.module, ...scopedRule(cohort, result, rule.scope) };
  }));
  return evaluated.filter(Boolean);
}

// The row numbers every rule allows (AND across rules), or null when
// there are no rules. Rules give sample IDs; cohort.json has rows.
export function rowsAllowedByRules(cohort, rules) {
  if (!rules.length) return null;
  const allowed = new Set();
  cohort.samples.sample_id.forEach((id, i) => {
    if (rules.every((rule) => rule.samples.has(id))) allowed.add(i);
  });
  return allowed;
}


// ─────────────────────────────────────────────────────────────────
//  4. The one entry point every page uses
// ─────────────────────────────────────────────────────────────────
//
//  text  what's after cohort= in the URL
//
//  Returns
//    filter     fields + the rows the rules allow: pass it to
//               rowsMatching, the cards, the banner…
//    rules      the evaluated rules (for the banner's items)
//    ruleTexts  the rules that made sense, as text
//    tidyText   the whole cohort, tidied: what links should carry
// ─────────────────────────────────────────────────────────────────
export async function resolveCohortText(cohort, text) {
  const { fieldText, ruleTexts } = splitCohortText(text);
  const fieldFilter = textToFilter(fieldText, cohort);
  const rules = await evaluateRules(ruleTexts, cohort);

  return {
    filter: withRuleRows(fieldFilter, rowsAllowedByRules(cohort, rules)),
    rules,
    ruleTexts: rules.map((rule) => rule.text),
    tidyText: joinCohortText(filterToText(fieldFilter, cohort), rules.map((rule) => rule.text)),
  };
}

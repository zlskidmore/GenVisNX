// ═════════════════════════════════════════════════════════════════
//  selections.js · Turning cohort= text (fields AND rules) into rows
// ═════════════════════════════════════════════════════════════════
//
//  Fields (classification, purity, …) are answered by cohort.json
//  alone. RULES (@cn:…) need the module that made them: only the CN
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
  textToFilter, withRuleRows,
} from "./cohort.js";


// ─────────────────────────────────────────────────────────────────
//  1. The registry: module id → its evaluator file (from the app root)
// ─────────────────────────────────────────────────────────────────
//
//  A new module that makes selections adds one line here.
// ─────────────────────────────────────────────────────────────────
const EVALUATORS = {
  cn: "cn-portal/js/selection.js",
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
//  2. Evaluate rule texts
// ─────────────────────────────────────────────────────────────────
//
//  Returns one entry per rule that made sense, in URL order:
//      [ { text: "@cn:…", module: "cn", label: "CNVkit gain in chr8:…", samples: Set }, … ]
//  A rule for an unknown module, or one its module refuses (a caller
//  that doesn't exist, say), is dropped, as unknown fields are.
// ─────────────────────────────────────────────────────────────────
export async function evaluateRules(ruleTexts) {
  const evaluated = await Promise.all(ruleTexts.map(async (text) => {
    const rule = parseRuleText(text);
    if (!rule || !canEvaluate(rule.module)) return null;
    const evaluator = await loadEvaluator(rule.module);
    const result = await evaluator.evaluateRule(rule.args);
    return result ? { text, module: rule.module, ...result } : null;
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
//  3. The one entry point every page uses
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
  const rules = await evaluateRules(ruleTexts);

  return {
    filter: withRuleRows(fieldFilter, rowsAllowedByRules(cohort, rules)),
    rules,
    ruleTexts: rules.map((rule) => rule.text),
    tidyText: joinCohortText(filterToText(fieldFilter, cohort), rules.map((rule) => rule.text)),
  };
}

// ═════════════════════════════════════════════════════════════════
//  use-samples.js · The "Use these samples" button of the mutation pages
// ═════════════════════════════════════════════════════════════════
//
//  Clicking it adds a rule (selection.js) to the cohort in the address,
//  so every page narrows to those samples. The banner's × undoes it.
//
//  THE NUMBER ON IT is what you'll get: the samples that match AND are in
//  the cohort you have now.
//
//  USE IT
//      const button = useSamplesButton({
//        view,                                   the page's cohort (mutation-page.js)
//        args: geneArgs("TP53", true),           the rule
//        samples: new Set(["S1", "S2"]),         who it picks, in the whole study
//        words: (n) => `Use the ${n} with a mutation`,
//      });
// ═════════════════════════════════════════════════════════════════

import { setHashParams } from "../../shared/page-hash.js";
import { joinCohortText, makeRuleText, rowsMatching, splitCohortText } from "../../shared/cohort.js";
import { make } from "../../shared/dom.js";

export function useSamplesButton({ view, args, samples, words }) {
  // ── who'd be left? ───────────────────────────────────────────────
  const { fieldText, ruleTexts } = splitCohortText(view.tidyText);
  const ruleText = makeRuleText("mut", args);
  const inUse = ruleTexts.includes(ruleText);
  const now = rowsMatching(view.cohort, view.filter).map((i) => view.cohort.samples.sample_id[i]);
  const n = now.filter((id) => samples.has(id)).length;

  // ── the button ───────────────────────────────────────────────────
  //    Nothing to do (it's already on, nobody matches, or everybody
  //    does)? Then it can't be clicked, and says why.
  const button = make("button", "use-samples", inUse ? "✓ In the cohort" : words(n));
  button.type = "button";
  button.disabled = inUse || n === 0 || n === now.length;
  if (inUse) button.title = "Already a selection in the cohort (see the banner at the top)";
  else if (n === 0) button.title = "No sample in the cohort matches";
  else if (n === now.length) button.title = "That's every sample in the cohort already";
  else button.title = "Make these samples the cohort, on every page. Remove it from the banner to undo.";

  button.addEventListener("click", () => {
    setHashParams({}, joinCohortText(fieldText, [...ruleTexts, ruleText]));
  });
  return button;
}

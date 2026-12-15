// ═════════════════════════════════════════════════════════════════
//  cohort-banner.js · "Filtered view": the one banner every page shows
// ═════════════════════════════════════════════════════════════════
//
//  Whenever a cohort filter is on, every page says so at the top, the
//  same way, so a number is never read as "the whole study" by mistake:
//
//    ┌─────────────────────────────────────────────────────────────┐
//    │ FILTERED VIEW  27 of 500 samples                  Clear all │
//    │ [ purity: 0.55–0.89  × ] [ site: Site 03  × ]               │
//    │ [ CNVkit gain in chr8:100.0–101.0 Mb · 27 samples  × ]      │  ← module selections
//    │ Copy number counts 27 of 494 CNVkit-profiled samples.       │  ← module pages
//    │ Change cohort →                                             │  ← module pages
//    └─────────────────────────────────────────────────────────────┘
//
//  • Each part of the filter is an item with × to remove just that part.
//    Module selections (rules, e.g. "CNVkit gain in chr8:…") are items
//    too, after the fields, marked as coming from a module.
//    Each says what THAT rule alone picks ("· 27 samples", or for a
//    subjects rule "· 5 subjects, 9 samples"); the headline count is
//    what's left after ALL the parts.
//  • Clear all removes the whole filter.
//  • A module page adds a line saying what ITS numbers are out of
//    (`note`), and a link back to the home page to change the cohort.
//  • With no filter, the banner is hidden: no banner = whole study.
//
//  Like the filter cards, this file only DRAWS. It calls
//      onChange(newFilter)              a field was removed; rules stay
//      onChange(newFilter, ruleTexts)   the rules changed too ([] = none)
//  and each page turns that into its URL, which redraws the page (and
//  this banner with it).
//
//  USE IT
//      <div id="cohort-banner"></div>
//      import { renderCohortBanner } from "../shared/cohort-banner.js";
//      renderCohortBanner(container, { cohort, filter, nSamples, nTotal, onChange });
//
//  Styles: shared/scss/_components.scss, "Filtered view" banner.
// ═════════════════════════════════════════════════════════════════

import { clearField, filterParts, isFiltered } from "./cohort.js";
import { make, formatCount, plural } from "./dom.js";



// ─────────────────────────────────────────────────────────────────
//  1. The headline count (pure: tested in Node)
// ─────────────────────────────────────────────────────────────────
//
//  "27 of 500 samples", or "1 of 500 samples" (no awkward "1 samples"
//  problem: the noun follows the TOTAL, which is always plural here)
// ─────────────────────────────────────────────────────────────────
export function bannerCount(nSamples, nTotal) {
  return `${formatCount(nSamples)} of ${formatCount(nTotal)} samples`;
}


// What one rule alone picks, for the end of its item (pure: tested)
//   { scope: "samples", samples: Set(27) }                   → "27 samples"
//   { scope: "subjects", samples: Set(9), nSubjects: 5 }     → "5 subjects, 9 samples"
//   …and "1 sample", "1 subject" for one
export function ruleCountText(rule) {
  const samples = plural(rule.samples?.size ?? 0, "sample");
  return rule.scope === "subjects" ? `${plural(rule.nSubjects ?? 0, "subject")}, ${samples}` : samples;
}


// ─────────────────────────────────────────────────────────────────
//  2. Draw the banner
// ─────────────────────────────────────────────────────────────────
//
//  container   an empty element; this function fills (or hides) it
//  options
//    cohort      the loaded cohort.json
//    filter      the current filter ({} = none)
//    nSamples    samples in the cohort
//    nTotal      samples in the study
//    rules       optional: evaluated rules [{ text, label }] (shared/selections.js)
//    onChange    (newFilter, ruleTexts?) => …   the page writes it to its URL
//    note        optional: what this page's numbers are out of
//    changeHref  optional: link to the home page with this cohort
//
//  KEYBOARD: removing an item redraws the banner, which would drop
//  focus. If focus was in the banner, it moves to the item that took
//  the removed one's place (or Clear all, or nothing if the banner
//  is now hidden).
// ─────────────────────────────────────────────────────────────────
export function renderCohortBanner(container, {
  cohort, filter = {}, rules = [], nSamples, nTotal, onChange, note, changeHref,
}) {
  // ── where was focus? (an index among the × buttons, or "clear") ─
  const active = document.activeElement;
  const hadFocus = container.contains(active) ? (active.dataset.focusSlot ?? null) : null;

  container.classList.add("cohort-banner");
  container.setAttribute("role", "region");
  container.setAttribute("aria-label", "Filtered view");

  // ── no filter: no banner ───────────────────────────────────────
  if (!isFiltered(filter)) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }
  container.hidden = false;

  // ── line 1: label, count, Clear all ────────────────────────────
  //    The count is a live region: a screen reader hears
  //    "27 of 500 samples" after each change.
  const head = make("div", "banner-head");
  const count = make("span", "banner-count", bannerCount(nSamples, nTotal));
  count.setAttribute("role", "status");
  const clearAll = make("button", "banner-clear", "Clear all");
  clearAll.type = "button";
  clearAll.dataset.focusSlot = "clear";
  clearAll.addEventListener("click", () => onChange({}, []));
  head.append(make("span", "banner-label", "Filtered view"), count, clearAll);

  // ── line 2: one removable item per part: fields, then rules ────
  //    Each item knows how to remove itself: a field clears its key;
  //    a rule leaves every OTHER rule.
  const items = [
    ...filterParts(filter, cohort).map((part) => ({
      text: part.text,
      isRule: false,
      remove: () => onChange(clearField(filter, part.key)),
    })),
    ...rules.map((rule) => ({
      text: rule.label,
      count: ruleCountText(rule),
      isRule: true,
      remove: () => onChange(filter, rules.filter((r) => r !== rule).map((r) => r.text)),
    })),
  ];
  const list = make("ul", "banner-parts");
  items.forEach((part, index) => {
    const item = make("li", "banner-part");
    const remove = make("button", part.isRule ? "banner-remove banner-rule" : "banner-remove");
    remove.type = "button";
    remove.dataset.focusSlot = String(index);
    remove.setAttribute("aria-label", `Remove ${part.isRule ? "selection " : ""}${part.text}`
      + (part.count ? ` (${part.count})` : ""));
    remove.append(make("span", null, part.text));
    if (part.count) remove.append(make("span", "banner-rule-count", ` · ${part.count}`));
    remove.append(make("span", "banner-x", "×"));
    remove.lastChild.setAttribute("aria-hidden", "true");
    remove.addEventListener("click", part.remove);
    item.append(remove);
    list.append(item);
  });

  container.replaceChildren(head, list);

  // ── line 3 (module pages): what these numbers are out of ───────
  if (note || changeHref) {
    const foot = make("p", "banner-note");
    if (note) foot.append(make("span", null, note));
    if (changeHref) {
      const link = make("a", "banner-change", "Change cohort →");
      link.href = changeHref;
      foot.append(link);
    }
    container.append(foot);
  }

  // ── put focus back where it was ────────────────────────────────
  if (hadFocus !== null) {
    const removes = [...list.querySelectorAll(".banner-remove")];
    const target = hadFocus === "clear"
      ? clearAll
      : removes[Math.min(Number(hadFocus), removes.length - 1)] ?? clearAll;
    target.focus();
  }
}

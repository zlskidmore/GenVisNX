// ═════════════════════════════════════════════════════════════════
//  dom.js · Small helpers that many files used to copy for themselves
// ═════════════════════════════════════════════════════════════════
//
//  Before this file, `make()` was pasted into seven files and
//  `formatCount()` into five; `plural()` and `capital()` were in eight
//  more. One copy means one place to read, and one place to fix.
//
//  Nothing here touches the page when the file is imported, so the
//  Node tests (`node --test web/`) can import files that use it.
//
//  USE IT
//      import { make, formatCount } from "../shared/dom.js";
//      const label = make("p", "overview-label", "Subjects");
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Making elements
// ─────────────────────────────────────────────────────────────────
//
//  make("p", "note", "Hello")  →  <p class="note">Hello</p>
//
//  Like htmltools::tags$p(class = "note", "Hello") in R. The class and
//  the text are both optional: make("div") is a bare <div>.
//  textContent (not innerHTML) means text is never read as HTML, so a
//  sample called "<b>S1</b>" shows up as exactly that.
// ─────────────────────────────────────────────────────────────────
export function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}


// ─────────────────────────────────────────────────────────────────
//  2. Numbers for people
// ─────────────────────────────────────────────────────────────────

// 1284 → "1,284" (always US-style commas, whatever the computer's locale)
export const formatCount = (n) => n.toLocaleString("en-US");

// A count and its word: 1 → "1 sample", 1284 → "1,284 samples"
//   (only adds an "s"; a word like "family" would need its own plural)
export const plural = (n, word) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;


// ─────────────────────────────────────────────────────────────────
//  2b. Words
// ─────────────────────────────────────────────────────────────────

// "subclonal" → "Subclonal": the first letter in capitals
export const capital = (text) => text[0].toUpperCase() + text.slice(1);


// ─────────────────────────────────────────────────────────────────
//  3. Motion
// ─────────────────────────────────────────────────────────────────
//
//  true when the computer is set to reduce motion (macOS: Accessibility
//  → Display → Reduce motion). Animations then jump straight to the end.
//  A function, not a constant, so a change of setting applies at once.
//  The ?. lets it return undefined (= "animate") where matchMedia
//  doesn't exist, such as in the Node tests.
// ─────────────────────────────────────────────────────────────────
export const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;


// ─────────────────────────────────────────────────────────────────
//  4. Keeping keyboard focus across a redraw
// ─────────────────────────────────────────────────────────────────
//
//  The filter cards and the filter strip rebuild their buttons on every
//  change. A rebuilt button is a NEW element, so whatever had keyboard
//  focus would be lost, and a keyboard user would be thrown back to the
//  top of the page after every click.
//
//  So each focusable control carries a stable name in data-focus-key
//  ("tissue|primary", "tissue|pin"). Before a redraw we note which name
//  had focus; after it, we focus the new element with the same name.
//
//    const was = focusedKey(container);
//    …redraw…
//    restoreFocus(container, was, "toggle");
//
//  fallback: if that exact control is gone (a "clear" button disappears
//  once used), focus "<field>|<fallback>" in the same field instead.
// ─────────────────────────────────────────────────────────────────
export function focusedKey(container) {
  const active = document.activeElement;
  return active && container.contains(active) ? active.dataset.focusKey ?? null : null;
}

export function restoreFocus(container, key, fallback) {
  if (!key) return;
  const byKey = (k) =>
    [...container.querySelectorAll("[data-focus-key]")].find((n) => n.dataset.focusKey === k);
  const fieldKey = key.split("|")[0];
  (byKey(key) ?? byKey(`${fieldKey}|${fallback}`))?.focus();
}

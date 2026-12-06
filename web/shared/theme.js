// ═════════════════════════════════════════════════════════════════
//  theme.js · The light / dark switch at the bottom of the sidebar
// ═════════════════════════════════════════════════════════════════
//
//        ┌──────────────┐
//        │ ☀         ☾  │   a pill-shaped switch, like the website's:
//        └──────────────┘   the sun shows in light mode, the moon in dark
//
//  HOW THE THEME IS CHOSEN (first match wins)
//    1. A choice you made with the switch, saved in localStorage.
//    2. Otherwise, your computer's setting (System Settings →
//       Appearance), which the CSS reads by itself.
//
//  HOW IT REACHES THE COLOURS
//    The switch only sets ONE attribute: <html data-theme="dark">
//    (or "light"). shared/scss/_theme.scss already says what each
//    value means, so no colour is mentioned in this file.
//
//  NO FLASH ON LOAD
//    This file is a module, and modules run after the page has been
//    drawn once. So each page's <head> also has a three-line inline
//    <script> that sets data-theme from localStorage BEFORE anything
//    is drawn. Without it, a dark-mode choice would flash light first.
//
//  TELLING PLOTS
//    SVG plots use CSS colours and switch by themselves. A <canvas>
//    (the CN log2 plot) is painted once with colours read at that
//    moment, so it must repaint: we fire a "themechange" event on
//    `document` whenever the theme changes, for anything to listen to.
//
//  Same behaviour as the website's assets/js/theme-toggle.js, with
//  two differences: the default follows the computer, not "dark";
//  and the checkbox stays reachable with the keyboard (the website
//  hides it with display:none, which removes it from Tab order).
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Reading and saving the choice
// ─────────────────────────────────────────────────────────────────

// localStorage is shared by every site on this host and port
// (localhost:8000 might serve other projects), so the key is
// prefixed with the app's name.
const STORAGE_KEY = "genvisnx-theme";

const root = document.documentElement;
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

// "light" | "dark" | null (no choice made). localStorage can throw
// (a private window, blocked site data), so every use is in try/catch.
function savedChoice() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

// Remember "light" or "dark" for next time, if the browser allows it
function saveChoice(theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // not saved: the switch still works until the page is left
  }
}

// What is on screen right now: the page's choice, else the computer's
export function currentTheme() {
  return root.dataset.theme ?? (systemDark.matches ? "dark" : "light");
}


// ─────────────────────────────────────────────────────────────────
//  2. Changing the theme
// ─────────────────────────────────────────────────────────────────
function setTheme(theme) {
  root.dataset.theme = theme;            // → <html data-theme="dark">
  saveChoice(theme);
  announce();
}

// Keep any switch on the page in step, and tell canvas plots to repaint
function announce() {
  for (const box of document.querySelectorAll(".theme-toggle input")) {
    box.checked = currentTheme() === "light";
  }
  document.dispatchEvent(new CustomEvent("themechange", { detail: currentTheme() }));
}

// If no choice was made, the computer's setting rules, and it can
// change while the page is open (macOS "Auto" at sunset, say).
systemDark.addEventListener("change", () => {
  if (!savedChoice()) announce();
});


// ─────────────────────────────────────────────────────────────────
//  3. The switch itself
// ─────────────────────────────────────────────────────────────────
//
//  The same markup as the website, so the same CSS idea works:
//
//    <div class="theme-toggle">
//      <input type="checkbox" id="theme-toggle">      ← ticked = light
//      <label for="theme-toggle">
//        <span class="icon sun"><i class="fa-solid fa-sun"></i></span>
//        <span class="icon moon"><i class="fa-solid fa-moon"></i></span>
//      </label>
//    </div>
//
//  The checkbox is a real <input>, so Space toggles it and screen
//  readers announce "Light theme, checkbox, checked".
//
//  nav.js redraws the sidebar whenever the cohort changes, so this
//  makes a fresh switch each time; its state is read from the page,
//  never stored here.
// ─────────────────────────────────────────────────────────────────
export function createThemeToggle() {
  const wrap = document.createElement("div");
  wrap.className = "theme-toggle";

  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "theme-toggle";
  box.setAttribute("aria-label", "Light theme");
  box.checked = currentTheme() === "light";
  box.addEventListener("change", () => setTheme(box.checked ? "light" : "dark"));

  // ── the pill: two icons, the CSS fades between them ─────────
  const label = document.createElement("label");
  label.htmlFor = "theme-toggle";
  label.title = "Switch between light and dark";
  for (const [name, icon] of [["sun", "fa-sun"], ["moon", "fa-moon"]]) {
    const span = document.createElement("span");
    span.className = `icon ${name}`;
    span.setAttribute("aria-hidden", "true");          // the input has the words
    const i = document.createElement("i");
    i.className = `fa-solid ${icon}`;
    span.append(i);
    label.append(span);
  }

  wrap.append(box, label);
  return wrap;
}

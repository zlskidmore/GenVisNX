# Branch review: `web/theme-toggle`

> **What it changes:** a light / dark switch at the bottom of the sidebar, modelled on the
> website's: a gunmetal pill with a gold sun (light) and a copper moon (dark). Your choice
> is remembered across pages and visits. Until you use the switch, the app follows your
> computer's setting, as it did before. Built on `mut/lollipop`.

---

## 1. Look at it (5 minutes)

```bash
git switch web/theme-toggle
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000 (Cmd-Shift-R).

- Click the pill at the bottom of the sidebar. The whole page switches, and the icon
  fades between sun and moon.
- Open Copy number and Mutations. The choice comes with you, with no light flash on load.
- On Copy number, open chr7 and click a sample, then flip the switch. The log2 dots (a
  canvas) repaint in the new colours.
- On Mutations, the six mutation-class colours switch to their dark-mode steps too.
- **Keyboard:** Tab to the switch (it gets a focus ring) and press Space.
- **To go back to "follow my computer":** run
  `localStorage.removeItem("genvisnx-theme")` in the browser console, then reload.

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/theme.js` | The whole feature: read, save, set `data-theme`, fire `themechange`, build the switch. |
| 2 | `web/index.html` (any page) | The three-line inline `<script>` at the top of `<head>`. |
| 3 | `web/shared/scss/_components.scss` | The last section: the switch, following the website's `.custom-switch`. |
| 4 | `web/shared/scss/_theme.scss` | `color-scheme` added to the two forced themes. |
| 5 | `web/shared/scss/_variables.scss`, `_mixins.scss` | The mutation colours moved here from `mutation/index.html`. |
| 6 | `web/shared/nav.js` | One line: the switch goes after the module list. |
| 7 | `web/cn-portal/js/log2-panel.js` | A `themechange` listener that repaints the canvas. |

---

## 3. Concepts

**One attribute does everything.** `_theme.scss` already defined
`:root[data-theme="dark"]`. The switch only sets that attribute, and every colour follows.

**Why an inline script as well as a module.** Module scripts (`type="module"`) run after
the browser has painted the page once. If dark mode were applied from there, you'd see a
light flash on every page load. The tiny inline script in `<head>` runs *before* the first
paint. It does only one thing: copy the saved choice onto `<html>`.

**Why the mutation colours had to move.** They had their own
`@media (prefers-color-scheme: dark)` block, which reads the *computer's* setting and
can't see `data-theme`. Moving them into the shared mixins puts every theme-dependent
colour in one place, so the switch reaches all of them.

**SVG vs canvas.** SVG shapes keep CSS rules such as `fill: var(--gain)`, so they recolour
automatically. A canvas is pixels: it holds whatever colours it was painted with. That's
why the switch fires a `themechange` event and the log2 panel repaints when it hears it.

**`color-scheme`.** This tells the browser which colours to use for things it draws
itself, like scrollbars, `<select>` menus and checkboxes. Without it, a dark page on a
light-mode computer would show light scrollbars.

**Differences from the website's `theme-toggle.js`:**

- The default is "follow the computer", not "dark".
- The storage key is `genvisnx-theme`, because `localhost:8000` may host other projects.
- The checkbox is invisible but still focusable. `display: none` would have made it
  unreachable by keyboard.

---

## 4. Check your understanding

1. Delete the inline `<script>` from `mutation/index.html`, choose dark, and reload
   Mutations. What do you see, and why?
2. You add a new canvas plot. What must it do to follow the switch?
3. Why does `createThemeToggle()` read `currentTheme()` each time instead of remembering
   the state itself?

---

## 5. Optional exercises

- **Easy:** swap the icon colours (copper sun, gold moon) in `_components.scss`.
- **Medium:** a three-way choice (Light / Dark / Auto), where Auto removes the saved
  key. Hint: `localStorage.removeItem` plus `delete root.dataset.theme`.
- **Stretch:** apply the website's `transition: background-color 0.3s` to `body` so the
  switch fades. Then check what the CN plot does during the fade.

---

## 6. Known limitations

- The choice is saved per browser and per address (`localhost:8000` and
  `localhost:8011` remember separately).
- A theme change in one open tab doesn't reach other open tabs until they reload.

---

## 7. Merge

```bash
git switch main
git merge --no-ff web/theme-toggle      # after the branches it's built on
```

# Branch review: `style/palette`

> **What it changes:** GenVisNX now uses the colour palette from the personal website
> (brass, bronze, gunmetal, parchment) in both light and dark mode. The shared styles
> are now written in **Sass**, split into the same files as the website's `_sass/` folder
> and using the same colour names. Only colours change. Layout, rounded corners and
> sizes are untouched. Built on `mut/oncoprint-transitions`.

---

## 1. Look at it (5 minutes)

```bash
git switch style/palette
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000 (Cmd-Shift-R, so the browser drops the old `app.css`).

- **Light mode:** ivory page, cream sidebar, obsidian-violet titles and app name. The
  current page's bar in the sidebar is violet.
- **Dark mode** (System Settings → Appearance → Dark): gunmetal page, charcoal sidebar,
  oxidized-brass titles.
- Open **Copy number** and **Mutations**. The plots pick up the new gridlines and axis
  text without any change to their own code. Gains and losses stay red and blue, and the
  mutation colours are unchanged (see §6).

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/scss/app.scss` | The entry file. Same import list as the website's `assets/css/main.scss`, plus the build command at the top. |
| 2 | `web/shared/scss/_variables.scss` | The website's palette, copied as-is. The **data colours** for gain and loss are new, at the bottom. |
| 3 | `web/shared/scss/_mixins.scss` | **The file to edit to change the look.** `light-theme` and `dark-theme` decide which palette colour fills each role. |
| 4 | `web/shared/scss/_theme.scss` | When each mixin applies: the OS setting, or `data-theme` on `<html>`. |
| 5 | `_typography.scss`, `_layout.scss`, `_components.scss` | The old `app.css`, split into three parts and otherwise unchanged. The new colour lines are listed in §3. |
| 6 | `web/shared/app.css` | The **compiled output**. Skim it to see what Sass produced. Don't edit it by hand. |

---

## 3. Concepts

**Sass variables vs CSS custom properties.** The website colours elements directly
(`.sidebar { background-color: $Cream_Linen }`). GenVisNX can't do only that. Its plots
are drawn by D3 in the browser, and each page's own `<style>` already says things like
`fill: var(--ink-3)`. A `$variable` stops existing once Sass compiles. A `--custom-property`
still exists in the browser, so it can change when the OS switches to dark mode. So the
work is split in two:

```
$Cream_Linen  ──(Sass, at build time)──▶  --surface-2  ──(browser, live)──▶  sidebar, bands
```

**Interpolation `#{ }`.** Inside a custom property, Sass copies text as-is, so
`--surface: $Ivory_Mist` would end up in the CSS as the literal text `$Ivory_Mist`.
Writing `#{$Ivory_Mist}` tells Sass to put the colour there instead.

**Roles, not colours.** The rest of the CSS only uses role names like `--ink-2` or
`--rule`. To recolour the whole app you edit two mixins. The plots and pages don't change.

**What actually changed beyond the palette swap.** Four new roles: `--accent`,
`--heading`, `--link` and `--link-hover`. They're used in four places:

- the app's name in the sidebar (`--accent`)
- the current page's bar in the sidebar (`--accent`)
- `h1, h2` (`--heading`)
- plain links (`--link`, `--link-hover`)

**Two departures from the website, both for readability:**

- In light mode, links use Dark_Copper, not Polished_Brass. Brass on ivory is about
  1.9:1 contrast, which is too faint for text.
- In dark mode, link hover is Soft_Copper, because Dark_Copper is hard to read on gunmetal.

**Committing the compiled file.** `app.css` stays in git, so the app still runs with a
plain `python3 -m http.server` and no build step. The cost is that you must rerun
`sass` after editing any `.scss` file. The banner at the top of `app.css` says so.

```bash
sass --no-source-map --silence-deprecation=import web/shared/scss/app.scss web/shared/app.css
```

`sass` is already on your machine. It's Dart Sass 1.100, installed through rbenv,
probably alongside Jekyll. `--silence-deprecation=import` hides a warning: newer Sass
prefers `@use`, but `@import` still works and matches the website.

---

## 4. Check your understanding

1. Why can't `_mixins.scss` just say `body { background: $Ivory_Mist }` like the website does?
2. You change `$Smoked_Pewter` in `_variables.scss` and reload, and nothing changes. Why?
3. Which single line would you change to make every gridline in dark mode lighter?
4. What happens on a dark-mode Mac if `<html data-theme="light">` is set?

---

## 5. Optional exercises

- **Easy:** try Burnished_Bronze for `--ink-2` in light mode, rebuild, and compare.
- **Medium:** colour the active filter chips (`.strip-chip[aria-pressed="true"]`) with
  `--accent`. One line in `_components.scss`.
- **Stretch:** add a light/dark toggle to the sidebar (`shared/nav.js`) that sets
  `data-theme` on `<html>`. `_theme.scss` already handles the attribute.
  Bonus: remember the choice in `localStorage`.

---

## 6. Known limitations

- Fonts are unchanged (system UI). The website uses Inter and Playfair Display. That's
  a separate branch if you want it.
- The data colours are unchanged. CN gain/loss stays red/blue (a genomics convention),
  and the six mutation classes are still defined in `web/mutation/index.html`. Whether
  to make them earthier is a design decision about meaning, not branding.
- Page-level styles inside each `index.html` are still plain CSS. They only use the
  shared roles, so they recolour automatically.
- Compiled output is "expanded" (one property per line), so `app.css` roughly doubles
  in line count. Nothing reads it by hand anymore.

---

## 7. Merge

```bash
git switch main
git merge --no-ff style/palette      # after the branches it's built on
```

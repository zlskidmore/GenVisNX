# Branch review: `style/type-icons`

> **What it changes:** the website's typography and icons come to GenVisNX.
>
> - **Playfair Display 700** for the GenVisNX wordmark and page titles.
> - **Inter** for everything else: nav, filters, tables, plot labels.
> - **Font Awesome 6.7.2** icons beside each sidebar link.
> - Every page opens with the same **title block**: title, subtitle, and a violet → brass
>   gradient rule.
>
> Built on `style/palette`.

---

## 1. Look at it (5 minutes)

```bash
git switch style/type-icons
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000 (Cmd-Shift-R).

- The sidebar's **GenVisNX** is in Playfair. Cohort, Copy number and Mutations each have
  an icon. The current page's icon takes the accent colour, and the violet bar still
  marks it.
- **Cohort** (and the titles on the two module pages) is a 32px Playfair title with a
  gradient rule underneath.
- Plot labels on Copy number and Mutations are now in Inter too. SVG text inherits
  `font-family` from the page, and no plot code sets its own.
- Narrow the window below 760px: the sidebar still becomes a top bar, and the wordmark
  shrinks to 22px.

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/scss/_variables.scss` | New **Fonts** section, with the same `$font-base` / `$font-heading` names as the website, plus three type sizes. |
| 2 | `web/shared/scss/_typography.scss` | Body in Inter; the `.page-head` block and its `::after` gradient rule; `.badge` (moved here from all three pages). |
| 3 | `web/shared/scss/_mixins.scss` | Two new roles: `--title-rule-start` and `--title-rule-end`. |
| 4 | `web/shared/scss/_layout.scss` | Wordmark size; nav links become `flex` so the icon and label line up. |
| 5 | `web/shared/nav.js` | §0 `ICONS`, keyed by module id; `link()` adds an `<i>`. |
| 6 | `web/index.html`, `cn-portal/index.html`, `mutation/index.html` | Font and icon `<link>`s in `<head>`; the title wrapped in `<header class="page-head">`; duplicated `h1`/`.subtitle`/`.badge` rules removed. |

---

## 3. Concepts

**Where the fonts come from.** These are the same two `<link>` tags the website's
`_layouts/default.html` uses: Google Fonts for Inter and Playfair, and cdnjs for Font
Awesome. They load from the internet. Offline, the page falls back to Helvetica/Georgia
and the icons disappear, but nothing breaks.

**`preconnect`.** These tags ask the browser to open the connection to Google's font
servers early, while it's still reading the page. It's a small speed-up with no effect
on what you see.

**Icons are decoration.** Each `<i>` carries `aria-hidden="true"`. A screen reader reads
"Mutations", not "DNA icon, Mutations".

**Icons by module id.** Icons are keyed by module id (`cn`, `mut`) in nav.js, not in
cohort.json, because which icon to show is a choice about how the app looks, not about
the data. A new module without an entry gets `fa-cube`.

**Form controls and fonts.** By default, `<button>`, `<select>` and `<input>` ignore the
page's font. `button, select, input { font-family: inherit }` fixes that.

---

## 4. Check your understanding

1. Where would you change the icon for Copy number? And what if a third module, `rna`,
   arrives?
2. Why is the gradient rule an `::after` and not an `<hr>`?
3. What do you see if Google Fonts is blocked?

---

## 5. Optional exercises

- **Easy:** try `fa-dna` → `fa-virus` for Mutations, or `fa-layer-group` for Cohort.
- **Medium:** make the gradient rule 2px on narrow screens.
- **Stretch:** download Inter and Playfair into `web/shared/fonts/` and use `@font-face`,
  so the app works fully offline.

---

## 6. Known limitations

- Fonts and icons need internet (see §3).
- Copy number's title is still "Copy-number recurrence". Branch 23 renames it once the
  page has its own section headings.

---

## 7. Merge

```bash
git switch main
git merge --no-ff style/type-icons      # after the branches it's built on
```

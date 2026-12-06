# Branch review: `chore/cleanup`

> **What it changes:** a tidy-up pass, the first refinement point. Copied helpers become
> one shared copy, repeated page CSS moves into the shared Sass, functions that had no
> comment get one, and stale pointers are fixed. One small bug fix (narrow CN peaks).
> Otherwise the pages look and behave the same. Built on `web/theme-toggle`.

---

## 1. Look at it (5 minutes)

```bash
git switch chore/cleanup
python3 -m http.server 8000 --directory web
node --test web/          # 135 pass (4 new, for format.js)
```

Click through all three pages: everything should look the same, apart from these
deliberate changes.

- **Copy number:** a narrow peak now reads `140.185–140.233 Mb`, not `140.2–140.2 Mb`.
  This shows in the headline and in "Show as a table".
- **Cohort page:** the content column is now centred like the other two pages, with the
  same padding.
- **Mutations:** errors are red, like on the other pages (they were plain ink).

---

## 2. What was duplicated, and where it lives now

| Helper | Copies before | Now |
|---|---|---|
| `make(tag, class, text)` | 7 files | `web/shared/dom.js` §1 |
| `formatCount(n)` (plus `fmt` in site-panel, lollipop-plot and mutation main.js, and an inline one in home/main.js) | 9 | `shared/dom.js` §2 |
| `reducedMotion()` | 5 (one written differently) | `shared/dom.js` §3 |
| `focusedKey` / `restoreFocus` | 2 (only the fallback differed) | `shared/dom.js` §4, the fallback is now an argument |
| `mb(bp)` | 5 CN files, 3 slightly different | `web/cn-portal/js/format.js` |
| `pct(f)` | 2 CN files | `cn-portal/js/format.js` |
| fetch → check → `.json()` | 4 copies in `cn-portal/js/data.js` | `fetchJson(url, { optional })` at the top of data.js |
| Page CSS: frame, controls row, dropdowns, file button, legend, swatches, headline, note, muted, error | Copy number + Mutations (+ Cohort) | `shared/scss/_layout.scss` (the frame) and `_components.scss` (the last section) |

---

## 3. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/dom.js` | Four small helpers, each with its reason. |
| 2 | `web/cn-portal/js/format.js` + `test/format.test.mjs` | One `mb()` and one `pct()`, each with a test. |
| 3 | `web/cn-portal/js/data.js` §1 | `fetchJson` and the four loaders that now share it. |
| 4 | `web/shared/scss/_components.scss` (last section), `_layout.scss` | The shared page pieces. |
| 5 | `git diff web/web/theme-toggle -- '*.html'` | What each page *dropped* from its `<style>`. |
| 6 | Skim any JS diff | One-line comments on functions that had none. |

---

## 4. Concepts

**DRY ("don't repeat yourself"), and its limit.** A helper copied into seven files can
drift: by the time of this pass, `mb()` had three slightly different versions. One copy
means one behaviour.

The limit: not everything that looks alike should be merged. Two cases stayed separate
on purpose:

- **The Copy number page's `button` rule** stays in that page. A shared rule for every
  button would have reshaped buttons on the Mutations page (the Introns / True scale
  toggle, the panel's ×).
- **`normalize_chrom`** is defined in both `engine/genvisnx/genome.py` and
  `web/cn-portal/tools/make_annotation.py`. The tool is meant to run with plain
  `python3`, without installing the engine, so it can't import it. Its docstring now
  says so.

**Why `dom.js` is safe for the Node tests.** It doesn't touch `document` or `window`
when it's imported, only when one of its functions is called. The filter-bar and
filter-strip tests import files that import it, and they keep passing.

**Renumbered sections.** Where a file's whole "1. Small helpers" section moved to
`dom.js`, the sections after it were renumbered, along with the one `§` reference that
pointed inside the file.

**Stale pointers fixed:**

- `app.css §5` / `§7` / `§7–8` now point to the named sections of
  `_components.scss` (`app.css` is generated and no longer numbered).
- "tiles" now says "overview strip".
- `make_annotation.py` claimed `'MT' → 'chrM'`, but the code produces `'chrMT'`. It
  makes no difference, because mitochondrial genes are dropped either way, so the
  comment now says what the code does.

---

## 5. Check your understanding

1. `restoreFocus(container, key, "pin")` vs `"toggle"`: when does the third argument matter?
2. Why does `fetchJson` take `optional`, rather than every caller catching a 404?
3. Pick one remaining near-duplicate (hint: `hashParam` in mutation/js/main.js vs
   `cohortTextFromHash` in shared/cohort.js). Would you merge them? What would you gain,
   and what would it cost?

---

## 6. Known limitations

- **Engine tests:** `uv run pytest` in `engine/` shows 20 failures and 10 errors, the same
  as before this branch. They're in the VCF / CSQ exercise tests (`test_vcf_*`,
  `test_csq`, `test_variants`), whose functions are still stubs that raise
  `NotImplementedError`, plus one CLI test.
- Fetch-and-check still appears once each in `shared/cohort.js` (`loadCohort`) and
  `mutation/js/main.js` (`loadFromServer`). Each is two lines in a different module, so
  I left them.

---

## 7. Merge

```bash
git switch main
git merge --no-ff chore/cleanup      # after the branches it's built on
```

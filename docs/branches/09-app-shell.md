# Branch review: `web/app-shell`

> **What it adds:** the app's front door. `web/index.html` is now a **home page**: a left
> sidebar listing the modules, and a row of headline tiles for the cohort (subjects,
> samples, and how many samples each module has data for). The copy-number page gets the
> same sidebar, so you can move between the two.
>
> No filtering yet. That's the next branch (`web/cohort-filter`), and the tiles are
> already written so that a filter only has to hand them fewer rows.
>
> Built on `cohort/records`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> (branch 2 of 5).

---

## 1. Look at it (3 minutes)

```bash
git switch web/app-shell
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/

- **The sidebar:** GenVisNX, **Cohort** (marked as the current page), then under
  *Modules*, **Copy number**.
- **Three tiles:**
  - **Subjects: 427.** 73 of them gave more than one sample.
  - **Samples: 500,** described by 4 attributes.
  - **Copy number: 500 of 500 samples have data.** Every sample was profiled by at
    least one caller. The meters show CNVkit at 494 profiled · 6 failed, and DRAGEN at
    479 · 21.
- Click **Copy number** in the sidebar, or **Open →**. The CN page works exactly as
  before, now with the sidebar on its left and *Copy number* marked as current.
- **Make the window narrow** (under 760 px): the sidebar turns into a bar across the top.
- **Dark mode** (System Settings → Appearance) works on both pages.

Run the tests:

```bash
node --test web/shared/test/       # 7 tests
```
```bash
node --test web/cn-portal/test/    # 26 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`web/shared/cohort.js`](../../web/shared/cohort.js)**: loading `cohort.json`, then
   counting. Note that every counting function takes **`rows`**, a list of row numbers.
2. **[`web/shared/test/cohort.test.mjs`](../../web/shared/test/cohort.test.mjs)**: the
   5-sample table at the top makes each expected number checkable by eye.
3. **[`web/shared/nav.js`](../../web/shared/nav.js)**: the sidebar. Its module list
   comes from `cohort.json`.
4. **[`web/shared/app.css`](../../web/shared/app.css)**:
   - colour tokens (moved here from the CN page);
   - the two-column page frame;
   - the sidebar;
   - the narrow-screen version.
5. **[`web/index.html`](../../web/index.html)** → **[`web/home/main.js`](../../web/home/main.js)**
   → **[`web/home/tiles.js`](../../web/home/tiles.js)**: the home page, top to bottom.
6. **`web/cn-portal/index.html`**: only the diff. The token block moved out, and the
   `<nav>` plus a 3-line script moved in. `js/` is untouched.

---

## 3. Concepts worth understanding

**A set of samples is a list of row numbers.** `cohort.json` is columnar: column `i` of
every array is the same sample. So "these samples" is just `[0, 4, 17, …]`, like the
logical or integer index `i` in `dt[i]`. `summarise(cohort, rows)` counts only those
rows. Today the page passes every row; the filter branch will pass fewer, and
`tiles.js` won't change.

**`import.meta.url` finds the app's root from any page.** The home page lives at
`web/index.html` and the CN page at `web/cn-portal/index.html`. A relative path like
`data/demo/cohort.json` would mean a different place for each of them. `cohort.js`
instead resolves paths against **its own** address (`…/web/shared/cohort.js`), so
`new URL("../", import.meta.url)` is always `…/web/`. It's the same idea as
`here::here()` or `system.file()` in R.

**One fetch, shared.** The sidebar and the home page both call `loadCohort()`. The first
call stores the *promise*, and the second call gets the same one back, so the file is
downloaded once. This is memoisation, like `memoise::memoise()`.

**The sidebar is data-driven.** Modules come from `cohort.json` (written by the engine's
`MODULES` table), not from a list in `nav.js`. A new module appears in the sidebar once
the engine writes it. If `cohort.json` can't load, the sidebar still shows the home
link, so a page never strands you.

**CSS grid for the page frame.**
- `grid-template-columns: 190px minmax(0, 1fr)` gives a fixed sidebar and a flexible
  page column.
- The `minmax(0, …)` matters: without it, the column grows to fit its widest content,
  and the CN plots (which measure their container) could push the page sideways.
- On narrow screens it's one column with `grid-template-rows: auto 1fr`. Without the
  explicit rows, the grid spread the spare height over both rows and the top bar came
  out about 150 px tall. The browser check caught this.

**Tiles, not charts.** A handful of headline numbers is best shown as numbers. Each
caller's *meter* is a bar for the share profiled. The figures sit beside the bar, so the
bar is never the only way to read the value, and it's hidden from screen readers
(`aria-hidden`) because the text already says it. The meter is grey ink, not the gain
red or loss blue, because those colours mean something on the CN page.

**Styles: shared vs. per page.** `app.css` holds only what must match everywhere:
colours, base text, the frame and the sidebar. Each page keeps its own `<style>` for
its own content. The CN page's colours are unchanged; they're just defined once now.

---

## 4. Check your understanding

1. Why does `summarise()` take `rows` instead of always counting everything?
2. "500 of 500 samples have CN data", yet 6 CNVkit and 21 DRAGEN samples failed. How can
   both be true?
3. What would break if `cohort.js` used `fetch("data/demo/cohort.json")` (a plain
   relative path) instead of `COHORT_URL`?
4. Where would you change things to add a second module to the sidebar? (Hint: not
   `nav.js`.)
5. Why is the meter `aria-hidden`, but the figures beside it aren't?

---

## 5. Small exercises (optional)

1. In `tiles.js`, add a fourth plain tile, **Classes**, showing how many distinct
   `classification` values there are, using the same `make()` helpers.
2. In the browser console on the home page, run:
   ```js
   const { loadCohort, summarise } = await import("/shared/cohort.js");
   const c = await loadCohort();
   summarise(c, [0, 1, 2, 3, 4]);
   ```
   Then compute the summary for only the Subtype B rows. (This is what the filter branch
   will do.)
3. Change `--surface-2` in `app.css` and watch both pages change.

---

## 6. Known limitations → later branches

- **No filter, no table.** That's `web/cohort-filter` (next), then the classification
  chart in `web/cohort-summary`.
- **One cohort only:** `data/demo/cohort.json`. A way to pick your own study (like the CN
  page's `?data=`) comes when there's real data to point at.
- **The CN page loads `cohort.json` only for its sidebar.** It starts using the cohort
  itself in `web/cn-portal-cohort`.

---

## 7. Merge it

After `cohort/records`:

```bash
git switch main
```
```bash
git merge --no-ff web/app-shell
```

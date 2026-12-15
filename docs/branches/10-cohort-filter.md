# Branch review: `web/cohort-filter`

> **What it adds:** you can now **choose the cohort**. Under the tiles there's a filter
> bar (one row of buttons per attribute, each with a count) and a table of the samples
> that pass. The filter lives in the address bar (`#cohort=…`), so:
> - every number on the page follows it;
> - Back undoes a click;
> - a copied link reopens the same cohort;
> - the sidebar carries it onto every page.
>
> Built on `web/app-shell`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> (branch 3 of 5).

---

## 1. Look at it (5 minutes)

```bash
git switch web/cohort-filter
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/

- **Click "Subtype B".** The URL becomes `#cohort=classification:Subtype%20B`, and the
  tiles read **146 of 500** samples and **119 of 427** subjects. A banner names the
  filter, and the table lists 146 rows.
- **Look at the other buttons' numbers.** "Subtype A 201" still shows A's own count, not
  0. Each number is how many samples you'd have if you picked that button, given the
  *rest* of the filter. The tissue row now counts only Subtype B samples.
- **Click "primary"** (tissue): 118 samples. Two rows mean **both** conditions.
  **Click "Subtype C" too**: two values in one row mean **either** one.
- **Press the browser's Back button**: each click is undone, one at a time.
- **Hover "Copy number" in the sidebar**: the link carries `#cohort=…`. Open it, then
  click **Cohort** in its sidebar: you come back with the filter still on.
- **"Clear"** at the end of a row clears that row; **Clear filter** in the banner clears
  everything.

Run the tests:

```bash
node --test web/shared/test/       # 18 tests (11 new)
```

---

## 2. Read the code in this order

1. **[`web/shared/cohort.js`](../../web/shared/cohort.js) §7–12**:
   - what a filter is;
   - `rowsMatching`;
   - `facetCounts`;
   - `toggleValue`;
   - text ⇄ filter;
   - the two hash helpers;
   - `describeFilter`.
2. **[`web/shared/test/cohort.test.mjs`](../../web/shared/test/cohort.test.mjs) §4**:
   the five-sample table with one missing tissue makes every case checkable by eye.
3. **[`web/home/main.js`](../../web/home/main.js)**: the loop diagram at the top is the
   whole idea. Then `setFilter` (writes the URL) and `draw` (reads it).
4. **[`web/home/filter-bar.js`](../../web/home/filter-bar.js)**: draws buttons. It never
   changes the filter itself; it calls `onChange`.
5. **[`web/home/sample-table.js`](../../web/home/sample-table.js)**: a plain `<table>`
   with a two-row header.
6. **[`web/shared/nav.js`](../../web/shared/nav.js)**: `withCohort()` and `setCohort()`.
7. **[`web/index.html`](../../web/index.html)**: the new sections and their styles (§3–6).

---

## 3. Concepts worth understanding

**The URL is the only copy of the filter.** A click doesn't redraw anything. It writes
`#cohort=…`, the browser fires `hashchange`, and `draw()` reads the filter back from the
URL. That sounds roundabout, but it means Back, Forward, reload and a pasted link all go
through the *same* path as a click, so they can't disagree. The CN page uses the same
idea (`state.js`).

**OR within, AND across.** This is how people think about categories ("Subtype A or B,
and only primary"). In data.table terms:
`dt[classification %in% c("Subtype A", "Subtype B") & tissue %in% "primary"]`.
An attribute you don't filter keeps everything, including missing values. An attribute
you *do* filter drops samples with no value for it (they can't match any value).

**Facet counts skip their own attribute.** With "Subtype B" ticked, the classification
row counts by class among samples matching *every other* part of the filter. If it
counted under the full filter, A and C would show 0, which tells you nothing. The tissue
row does use the class filter, so its numbers tell you what adding a tissue would leave.
Sites like online shops use the same convention for their sidebar filters.

**Writing the filter as text.**
- `;` separates attributes, `:` separates a name from its values, and `,` separates
  values.
- Each name and value is `encodeURIComponent`'d first, so a class called `a,b;c` becomes
  `a%2Cb%3Bc` and can't be mistaken for separators.
- This is also why the hash helpers split on `&` themselves: `URLSearchParams` would
  decode `%2C` back into a comma too early.
- `textToFilter` drops anything it doesn't recognise, so an old link still opens and
  simply filters on what still exists.

**Filters are never edited in place.** `toggleValue` returns a *new* object. The old
filter is still exactly what's in the URL, which keeps "what changed?" simple, much like
R's copy-on-modify.

**Draw functions only draw.** `filter-bar.js` and `sample-table.js` take data and return
DOM; neither knows about URLs. Only `main.js` connects them. So you could reuse the
filter bar on another page with a different `onChange`.

---

## 4. Check your understanding

1. With `{ classification: ["Subtype B"] }`, why does the "Subtype A" button show 201
   and not 0?
2. A sample has no `tissue` recorded. Is it in the cohort when no tissue is selected?
   When "primary" is selected?
3. Why doesn't the click handler call `draw()` directly?
4. What would go wrong if `cohortTextFromHash` used
   `new URLSearchParams(hash).get("cohort")`?
5. Open `http://localhost:8000/#cohort=classification:Nope;sex:XX`. What happens to
   `Nope`, and why is that better than an error?

---

## 5. Small exercises (optional)

1. In `sample-table.js`, make clicking a **Subject** cell filter the table to that
   subject's samples. (Hint: a subject isn't an attribute. Would you add it to the filter
   object, or keep it separate? There's no single right answer; think about what the URL
   should say.)
2. Add a sixth tile, **Classes in cohort**, using `attributeValues` on the filtered rows.
3. Add a test: picking every value of an attribute gives the same rows as not filtering
   it, *except* samples missing that attribute.

---

## 6. Known limitations → later branches

- **The CN page ignores the filter.** It receives `#cohort=…` but still counts every
  sample, and its own URL updates (opening a chromosome, zooming) drop the `cohort=`
  part. Making it use the cohort is `web/cn-portal-cohort` (branch 5). Until then, the
  sidebar link back home still remembers the filter from when the CN page opened.
- **No search box** for a sample or subject ID, and no column sorting in the table.
- **Data availability isn't a filter yet:** you can't pick "has CNVkit data". It could
  be a filter row built from the `cn:…` columns.
- **Bars, not just counts.** Each button shows a count. `web/cohort-summary` (branch 4)
  draws the class breakdown as bars you can click.

---

## 7. Merge it

After `web/app-shell`:

```bash
git switch main
```
```bash
git merge --no-ff web/cohort-filter
```

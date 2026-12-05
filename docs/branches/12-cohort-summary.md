# Branch review: `web/cohort-summary`

> **What it changes:** the filter buttons on the home page become a **summary of the
> cohort you can click**. Each field gets a small card with one bar row per value:
> - a **faint bar** for the whole study;
> - a **solid bar** for how many samples you'd have with the current filter.
>
> **Data status is now filterable too:** for each caller, profiled / failed / not run.
> So "samples CNVkit profiled", or "primary samples DRAGEN failed on", are cohorts like
> any other, and the CN page follows them.
>
> It also fixes a bug from `web/cn-portal-cohort`: a cohort with **no** profiled samples
> for a caller made the plot divide by zero.
>
> Built on `web/cn-portal-cohort`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> (branch 4 of 5, done last).

---

## 1. Look at it (5 minutes)

```bash
git switch web/cohort-summary
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/ (hard-reload with Cmd-Shift-R if it looks unchanged).

- **Under "Filter samples"** there are two groups of cards:
  - **Sample attributes:** classification, tissue, timepoint, sex.
  - **Copy number data:** one card per caller.
- **Click "primary"** (tissue). In the classification card, each class's solid bar
  shrinks inside its faint bar: **Subtype A 177 / 201**, B 118 / 146, C 125 / 153. You
  can see how much of each class is primary without doing any arithmetic.
- **Click "failed" in the DRAGEN card.** You get 17 samples: primary ones DRAGEN failed
  on. The banner reads "tissue: primary · DRAGEN: failed", and the table's DRAGEN column
  says *failed* on every row.
- **Open Copy number** and switch the caller to **DRAGEN**.
  - It says **"No samples in this cohort were profiled by DRAGEN."** and draws an empty
    plot without errors.
  - Before the fix, this filled the console with `NaN` errors.
  - Switch to CNVkit: the same 17 samples, profiled by CNVkit.

Run the tests:

```bash
node --test web/shared/test/       # 23 tests (5 new)
```
```bash
node --test web/cn-portal/test/    # 37 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`web/shared/cohort.js`](../../web/shared/cohort.js) §7**:
   - `filterFields`: the two kinds of field.
   - `fieldValue`: null status → "not run".
   - `fieldValues`: a fixed order for statuses.

   Then skim §8–12. They only swap `cohort.attributes` for `filterFields(cohort)` and
   the attribute helpers for the field helpers.
2. **[`web/shared/test/cohort.test.mjs`](../../web/shared/test/cohort.test.mjs) §5**: the
   data-status tests. The table in the comment makes every expected row number checkable.
3. **[`web/home/filter-bar.js`](../../web/home/filter-bar.js)**: rewritten.
   - `valueRow`: one value is a button holding a two-layer bar.
   - `fieldCard`: one field.
   - `renderFilterBar`: the cards, grouped.
4. **[`web/index.html`](../../web/index.html) §5**: the card and bar styles.
5. **[`web/cn-portal/js/recurrence-plot.js`](../../web/cn-portal/js/recurrence-plot.js)**:
   `fractions()` and `pct`, the zero-denominator fix.

---

## 3. Concepts worth understanding

**Why the bars replace the buttons, rather than adding a chart beside them.** The plan
had a separate classification chart *and* the filter buttons. Both would show the same
counts for the same values, and clicking either would do the same thing. One component
that is both the summary and the control means one place to look and one place to click.

**Two bars on one scale.** Within a card, both layers are scaled to the field's largest
**whole-study** count. So:
- the faint bar shows each value's share of the whole study and never moves;
- the solid bar shows what's left under the filter;
- the gap between the two is what the filter removed.

It's the same idea as the tile meters (a track and a fill on the same ramp), drawn in
grey ink so it doesn't borrow the gain red or the loss blue. The figures ("118 / 146")
sit beside every bar, so you never have to read a length to get a number.

**"Not run" becomes a real value.** In `cohort.json`, a caller that never saw a sample is
`null`. For a sheet attribute, null means "unknown", and filtering on that attribute
drops the sample. For a data status, "never ran" is meaningful, so you should be able to
pick it. `fieldValue()` turns null into `"not run"` for status fields only. Statuses keep
the order profiled → failed → not run instead of alphabetical, because that order reads
as a sequence.

**Nothing else had to change for the CN page to follow.** The CN page already turns
`cohort=` into samples with `textToFilter` + `rowsMatching`. Those now understand status
fields, so "DRAGEN failed" works there with no CN changes. (In the URL it's written
`cn%3Adragen:failed`, because the `:` inside the field name is encoded.)

**Testing the empty case found a bug.** Choosing a cohort where DRAGEN profiled no one
gives N = 0, and `0 / 0` is `NaN` in JavaScript, which SVG can't draw. The headline
already handled it (branch 5), but the plot didn't. It's fixed where the division
happens (`fractions()`), so every caller of it is safe.

---

## 4. Check your understanding

1. With "primary" picked, why does the *tissue* card still show metastasis at its
   full 80?
2. What's the difference between filtering on `tissue` (which has a missing value in the
   test data) and filtering on `cn:dragen` (which has nulls), as far as null goes?
3. Why are the status values in a fixed order rather than sorted?
4. Pick CNVkit "profiled" only. Open Copy number with CNVkit. Why does the banner's
   count equal the plain, unfiltered CN page's 494?
5. Where would a third module's data status cards come from? What code would you add
   on the home page? (Hint: possibly none.)

---

## 5. Small exercises (optional)

1. Sort the values in each attribute card by their whole-study count, largest first,
   instead of alphabetically. Which reads better for `classification`? For `timepoint`?
2. Add a short line under each card's title: "3 values · 0 missing". How do you count
   the missing ones?
3. On a narrow window, the cards stack in one column. Try `minmax(220px, 1fr)` in
   `.facets` and see where the bar rows start to feel cramped.

---

## 6. Known limitations → later

- **No search box** for sample or subject IDs, and no sorting in the table.
- **No side-by-side comparison** of two cohorts in a module.
- **A `cohort.json` with many attribute values** (say, 40 diagnoses) would make long
  cards. Folding the tail into "Other", or a search inside a card, would be the next step.
- **One cohort only** (`data/demo/cohort.json`); choosing a study comes with real data.

---

## 7. Merge it

After `web/cn-portal-cohort`:

```bash
git switch main
```
```bash
git merge --no-ff web/cohort-summary
```

# Branch review: `web/cn-portal-cohort`

> **What it changes:** the copy-number page now counts **only the cohort chosen on the
> home page**. The recurrence plot, the denominator N, the headline, the table and the
> samples list all follow `#cohort=…`. The CN page's own URL changes (opening a
> chromosome, zooming, Losses/Gains) keep the cohort. A banner says which cohort you're
> looking at, with **Change** (back to the home page) and **Show all samples**.
>
> Built on `web/cohort-filter`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> (branch 5 of 5; branch 4, the summary chart, comes next).

---

## 1. Look at it (5 minutes)

```bash
git switch web/cn-portal-cohort
python3 -m http.server 8000 --directory web
```

**Tell the classes apart**
1. Open http://localhost:8000/, click **Subtype A**, then **Open →** on the Copy number
   tile.
   - The banner reads **198 of 494 CNVkit-profiled samples**.
   - The plot is dominated by **8q gain (59%)** and **17p loss (48%)**.
2. Click **Change**, untick A and tick **Subtype B**, then open Copy number again.
   - Now **whole-chr7 gain** and **chr10 loss** stand out, and 8q is small.
   - These are the class differences planted in the demo (guide 08, §3).
3. Click **Show all samples**: you get the familiar 494-sample plot back. Press **Back**
   to return to Subtype B.

**Everything follows**
- Open **chr7** with Subtype B. The samples list says **…/145 samples**, and every row
  is a Subtype B sample.
- Zoom, or click **Losses**. Look at the address bar: `cohort=…` is still at the front.
- The **Caller** dropdown shows each caller's count *in this cohort* (CNVkit 145,
  DRAGEN 142).
- Open the **?** on the plot: the denominator sentence says "in this cohort".

Run the tests:

```bash
node --test web/cn-portal/test/    # 37 tests (11 new)
```
```bash
node --test web/shared/test/       # 18 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`web/cn-portal/js/cohort-view.js`](../../web/cn-portal/js/cohort-view.js)**: the
   header diagram, then:
   - §1 `restrictCalls`: keep only some samples' rows.
   - §2 `recurrenceFromCalls`: the sweep. Compare it with `recurrence()` in
     `demo/make_demo.py`; they are the same four steps.
   - §3 `cohortCounts`: the new N.
   - §4 `loadCohortView`: puts it together, with a cache.
2. **[`web/cn-portal/test/cohort-view.test.mjs`](../../web/cn-portal/test/cohort-view.test.mjs)**:
   §2 is the guarantee that matters (see below).
3. **[`web/cn-portal/js/state.js`](../../web/cn-portal/js/state.js)**: the new `cohort`
   field, read and written by the shared helpers.
4. **[`web/cn-portal/js/main.js`](../../web/cn-portal/js/main.js)**: search for `view`.
   - `render()` asks for the cohort view.
   - `renderCohort()` draws the banner, the dropdown counts and the sidebar links.
   - `renderSamples` uses `data.view.callsFor()`.
   - `renderText` uses `data.nProfiled`.

   The drawing files (`recurrence-plot.js`, `samples-panel.js`, …) are **unchanged**.

---

## 3. Concepts worth understanding

**Change the data, not the drawing.** Nothing in the plot or the samples panel knows
cohorts exist. `render()` hands them a recurrence, an N and some calls, as before. With
a cohort, those are just computed from fewer samples. It's like passing
`dt[sample_id %in% keep]` to a plotting function instead of teaching the plotting
function about filters.

**The same count, computed twice, must agree exactly.** With no filter, the page still
uses Python's `recurrence/<caller>.json`. With a filter, it computes recurrence in
JavaScript. If those two disagreed, the numbers would jump when you picked a cohort
for no reason. So the key test runs the JavaScript sweep over **every** sample and
requires it to equal the Python file **row for row**, for both callers. It does. Two
independent implementations agreeing is strong evidence both are right.

**One counting rule.** The sweep decides what counts with `isCounted()`, the function
the samples panel already used. That function mirrors the engine's `is_counted_expr()`.
So "what counts" is written once in Python and once in JavaScript, and the exact-match
test keeps the two together.

**A cohort has its own denominator.** "48% of samples" now means 48% of the cohort's
**profiled** samples for this caller. A cohort sample that the caller failed on doesn't
count. That number comes from `cohort.json`'s `cn:<caller>` column. Another test checks
that, for the whole cohort, it equals the CN manifest's `n_profiled`.

**One URL, two owners.** `cohort=` belongs to the home page; `caller=`, `chr=`, `x=` and
the rest belong to the CN page. `state.js` reads and writes `cohort=` with the **shared**
helpers, so both pages spell it identically, and the CN page's own changes never drop it.

**Caching by key.** A cohort view is cached under `caller|cohort`. Back/Forward, caller
switches and redraws while zooming reuse it, and only a new cohort recomputes. That
takes a few milliseconds for 4,000 calls.

---

## 4. Check your understanding

1. Why does the page still use the Python recurrence file when there's no filter, rather
   than always recomputing?
2. A Subtype B sample failed CNVkit profiling. Is it in the banner's "146 of 500 samples
   in the cohort"? In "145 of 494 CNVkit-profiled"?
3. Which test would fail if someone changed `isCounted()` to also count `lowQual` calls?
   Which if someone changed `unionIntervals` to stop merging *touching* calls?
4. Why don't `recurrence-plot.js` and `samples-panel.js` need any changes?
5. What would happen to the URL if `stateToHash` didn't call `hashWithCohortText`?

---

## 5. Small exercises (optional)

1. In the browser console on the CN page, with a cohort open:
   ```js
   const { loadCohortView } = await import("/cn-portal/js/cohort-view.js");
   ```
   Then call `loadCohortView` yourself and compare `view.recurrence.chromosomes.chr8`
   between Subtype A and Subtype B.
2. Add a line to the headline when a cohort is on, for example "In Subtype B (145
   samples), …". Where is the best place to add it: `renderText` or `renderCohort`?
3. Write a test that, for any cohort, every row's gain and loss is at most the
   *all-samples* count at the same position. (Why must that be true?)

---

## 6. Known limitations → later

- **No side-by-side comparison** (Subtype A vs B on one plot). Each view shows one cohort.
- **The first cohort view per caller loads all 24 chromosome files** (small for the demo,
  about 200 KB). Very large real callsets might want the engine to pre-split them, or a
  Web Worker.
- **The CN page's own `?data=` cohort** (a different manifest) isn't matched against
  `cohort.json`. The cohort filter assumes the demo pair. Choosing a study comes later.
- **Branch 4 (`web/cohort-summary`)** is still to do: the clickable classification chart
  and module coverage on the home page.

---

## 7. Merge it

After `web/cohort-filter`:

```bash
git switch main
```
```bash
git merge --no-ff web/cn-portal-cohort
```

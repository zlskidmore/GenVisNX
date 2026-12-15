# Branch review: `web/filter-cards`

> **What it changes:** the home page's filter cards now **open and close**, and
> **numeric columns can be filtered by range**.
> - **Collapsed** (the default), a card shows its name and a line or two: "12 values",
>   or "numeric · 0.35–0.90 · 19 missing", plus what's picked.
> - **Open**, a category card lists its values, **most common first**, with a **search
>   box** once there are more than 8 values.
> - **Open**, a numeric card (purity) shows a **histogram** over a **two-handle slider**.
>
> In the URL, a range is written `purity:0.4..0.94`. The CN page follows it with no
> changes of its own.
>
> Built on `cohort/csv-numeric`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> §10.2 (branch 7).

---

## 1. Look at it (5 minutes)

```bash
git switch web/filter-cards
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/ (hard-reload with Cmd-Shift-R if it looks unchanged).

**Open some cards**
- Every card starts closed. Click **purity** and **site** to open them. An open card
  spans the whole row.
- **Site:** 12 values, largest first. Type `1` in the search box: Site 01, 10, 11 and
  12 stay. Tick **Site 03** and search again: a picked value never hides, so you can
  always untick it.

**Choose a range**
- Drag purity's **left handle** to about 0.55 and let go.
  - While you drag, only the card changes: bars outside the range fade, and the count
    updates.
  - When you let go, the address bar gets `purity:0.55..0.9`, and the tiles, table and
    other cards update.
- The other cards' bars now show "how many of each site have purity ≥ 0.55". In the
  purity histogram, the solid layer shows the cohort's share of each bin.
- **Keyboard:** Tab to a handle and press ← or →. Each press moves one step (0.01).
  Focus stays on the handle, and each press is one Back-button entry.
- Drag both handles back to the ends: the range is **cleared**, not stored as
  "0.35..0.90". Read §3 for why.

**It travels**
- Click **Copy number** in the sidebar. The banner reads
  "purity: 0.55–0.90 · site: Site 03", and the plot counts only those samples.
- Click **Cohort** to come back: your open cards are still open (same tab).

Run the tests:

```bash
node --test web/shared/test/       # 37 tests (11 new, 1 replaced)
```
```bash
node --test web/home/test/         # 5 tests (new folder)
```
```bash
node --test web/cn-portal/test/    # 37 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`web/shared/cohort.js`](../../web/shared/cohort.js)**:
   - §7 header: a selection is a **list** (categories) or a **range** (numbers).
   - §7a `filterFields`: fields now carry `type`.
   - `isRange`, `keepsValue`, `rowsMatchingExcept`.
   - §8b: `numericExtent`, `numericStep`, `formatNumber`, `histogram`.
   - §9 `setRange`: the "full range = no filter" rule.
   - §10 `filterToText` / `textToFilter` / `textToRange`: the `a..b` form.
   - §12 `describeFilter`.
2. **[`web/shared/test/cohort.test.mjs`](../../web/shared/test/cohort.test.mjs) §7**: the
   table in the comment makes each expected row checkable by eye.
3. **[`web/home/filter-bar.js`](../../web/home/filter-bar.js)**, rewritten. The header
   diagrams first, then:
   - §2: card settings in `sessionStorage`.
   - §3 `cardLines`, `valuesForCard`: what a card says (pure; tested in Node).
   - §5 `categoryBody`: the search box.
   - §6 `numericBody`: the histogram and slider. The longest piece; read its comments.
   - §7 `fieldCard`: open/close.
   - §8: keeping keyboard focus across redraws.
4. **[`web/home/test/filter-bar.test.mjs`](../../web/home/test/filter-bar.test.mjs)**.
5. **[`web/index.html`](../../web/index.html) §5**: the card, histogram and slider styles.

---

## 3. Concepts worth understanding

**Two shapes of selection, one rule.** A category field keeps a list
(`["Subtype A", "Subtype B"]`); a numeric field keeps `{ min, max }`. Everything that
checks a row goes through one small function, `keepsValue`. It's the `%in%` vs
`between()` choice from data.table, made in one place. So `rowsMatching`, the facet
counts, the CN page and the tiles all understood ranges as soon as `keepsValue` did.

**A full-width range is no filter.** A range from the smallest to the largest purity
looks like "everything", but it still drops the 19 samples with **no** purity (missing
values never pass a filter, §7). So the slider would remove 19 samples while appearing
to do nothing. `setRange` avoids that: if the range reaches both ends, it clears the
field instead. `textToFilter` applies the same rule, so `purity:0..1` in a link also
means "no purity filter".

**The step comes from the data.** Purity is written with 2 decimals, so the slider moves
in 0.01 steps and shows "0.40", not "0.4" or "0.39999". A `stage` column of whole
numbers would step by 1, and its histogram would get **one bar per number**
(`histogram`'s `oneBinPerNumber`). That way a bar never mixes stage 2 and stage 3, and
each handle stops at the centre of its bar.

**Drag locally, commit on release.** A slider fires `input` many times a second while
you drag, then `change` once when you let go.
- `input` updates **this card only** (the shading and the count). That's cheap and
  adds no history.
- `change` writes the URL once.

Back then undoes a whole drag, not one pixel of it. With a keyboard, each arrow press is
both, so each press is one step and one history entry.

**Page settings aren't the cohort.** Which cards are open, and what you typed in a
search, are about **your view**, not **which samples**.
- They aren't in the URL: a link you send shouldn't open your cards on someone else's
  screen.
- They are in `sessionStorage`, which lasts for the tab, so a visit to the CN page and
  back keeps them.

It's the same split as the CN page's zoom (view) vs. the cohort (data), with a lighter
store because nothing else needs to see it.

**Redraws and keyboard focus.** The page redraws every card after each filter change.
That's simple, but brand-new elements mean the element you were on is gone. Each
control therefore carries a `data-focus-key` ("purity|high", "site|value|Site 03").
After a redraw, the control with the same key gets focus back. Without this, the second
arrow-key press on a slider would go nowhere.

**Two native sliders, not a custom widget.** The two-handle slider is two
`<input type="range">` stacked on one track. Each is a real slider that browsers and
screen readers already understand: arrow keys, Home/End, and announcing the value. The
CSS hides their own tracks and lets only the round handles catch the mouse. The cost
is one quirk: when both handles sit at the top, the low one has to be lifted above the
high one (`zIndex`), or you couldn't drag it back down.

---

## 4. Check your understanding

1. Why does `rowsMatchingExcept` exist? What would the purity histogram's solid layer
   show if it used `rowsMatching` for "the samples you're choosing among"?
2. A colleague sends `#cohort=purity:0.2..0.95`, and the study's purity runs
   0.35–0.90. What filter do you get, and why?
3. What would go wrong if `numericStep` were always 0.01? Think of a `stage` column, and
   of a `tmb` column with values like 12.7.
4. Where is "which cards are open" stored, and why not in the URL like the filter?
5. Remove the `restoreFocus` call and try the keyboard on a slider. What happens on the
   second press?

---

## 5. Small exercises (optional)

1. Add a small "Open all / Close all" link above the cards. Which object do you change,
   and what do you redraw?
2. Show the cohort's **median** purity under the slider ("median 0.63"). Which rows
   should it use: the cohort's, or the ones the card is choosing among?
3. In `histogram`, try 10 bins instead of 20 for the demo. Which tells you more about
   the shape of purity?

---

## 6. Known limitations → later

- **Ranges are typed only by dragging.** Number boxes for exact ends ("0.4" to "0.94")
  could sit beside the readout.
- **One histogram scale.** The histogram is scaled to the whole study, so a small
  cohort's solid bars are short. A "zoom to cohort" toggle could rescale them.
- **The banners still differ** between the home and CN pages. One shared "Filtered
  view" banner with removable parts is branch 8 (`web/filtered-banner`).
- **Missing values can't be picked** ("samples with no purity"). That needs a small
  "include missing" box; nobody has asked for it yet.

---

## 7. Merge it

After `cohort/csv-numeric`:

```bash
git switch main
```
```bash
git merge --no-ff web/filter-cards
```

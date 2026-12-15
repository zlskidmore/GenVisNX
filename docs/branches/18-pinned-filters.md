# Branch review: `web/pinned-filters`

> **What it adds:** pin a filter on the home page and it appears in a **filter strip** at the
> top of every module page, where you can change it next to the plot:
>
> ```
> 📌 classification  [Subtype A 61] [Subtype B 44] [Subtype C 55]  clear
> 📌 purity          [all ▾]
> ```
>
> - A **category** is a row of chips. Click one to keep only it, and click a second to keep
>   either (OR), the same as the home cards.
> - A **number** opens the same histogram and slider as the home page, in a pop-out.
> - The **chip counts are this page's samples**: sequenced samples on the mutation page,
>   the current caller's profiled samples on the CN page.
> - **Pins live in the browser** (localStorage), not the URL. A shared link carries the
>   cohort, not your choice of controls. Nothing is pinned to start with.
>
> Why it matters: a chip click changes the URL and redraws the page **in place**, with no
> page load. The next branch (`mut/oncoprint-transitions`) uses that to animate the plot
> between cohorts. Built on `mut/oncoprint`.

---

## 1. Look at it (5 minutes)

```bash
git switch web/pinned-filters
python3 -m http.server 8000 --directory web
```

1. Open http://localhost:8000/mutation/ (Cmd-Shift-R). Above the plot there's a one-line tip:
   "pin a filter on the Cohort page…".
2. Go to **Cohort**. Each filter card has a **pin** in its top-right corner. Pin
   **classification** and **purity**; the icon fills in.
3. Back to **Mutations**. The strip shows both:
   - The chips read **Subtype A 61 · Subtype B 44 · Subtype C 55**, which adds up to the 160
     sequenced samples. The home page would say 201 / 146 / 153, because it counts the
     whole study.
   - Click **Subtype A**. The banner appears and the plot redraws for 61 samples, with
     TP53 at 64%. The other chips keep their counts, so you can see what adding B would
     give.
   - Click **all ▾** next to purity. The slider pops out. Drag, let go, and the plot follows.
     Escape or a click elsewhere closes it.
4. Open **Copy number**. The same strip is there, counting CNVkit-profiled samples
   (Subtype A 198). Switch the caller and the counts follow.
5. Click a strip's pin to unpin that field everywhere.

Tests: `node --test web/shared/test/`

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/pins.js` | Why localStorage and not the URL (header). `parsePins` never trusts storage |
| 2 | `web/shared/filter-strip.js` | §2 `stripCounts`: facetCounts restricted to `within`. §3 focus restore. §4b closing the pop-out |
| 3 | `web/shared/range-filter.js` | **Moved, not new**: the home card's slider (was `numericBody` in `home/filter-bar.js`) |
| 4 | `web/home/filter-bar.js` | §6b the pin button. The card redraws itself; the URL doesn't change |
| 5 | `web/mutation/js/main.js` | `cohortSamples` now always loads cohort.json and computes `within`; `renderStrip` |
| 6 | `web/cn-portal/js/main.js` | `renderStrip`: `within` = this caller's profiled samples |
| 7 | `web/shared/app.css` §7–9 | Slider CSS moved here from `web/index.html`; strip and pin styles |

---

## 3. Concepts

**URL vs browser storage: what is "state"?** The project keeps three kinds of setting in
three places, and each place has a reason:

| Setting | Where | Why |
|---|---|---|
| The cohort (`cohort=`) | URL | It's *what you're looking at*: Back undoes it, and a link reproduces it |
| Open cards, searches | sessionStorage | Page furniture for this tab only |
| Pins | localStorage | A personal preference that lasts, but shouldn't travel in a link |

**Counting what the plot will use.** On the home page a chip would count the whole study.
On a module page that misleads you: "Subtype A 201" on the mutation page, where only 61 were
sequenced. `stripCounts` is `facetCounts` with one more condition, `i in within`. In R:
`dt[sequenced == TRUE & <other filters>, .N, by = classification]`.

**One source of truth, many controls.** The strip, the banner and the home cards all
*read* the same filter from the URL and *write* changes back to the URL. None of them stores
the filter itself, so they can't disagree.

---

## 4. Check your understanding

1. You pin "site" and send a colleague a link with `#cohort=site:Site%2003`. What does their
   mutation page show: the strip, the filtered plot, or both?
2. Why does the strip count *exclude* its own field's pick (the other chips keep their
   numbers after you click Subtype A)? What would go wrong otherwise?
3. The CN page's chips change when you switch from CNVkit to DRAGEN, but the cohort doesn't.
   Why?
4. Why does a strip click let a plot animate, when a click on the home page can't?

---

## 5. Optional exercises

- **Easy:** make the tip line say how many filters the home page has
  (`filterFields(cohort).length`).
- **Medium:** drag-to-reorder the pinned rows. Hint: `togglePinIn` adds to the end, so you
  need a `movePin(pins, key, toIndex)` and a test for it.
- **Stretch:** a "pin" button on the strip that opens a list of the unpinned fields, so you
  can pin without going home.

---

## 6. Known limitations

- The purity pop-out's histogram and count use the whole cohort, not `within` (the chips
  do use `within`). It only matters for numeric fields.
- Pins from another study's columns are kept in storage but silently skipped.
- Two tabs don't sync pins until a reload.

---

## 7. Merge

```bash
git switch main
git merge --no-ff web/pinned-filters      # after the branches it's built on
```

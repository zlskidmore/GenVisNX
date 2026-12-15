# Branch review: `web/cn-portal-genome`

> **What it adds:** the first D3 view of the copy-number portal. It shows genome-wide
> gain/loss recurrence as a step profile, lets you click a chromosome to open it, and
> lets you zoom and pan inside it. It runs on a **synthetic 500-sample cohort** with two
> fake callers, so you can look at it and ask for changes before the engine side is
> finished.
>
> This branch sits **on top of `cn/records`**. Merge that one first, or merging this one
> brings both. Plan: [docs/plans/cn-portal.md](../plans/cn-portal.md).

---

## 1. Look at it first (2 minutes)

```bash
git switch web/cn-portal-genome
python3 -m http.server 8000 --directory web
# open http://localhost:8000/cn-portal/
```

Things to try:

- **Hover** over the genome. The tooltip gives the exact percentage, the count
  ("157/494 samples reported a loss") and the interval.
- **Click chr7.** The view glides from the genome into chr7 while its neighbours slide off the edges. The address becomes `#caller=cnvkit&chr=chr7&x=…`. Copy it into a new
  tab and you get the same view back.
- **Scroll** over the 7q loss near 140 Mb to zoom in, then **drag** to pan.
  The y-axis doesn't change while you zoom.
- **Back button / Esc** zoom smoothly back out to the whole genome. **Reset zoom** animates too.
- **Caller:** switch to DRAGEN. The profile morphs into DRAGEN's, which has its own N (479).
- Open **"Show as a table"**. It has the same numbers, readable without the chart.
- Make the window narrow, or switch your OS to dark mode.

**Make your own fake cohort:** edit `PLANTED` / `FOCAL` in
`web/cn-portal/demo/make_demo.py`, then run

```bash
python3 web/cn-portal/demo/make_demo.py
```

It checks its own counts against a brute-force count before writing anything.

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/index.html` | Colour tokens (§1), then the page skeleton at the bottom |
| 2 | `web/cn-portal/js/main.js` | ⭐ The map: load → store → render, and how the URL stays in sync |
| 3 | `web/cn-portal/js/state.js` | The whole view in one object; `stateToHash` / `hashToState` |
| 4 | `web/cn-portal/js/data.js` | Binary search (`findRow`), and `peakInRange` for the tooltip |
| 5 | `web/cn-portal/js/profile.js` | ⭐ Why we draw the **max per pixel**, so narrow peaks don't vanish |
| 6 | `web/cn-portal/js/recurrence-plot.js` | ⭐ The D3: scales, `data().join()`, `d3.area` + `curveStepAfter`, **transitions (§4)**, `d3.zoom` |
| 7 | `web/cn-portal/test/cn-portal.test.mjs` | The worked example as tests (`node --test web/cn-portal/test/`) |
| – | `web/cn-portal/demo/make_demo.py` | Skim: the fake cohort, and the counting (union → sweep) in plain Python |

---

## 3. Concepts worth understanding

**Scales** turn data into pixels. `d3.scaleLinear([0, 159e6], [52, 784])` maps a chr7
position to an x pixel, and `.invert(px)` goes back. ggplot does this for you; in D3
you hold the scale yourself.

**`selection.data(rows).join("path")`** makes one element per row: it adds what's
missing, removes what's extra, and updates the rest. It's the core D3 idea, used here for
bands, gridlines, labels and the per-chromosome profile paths.

**One path per chromosome.** Drawing each chromosome separately means a step can never
join the end of chr7 to the start of chr8, which is the "preserve chromosome breaks"
requirement.

**Max per pixel.** At genome scale a pixel is ~2.5 Mb. `profile.js` keeps the highest
count in each pixel column, so a 100 kb deletion still shows at full height. The tooltip
reports the exact interval behind that pixel, not an average.

**A fixed y-axis.** The limit is the cohort-wide maximum for the caller (rounded up),
fixed before drawing. Zooming changes x only.

**State in one place.** `{ caller, chrom, domain }`. The plot never changes it; it calls
`onChooseChrom` / `onZoom`, and `main.js` updates the store, which redraws everything and
updates the URL. The next branch adds `selection` and `sample` the same way.

**Transitions.** Everything is placed in *genome* coordinates, so "open chr7" just means
moving the visible window from `[0, 3.1 Gb)` to chr7's range. `d3.transition().tween()`
calls our draw function each animation frame with `t` going 0 → 1:

- `d3.interpolateZoom` gives the in-between windows. It's the smooth "zoom out a little,
  pan, zoom in" path that map apps use, and it also suggests a duration.
- `d3.interpolateNumber` moves the y-limit, and the blend between two callers' profiles.
- `d3.easeCubicInOut` starts slow and settles gently.

The chromosome names and bands fade out, and the Mb axis fades in, according to how much
of the window one chromosome fills, so this works in both directions with no special
cases. Scroll-zoom and drag-pan are **not** animated, because they should follow your hand
immediately. If your OS asks for reduced motion, nothing animates.

**d3.zoom** keeps a transform (scale `k`, shift `x`). `transform.rescaleX(baseX)` gives
the zoomed scale, and its domain is the visible window. Going the other way, from a window
to a transform, is the small formula in `setUpZoom`.

---

## 4. Check your understanding

1. Why does `findRow(cols, 40)` in the worked example return the row for `[40, 50)`, not `[25, 40)`?
2. What would the genome view look like if `profile.js` averaged each pixel instead of taking the max?
3. Why does `main.js` use `"replace"` for zoom changes but `"push"` for opening a chromosome?
4. Where does the gain colour come from? Follow it from CSS to the `<path>`.
5. Why does the caller morph blend **fractions** rather than counts?
6. Why can't the plot call `store.set` directly? What would go wrong if it kept its own copy of `chrom`?

---

## 5. Small exercises

- **Easy:** change `HEIGHT` in `recurrence-plot.js` and the gain/loss colours in `index.html`.
- **Easy:** in `make_demo.py`, plant a 5p gain in 30% of samples and regenerate.
- **Medium:** show the interval's length (in kb or Mb) in the tooltip.
- **Medium:** add a "Copy link" button that copies `location.href`.
- **Easy:** try `d3.easeElasticOut` or `d3.easeLinear` in `transitionTo` and see how it feels; change `DURATION_MAX`.
- **Stretch:** add a thin chromosome ideogram strip above the chromosome view
  (the next branch uses this strip for brushing).

---

## 6. Known limitations → next

| Limitation | Where it's addressed |
|---|---|
| Clicking in chromosome view does nothing yet | `web/cn-portal-linked`: click = choose a position → list the samples |
| No sample panels, no log2 evidence | `web/cn-portal-linked` |
| Demo counts come from `make_demo.py`, not the tested engine | `cn/exact-recurrence`, `cn/portal-bundle` |
| No arm / cytoband labels | later (`cn/cytobands`) |

---

## 7. Merge it

```bash
git switch main
git merge --no-ff cn/records              # first, if you haven't already
git merge --no-ff web/cn-portal-genome
git branch -d cn/records web/cn-portal-genome
```

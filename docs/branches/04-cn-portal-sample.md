# Branch review: `web/cn-portal-sample`

> **What it adds:** the evidence behind a call. In the samples list, **click a row** and
> a third panel shows that sample's **log2 bins** (dots) and **segments** (lines) on the
> same x-axis as the two panels above. **↑ / ↓** move through the list while the zoom and
> the selected peak stay where they are.
>
> Built on `web/cn-portal-select` (← `web/cn-portal-genome` ← `cn/records`). Merge those first.

---

## 1. Look at it first (3 minutes)

```bash
git switch web/cn-portal-sample
python3 web/cn-portal/demo/make_demo.py      # makes the log2 files (chr7, ~40 MB, gitignored)
python3 -m http.server 8000 --directory web
```

Open the 7q example with a sample already chosen:
http://localhost:8000/cn-portal/#caller=cnvkit&chr=chr7&sel=loss@140240213&s=S075

- **S075** has a loss from 120.6 to 140.8 Mb. The blue shading is its call, the dots
  inside it sit near −0.8, and the line is the segment level.
- Press **↓** a few times. The highlighted row moves down the list and each new sample's
  segment lines **glide from the old sample's level to the new one**, so you can see what
  changed. Compare a high-purity sample (deep loss) with a low-purity one (shallow).
- **Scroll over the log2 panel** to zoom. All three panels move together.
- **Hover** the dots to see the bin value, the segment, and the call at that spot.
- Look for **▲ / ▼ triangles** at the top or bottom edge. Those are bins off the fixed
  −2…+2 scale. Most are the odd outlier bin the demo adds on purpose, as real data has.
- **Switch caller to DRAGEN.** The same sample is asked of DRAGEN's files: different
  noise, sometimes different calls.
- **Esc** steps back one level: sample → selection → whole genome.
- Open chr9 and pick a sample. The page explains that the demo has no log2 for chr9
  and gives the command to make it (`--bins chr9`).

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/demo/make_demo.py` §3b | ⭐ How bins and segments come from calls + purity + noise |
| 2 | `web/cn-portal/js/data.js` §7 | `loadSample` (missing = `null`, not an error), `levelAt`, `nearestBin`, `neighbourSample` |
| 3 | `web/cn-portal/js/log2-panel.js` | ⭐ Canvas dots under an SVG; fixed y; the segment "glide" and the dot cross-fade |
| 4 | `web/cn-portal/js/samples-panel.js` | Row click (`onPick`), the chosen-row highlight (`setChosen`) |
| 5 | `web/cn-portal/js/main.js` §2i + keyboard | Loading, prefetching the next samples, ↑/↓ with `"replace"` |
| 6 | `web/cn-portal/js/state.js` | `sample` in the state and `&s=S075` in the URL |
| 7 | `web/cn-portal/test/cn-portal.test.mjs` (bottom) | The new tests, including "evidence agrees with the calls" |

Run the tests: `node --test web/cn-portal/test/` (18 pass; the last one is skipped until
`make_demo.py` has made the log2 files).

---

## 3. Concepts worth understanding

**What a log2 ratio is.** A caller counts reads in bins and divides by what a normal
sample would have. log2 of that is 0 for normal, −1 for half (one copy of two lost in
every cell), and +0.58 for 3 copies of 2. Segments are the caller's best guess at
stretches with one level.

**Purity shrinks the signal.** A tumour that's 40% of the cells shows only 40% of the
change: one lost copy reads about −0.3, not −1. `log2_ratio()` in `make_demo.py` is that
formula. This is why the fixed y-scale matters. Auto-scaling each sample would make a
shallow loss look as deep as a clonal one.

**Canvas for many things, SVG for few.** Thousands of dots → one `<canvas>`, repainted
each frame. A dozen segment lines → SVG, so D3 can transition them. The two are stacked,
same size, same x-scale.

**Animating a canvas.** D3 transitions animate SVG attributes. A canvas has none, so we
use `d3.timer`, which calls us every frame with the elapsed time, and repaint with the
old dots fading out and the new ones fading in.

**`"push"` vs `"replace"` again.** Clicking a row adds a Back step. Flicking through 30
samples with ↓ only updates the address, so one Back press returns you to where you
were before you started browsing.

**A test that found a demo bug.** The first version simply added up overlapping calls.
A whole-chr7 gain (+1) plus a focal 7q loss (−1) gave a flat profile under a "loss" call,
which made no sense. The test "every 7q-loss sample has a negative segment there" caught
it. Now the shortest call sets the direction in an overlap (see `sample_profile`).

**A fix in the samples panel, found while testing.** After a caller switch, rows that
were fading out looked up their bars in the *new* caller's calls, which produced NaN
widths in the console. Each bar now carries its own start and end.

---

## 4. Check your understanding

1. Why does the page return `null` (not throw) when a sample's file is missing?
2. A sample has purity 0.5 and loses one copy. Roughly what log2 do you expect?
3. Why is the y-axis fixed instead of fitted to each sample?
4. Why is ↓ a `"replace"` but clicking a row a `"push"`?
5. In `paintSample`, why do we only loop over bins inside `x.domain()`?

---

## 5. Small exercises

- **Easy:** change `Y_LIMIT` to 3 and see how the triangles and the depth of losses change.
- **Easy:** colour the dots grey everywhere, and decide whether the shading alone is enough.
- **Medium:** add horizontal guide lines at the expected levels for 1 and 3 copies at
  this sample's purity (the header already knows the purity).
- **Medium:** make `Home` / `End` jump to the first and last sample.
- **Stretch:** show two samples at once, the chosen one in ink and the previous one faint.

---

## 6. Known limitations → next

| Limitation | Where |
|---|---|
| Evidence comes from the demo generator, not real CNVkit `.cnr` / `.cns` files | `cn/cnvkit-reader`, `cn/portal-bundle` |
| One JSON file per caller × chromosome × sample is large; real data may need a binary or summarised format | `cn/portal-bundle` (decide with real file sizes) |
| No chrX/chrY expectations by sex in the evidence panel (the demo cohort has no sex) | `cn/portal-bundle` |
| No overview strip / brush for the window | a small branch of its own |

---

## 7. Merge it

```bash
git switch main
git merge --no-ff cn/records
git merge --no-ff web/cn-portal-genome
git merge --no-ff web/cn-portal-select
git merge --no-ff web/cn-portal-sample
```

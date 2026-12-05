# Branch review: `web/cn-portal-select`

> **What it adds:** the link from a recurrence peak to the samples behind it. In a
> chromosome view, **click a gain or a loss** and a panel underneath lists **exactly**
> those samples, one row each, showing how far each sample's call extends. Both panels
> share one x-axis: zoom or pan either one and the other follows.
>
> Built on `web/cn-portal-genome` (which is built on `cn/records`). Merge those first.

---

## 1. Look at it first (3 minutes)

```bash
git switch web/cn-portal-select
python3 -m http.server 8000 --directory web
```

Open the 7q example straight from a link:
http://localhost:8000/cn-portal/#caller=cnvkit&chr=chr7&x=0.000-159.346&sel=loss@140240213

- The header reads **"89/494 samples reported a loss at chr7:140,240,213"**. 89 is the
  height of the step you clicked, and the panel has exactly 89 rows.
- Rows are sorted by breakpoint. The tight 7q focal losses line up as a column, and the
  broad ones form a **staircase**.
- **Scroll over the samples panel** and both panels zoom. Drag either one to pan.
- **Click elsewhere**, e.g. the broad loss near 125 Mb. Samples in both lists slide to
  their new rows, new ones fade in, and dropped ones fade out.
- **Hover a row** to see that sample's calls: which one covers the selection, its other
  losses, and any filtered calls.
- **Switch caller** and the same question is asked of DRAGEN's calls (its own N).
- **Esc** clears the selection; a second Esc goes back to the genome. **Back** brings the
  selection back. The selection is in the URL, so a link asks exactly the same question.

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/js/data.js` §6 | ⭐ `isCounted` (the counting rule) and `membersAt` (the sample list) |
| 2 | `web/cn-portal/test/cn-portal.test.mjs` (bottom) | ⭐ The guarantee: plotted count == list length at **every** step in the demo |
| 3 | `web/cn-portal/js/state.js` | `selection: { pos, direction }` and `sel=loss@140240213` |
| 4 | `web/cn-portal/js/recurrence-plot.js` §8 | Click → direction from the y position, then **snap** to the drawn step |
| 5 | `web/cn-portal/js/recurrence-plot.js` §6g, §10 | Selection marks; `onFrame` + `addZoomTarget` (how panels link) |
| 6 | `web/cn-portal/js/samples-panel.js` | Data join **by sample id** with enter/update/exit transitions |
| 7 | `web/cn-portal/js/main.js` §2h | Loading calls, comparing the two counts, the header |
| – | `web/cn-portal/demo/make_demo.py` | `write_calls`: one calls file per chromosome |

Run the tests: `node --test web/cn-portal/test/`

---

## 3. Concepts worth understanding

**Two independent answers that must agree.** The plotted count comes from the recurrence
file (union + sweep). The list comes from scanning the original calls (`membersAt`). They
are computed separately on purpose. The tests compare them at both ends of every step in
the demo (over 10,000 checks), and the page compares them on every click. If they ever
disagree you get a red message, not a quietly wrong list.

**Why a step, not a pixel.** Every boundary is kept when counting, so the same samples
cover a whole step. The plot outlines the step you clicked, and the header says "the same
89 cover 140.2–140.6 Mb".

**Click vs. drag.** `d3.zoom().clickDistance(3)`: if the pointer moves 3 px or more it's a
pan, and D3 swallows the click. Otherwise it's a click, which selects.

**Snapping.** At whole-chromosome zoom one pixel spans ~200 kb. The click selects inside
the highest step drawn in that pixel, the same step the tooltip reports. What you see is
what you get, even for a one-pixel-wide peak.

**Linked panels without shared state bugs.** The plot calls `onFrame({ x })` every time it
draws, including during animations, and the samples panel positions its bars with that
same `x`. Scrolling over the panel goes to the same `d3.zoom` behaviour as the plot
(`addZoomTarget`), so there is one zoom, one window and one x-axis.

**Keyed joins + transitions.** `.data(members, m => m.sample_id)` matches rows by sample,
not by position. The `.join(enter, update, exit)` form gives each group its own
animation.

---

## 4. Check your understanding

1. Sample A has two overlapping losses covering the selected position. How many rows does it get, and where is that decided?
2. Why does the test check `cols.end[i] - 1` and not `cols.end[i]`?
3. Why doesn't a new selection animate the plot, while a new caller does?
4. What would go wrong if the samples panel kept its own x-scale and updated it from `state.domain`?
5. Why is the filtered call drawn at all, if it isn't counted?

---

## 5. Small exercises

- **Easy:** change the row colours for filtered calls (`rect.call.filtered` in `index.html`).
- **Easy:** make `ROW_MAX` bigger so small selections get taller rows with labels.
- **Medium:** add a "Sort by: start / length / sample" toggle above the panel.
- **Medium:** show the sample's *opposite*-direction calls in grey, behind the bars.
- **Stretch:** a "Download sample list (TSV)" button.

---

## 6. Known limitations → next

| Limitation | Where |
|---|---|
| Clicking a row doesn't open the sample's log2 evidence yet | `web/cn-portal-sample` (next) |
| No brushing overview strip (zoom is wheel/drag only) | `web/cn-portal-sample` or a small branch of its own |
| Calls come from the demo generator, not the engine | `cn/exact-recurrence`, `cn/portal-bundle` |

---

## 7. Merge it

```bash
git switch main
git merge --no-ff cn/records
git merge --no-ff web/cn-portal-genome
git merge --no-ff web/cn-portal-select
```

# Branch review: `web/cn-portal-window`

> **What it changes:** the samples panel is driven by the **zoom**, not by a click.
> It lists every sample with a counted gain or loss **anywhere in the window you're
> looking at**, and the list updates as you zoom or move on the chromosome track.
> Clicking inside the cohort plot no longer does anything: in the genome view you open
> a chromosome by clicking its name on the x-axis.
>
> Built on `web/cn-portal-readout`.

---

## 1. Look at it (2 minutes)

```bash
git switch web/cn-portal-window
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/cn-portal/#caller=cnvkit&chr=chr7&x=137.000-143.500

- The header reads **"156/494 samples have a call in chr7:137.0–143.5 Mb: 91 with a
  loss (at most 89 at one position), 82 with a gain…"**. Losses are listed above gains;
  each row shows where that sample's segments start and end.
- **Drag across 140–141 Mb on the track.** The plot zooms, the rows rescale with it, and
  the list narrows to the samples with calls there.
- **Slide the overview box**: the plot scrolls with your hand, and the list updates
  when you let go. **Drag its edges, or draw a new range**: nothing moves until you let
  go, then the plot zooms to the exact bounds.
- **Both / Losses / Gains** filters the list (it's in the URL as `show=loss`).
- **Hover a row**: that sample's calls on the chromosome (where, length, in view or
  filtered) appear in a fixed table to the right of the panel, like the cohort plot's.
  Each section of the page is its own two-column grid with the same columns, so all
  panels stay the same width.
- Clicking a row still opens that sample's log2 evidence; ↑/↓ still move through the
  list, and Esc closes it.
- **Hover the log2 plot** at the bottom: the nearest bin gets a ring, and its value, the
  segment around it and the caller's call there appear in a fixed table to the right
  (it says "off the scale" for bins past ±2). Every panel now uses a side table instead
  of a floating tooltip.
- **Grab the samples rows or the log2 plot and drag sideways**: every panel moves along
  the chromosome with you (the same live scroll as the overview box), and the list
  updates when you let go. A short press is still a click, so clicking a row still opens
  that sample.
- **Whole genome: click a chromosome's name on the x-axis** (e.g. "5") to open it. The
  name under the pointer turns bold. An invisible strip covers the names, so even the
  small chromosomes whose labels are skipped can be clicked.
- **The View dropdown is gone**: the x-axis names do its job. From the keyboard, the
  rows of "Show as a table" still open a chromosome with Enter.
- **Hover any panel** (plot, track, samples or log2): the same dashed vertical line
  marks that position in all four, so you can read straight down the page.
- **Click the "?"** in the top-right corner of any panel: a pop-up explains how to read
  that plot (Esc, Close or a click outside dismisses it, without stepping back). The
  sentences that used to sit on the page moved in there; the headers keep only a legend.

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/js/data.js` | ⭐ `membersInWindow`: overlap with a half-open window, losses before gains |
| 2 | `web/cn-portal/js/main.js` §2h | When the list is recomputed (when the window changes), and the count check |
| 3 | `web/cn-portal/js/samples-panel.js` | Rows can now hold both directions; no pin |
| 3b | `web/cn-portal/js/log2-panel.js` | Hover writes the side table (`showIdleReadout` when the pointer leaves) |
| 3d | `web/cn-portal/js/drag-pan.js` | ⭐ Drag-to-move for the lower panels: click vs. drag, "move" then "end" |
| 3e | `web/cn-portal/js/track-layout.js` §5 | `shiftWindow`: slide without changing the width, stop at the ends |
| 3f | `web/cn-portal/js/hover-guide.js` | One hover position (genome bp) shared by every panel through `onHover` → `showGuide` |
| 3c | `web/cn-portal/index.html` | The help pop-ups: plain HTML with the `popover` attribute, so no JS opens or closes them |
| 4 | `web/cn-portal/js/recurrence-plot.js` §8 | Click only opens a chromosome; the selection drawing is gone |
| 5 | `web/cn-portal/js/state.js` | `selection` replaced by `show: "both" \| "gain" \| "loss"` |
| 6 | `web/cn-portal/test/cn-portal.test.mjs` | `membersInWindow` tests, and the demo-wide check (below) |

Run the tests: `node --test web/cn-portal/test/` (25 pass).

---

## 3. Concepts worth understanding

**Overlap with a half-open window.** A call `[start, end)` overlaps a window `[lo, hi)`
when `start < hi` and `end > lo`. A call that starts exactly at `hi`, or ends exactly at
`lo`, only *touches* it, and is not listed.

**Union vs. peak.** The plot's height at one position counts the samples covering *that
position*. The list counts samples with a call *anywhere* in the window. So the list is
always at least the plot's highest step in the window: "91 with a loss (at most 89 at
one position)" means two more samples have a loss in view that doesn't reach the peak.
The page checks this every time, and would show an error if the plot ever exceeded the
list.

**The old guarantee still holds.** Shrink the window to one base pair and the two
numbers must be *equal*. The demo-wide test now checks that for both functions, at both
ends of every recurrence step (over 10,000 checks per caller).

**Zoom on release, scroll live.** Both rows of the track use `d3.brushX`. A zoom (a new
range, or an edge dragged) acts only on the brush's `"end"` event, so it lands on
exactly the bounds you drew. Sliding the overview box is a scroll: `event.mode` is
`"drag"`, and the `"brush"` event fires on every movement, so the plot follows live
(`"replace"`: no animation, no Back step per pixel). The samples list waits for the
slide to end, so rows don't reshuffle under your hand.

---

## 4. Check your understanding

1. A loss call is `[100, 200)`. Is it listed for the window `[200, 300)`? For `[199, 300)`?
2. Why can "with a loss" be larger than "at most N at one position", but never smaller?
3. Why does a zoom wait for the brush's `"end"` event, while a slide uses `"brush"`?
4. The keyboard handler returns early when a `.help:popover-open` exists. What would Esc do without that line?

---

## 5. Small exercises

- **Medium:** show the selected direction only in the plot too (fade the other area when
  `show` is `loss` or `gain`).
- **Stretch:** sort rows by segment length instead of start, with a toggle.

---

## 6. Merge it

After `web/cn-portal-readout`:

```bash
git switch main
git merge --no-ff web/cn-portal-window
```

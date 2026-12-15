# Branch review: `web/cn-portal-window`

> **What it changes:** the page stops being "click to select" and becomes "look at a
> window". Everything below the cohort plot follows the window you're viewing:
>
> 1. **The samples list follows the zoom.** It lists every sample with a counted gain or
>    loss *anywhere in the visible window*, and updates as you zoom or move.
> 2. **Zoom on release, scroll live.** Drawing a range zooms when you let go; sliding
>    the overview box (or dragging the lower panels sideways) moves the page with you.
> 3. **Hover values sit in a side table**, never a floating tooltip: one beside the plot
>    and track, one beside the samples, one beside the log2 plot.
> 4. **One dashed hover line** runs through all four panels at the pointer's position.
> 5. **A "?" per panel** opens a pop-up explaining how to read it; the page itself keeps
>    only the legends.
> 6. **Chromosomes open from the x-axis names.** Clicking inside the plot does nothing,
>    and the View dropdown is gone.
>
> Built on `web/cn-portal-readout`.

---

## 1. Look at it (3 minutes)

```bash
git switch web/cn-portal-window
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/cn-portal/#caller=cnvkit&chr=chr7&x=137.000-143.500

**The samples list follows the window**
- The header reads **"156/494 samples have a call in chr7:137.0–143.5 Mb: 91 with a
  loss (at most 89 at one position), 82 with a gain…"**. Losses are listed above gains.
- **Drag across 140–141 Mb on the track.** Nothing moves until you let go; then the plot
  zooms to exactly those bounds, and the list narrows to the samples with calls there.
- **Slide the overview box** (top row of the track): the plot scrolls with your hand, and
  the list updates when you let go.
- **Grab the samples rows or the log2 plot and drag sideways**: the same live scroll. A
  short press is still a click, so clicking a row still opens that sample.
- **Both / Losses / Gains** filters the list (it's in the URL as `show=loss`).

**Hover**
- **Hover anything**: a dashed line marks that position in all four panels, and the
  panel you're over fills its side table:
  - the plot → gain and loss at that position
  - the track → the gene (name, where, length, exons, strand, ID) or the cytoband
  - a sample row → that sample's calls on the chromosome
  - the log2 plot → the nearest bin, its segment and the call there
- Each section of the page is its own two-column grid with the same columns, so all
  panels stay the same width and share one x-axis.

**Navigation and help**
- **Whole genome** (← Whole genome): click a chromosome's **name** on the x-axis (e.g.
  "5") to open it. The name under the pointer turns bold. From the keyboard, the rows of
  "Show as a table" open a chromosome with Enter.
- **Click "?"** in any panel's top-right corner. Esc, Close or a click outside dismisses
  it, without also stepping back.
- ↑/↓ move through the samples; Esc closes a sample, then returns to the genome.

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/js/data.js` | ⭐ `membersInWindow`: overlap with a half-open window, losses before gains |
| 2 | `web/cn-portal/js/main.js` §2d–2h | How the panels are wired: `onPan`, `onHover`, and when the list is recomputed |
| 3 | `web/cn-portal/js/chrom-track.js` §2, §5 | The two brushes (zoom on `"end"`, slide on `"brush"`); hover writes the plot's side table |
| 4 | `web/cn-portal/js/drag-pan.js` | ⭐ Drag-to-move for the lower panels: click vs. drag, `"move"` then `"end"` |
| 5 | `web/cn-portal/js/track-layout.js` §4–5 | `clampWindow` and `shiftWindow`: the pure maths behind zooming and sliding |
| 6 | `web/cn-portal/js/hover-guide.js` | One hover position (genome bp) shared by every panel |
| 7 | `web/cn-portal/js/samples-panel.js`, `log2-panel.js` | Rows hold both directions; hover writes a side table |
| 8 | `web/cn-portal/js/recurrence-plot.js` §8 | Only the x-axis names open a chromosome; the readout's idle text |
| 9 | `web/cn-portal/index.html` | The three grid sections, and the help pop-ups (plain HTML, `popover` attribute) |
| 10 | `web/cn-portal/js/state.js` | `selection` replaced by `show: "both" \| "gain" \| "loss"` |
| 11 | `web/cn-portal/test/cn-portal.test.mjs` | `membersInWindow`, `shiftWindow`, `guidePx`, and the demo-wide check |

Run the tests:

```bash
node --test web/cn-portal/test/
```

26 pass. The annotation converter's tests (`python3 web/cn-portal/tools/test_make_annotation.py`) are unchanged.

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
list. Shrink the window to one base pair and the two numbers must be *equal*; the
demo-wide test checks that at both ends of every recurrence step.

**Zoom on release, scroll live.** A zoom (a new range, or an edge dragged) acts only on
the brush's `"end"` event, so it lands on exactly the bounds you drew, as one Back step
(`"push"`). A slide fires on every movement and updates the address with `"replace"`: no
animation, no Back step per pixel. The samples list waits for the slide to end, so rows
don't reshuffle under your hand.

**Panels ask; main.js decides.** No panel changes another directly. Each one reports
what happened (`onPan(window, phase)`, `onHover(bp)`, `onPick(sample)`), and `main.js`
updates the store or tells every panel (`drawWindow`, `showGuide`). That's why the
hover line and the drag work the same everywhere, from one small handler each.

**Genome bp as the shared language.** Every panel gets the same x-scale (genome bp →
px). Hover positions travel between panels as genome bp, not pixels, so a panel can
check whether the position is inside its own plot before drawing.

---

## 4. Check your understanding

1. A loss call is `[100, 200)`. Is it listed for the window `[200, 300)`? For `[199, 300)`?
2. Why can "with a loss" be larger than "at most N at one position", but never smaller?
3. Why does a zoom wait for the brush's `"end"` event, while a slide uses `"brush"`?
4. In `drag-pan.js`, what stops a click on a sample row from also panning the page?
5. The keyboard handler returns early when a `.help:popover-open` exists. What would Esc do without that line?
6. The track and the plot share one side table. Why does the track only restore the
   idle text if `usingReadout` is true?

---

## 5. Small exercises

- **Medium:** show the selected direction only in the plot too (fade the other area when
  `show` is `loss` or `gain`).
- **Medium:** make ←/→ pan the window by a tenth of its width (hint: `shiftWindow`).
- **Stretch:** sort rows by segment length instead of start, with a toggle.

---

## 6. Merge it

After `web/cn-portal-readout`:

```bash
git switch main
```
```bash
git merge --no-ff web/cn-portal-window
```

# Branch review: `web/cn-portal-readout`

> **What it changes:** hovering the recurrence plot no longer pops up a tooltip over the
> data. The dashed vertical line stays, and the values under it appear in a **small fixed
> table to the right of the plot**:
>
> ```
> chr7:140.25 Mb
>           %     samples   where (Mb)
> ■ Gain    17%   84/494    69.00–70.80
> ■ Loss    18%   89/494    140.19–140.62
> One pixel here spans 0.20 Mb; its highest values are shown.
> ```
>
> Small branch on top of `web/cn-portal-overview`. The track, samples and log2 panels keep
> their own tooltips for now.

---

## 1. Look at it (1 minute)

```bash
git switch web/cn-portal-readout
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/cn-portal/ and move along the plot. Only the line moves over
the data; the numbers change in the box on the right. The box stays in view as you
scroll down to the panels below. On a phone-width screen it sits above the plot.

---

## 2. Read the code

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/js/recurrence-plot.js` §7 | `showHoverAt` writes a table into `readout`; `showIdleReadout` when the pointer leaves |
| 2 | `web/cn-portal/index.html` | `.viz`: a two-column CSS grid, and `position: sticky` on the readout |

---

## 3. Concepts worth understanding

**Why the readout gets its own column.** All the panels share one x-axis, so they must be
exactly the same width. Putting them all in the left column of a grid (`.viz-main`)
keeps that true. The readout sits in the right column and can't push anything around.

**`position: sticky`** keeps the box in view while you scroll, but only inside its
column. No JavaScript is needed.

**`aria-live="polite"`** lets a screen reader announce the new values when they change,
without interrupting.

---

## 4. Small exercises

- **Easy:** change the readout width (`250px` in `.viz`) and watch every panel resize together.
- **Medium:** when a gain/loss is selected and the pointer is off the plot, show the
  selection's numbers in the readout instead of "Hover the plot".
- **Medium:** move the track's gene tooltip into the same readout.

---

## 5. Merge it

After `web/cn-portal-overview`:

```bash
git switch main
git merge --no-ff web/cn-portal-readout
```

# Branch review: `web/cn-portal-window`

> **What it changes:** the samples panel is driven by the **zoom**, not by a click.
> It lists every sample with a counted gain or loss **anywhere in the window you're
> looking at**, and the list updates as you zoom or move on the chromosome track.
> Clicking the cohort plot in a chromosome view no longer selects anything (in the
> genome view it still opens a chromosome).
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
- **Drag the overview box.** The bars move with your hand, and the list updates once
  you pause.
- **Both / Losses / Gains** filters the list (it's in the URL as `show=loss`).
- Clicking a row still opens that sample's log2 evidence; ↑/↓ still move through the
  list, and Esc closes it.

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/js/data.js` | ⭐ `membersInWindow`: overlap with a half-open window, losses before gains |
| 2 | `web/cn-portal/js/main.js` §2h | When the list is recomputed (jumps now, overview drags after `SETTLE_MS`), and the count check |
| 3 | `web/cn-portal/js/samples-panel.js` | Rows can now hold both directions; no pin |
| 4 | `web/cn-portal/js/recurrence-plot.js` §8 | Click only opens a chromosome; the selection drawing is gone |
| 5 | `web/cn-portal/js/state.js` | `selection` replaced by `show: "both" \| "gain" \| "loss"` |
| 6 | `web/cn-portal/test/cn-portal.test.mjs` | `membersInWindow` tests, and the demo-wide check (below) |

Run the tests: `node --test web/cn-portal/test/` (24 pass).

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

**Debouncing.** Dragging the overview box changes the window many times a second.
Rebuilding the list on every step would make rows jump about. Instead we wait until
there's been no change for 150 ms (`SETTLE_MS`). Every other change redraws at once.

---

## 4. Check your understanding

1. A loss call is `[100, 200)`. Is it listed for the window `[200, 300)`? For `[199, 300)`?
2. Why can "with a loss" be larger than "at most N at one position", but never smaller?
3. Why does dragging a range on the track update the list straight away, but dragging
   the overview box waits?

---

## 5. Small exercises

- **Easy:** change `SETTLE_MS` to 0 and to 500 and drag the overview box. Which feels better?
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

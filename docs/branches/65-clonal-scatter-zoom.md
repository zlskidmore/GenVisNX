# Branch review: the CCF scatter, bigger, exact, and zoomable

> **What it adds:** the Clonal page's "Every mutation" scatter is now **square and bigger** (up to 680 px),
> **each dot sits at its exact CCF** (it used to snap to a 1% grid, so it looked like a heatmap), and you
> can **drag a box to zoom in**. Committed on `web/sv-selection`, after the SV selection work (guide 64),
> like the two clonal hover fixes before it.

## 1. Try it

Open `clonal/?study=demo` and pick **P369**:

1. The scatter fills the column and is square, so the dashed diagonal is at 45°.
2. **Drag a box** around the cloud near the bottom left. It zooms in, and the ticks gain a decimal (8.0%,
   10.0%…). Drag again to zoom further.
3. **Double-click**, or press **Reset zoom** (top left), to see all of it.
4. Hover a dot. The line under the plot gives its CCFs to 0.1% ("S470 84.4%").
5. Pick **P404** (20,002 mutations) and zoom: it should feel instant (about 10 ms on the demo).
6. Pick **P029** (one sample): drag across the strips. Only CCF zooms; the strips stay.

**Your own data needs one re-run** of `genvisnx-clonal` (same command as before). Until then the page
still reads your old files, says under the plot that they're whole percents only, and the grid stays.

**Follow-ups in the same commit series:**
- **The scatter has its own section**, under the renamed **Clonal evolution** section (was "One subject
  over time"). Hovering a dot still lights its clone up in the tree and fish, but **no longer fills the
  readout table**. The table grew as you swept across the dots and made the page jump. The table now
  answers hovers in the tree and fish only (`subject-view.js`: `pick` vs `highlight`).
- **The dots morph when you change samples** (Across or Up): each dot slides from its CCFs in the old
  pair to its CCFs in the new one (about 0.9 s), so you can watch each clone move as a group. Choosing
  for one axis the sample the other shows swaps them, and the dots mirror across the diagonal. A subject
  with three or more samples is where this pays off; the demo's subjects have two, so try the swap.
- **What a CCF is a share of, said correctly.** The fish plot said its heights were shares of cancer cells.
  That's only true when PyClone-VI was given purity (`tumour_content`). Without it, purity is taken as 1,
  and the CCF is a share of **all cells sampled**, normal ones included. That's why the founder's height
  rises and falls with tumour burden. `genvisnx-clonal` now records which, per subject
  (`manifest.json` → `ccf.purity`), and the headline, note and help are worded by it (`ccfBasis` in
  `clonal-data.js`). Until you re-run `genvisnx-clonal`, your data's manifest has no such record, and the
  note says it can't tell which.
- **Click a clone to lock it.** Click a clone in the tree or fish and it stays picked out in the tree, the
  fish, the scatter and the readout, through zooms and new samples. Hovering another clone shows it only
  while the pointer is there. While locked, scatter hover only finds that clone's dots, so the faded ones
  can't get in the way. Click **root** (now clickable, and underlined while something is locked), or the
  locked clone again, to unlock. A new subject starts unlocked.
- **Fades instead of snaps.** Picking out or locking a clone fades the others over about a fifth of a
  second, in the tree, the fish and the scatter alike. The readout fades as it switches clones. A new
  subject's tree, fish and scatter fade in. If your computer is set to reduce motion, all of these
  switch at once.
- **A clone panel beside the scatter** (a trial: one commit, easy to revert). One row per clone: how many
  mutations, and in each sample the middle CCF with the range its middle half spans (25th to 75th
  percentile, as R's `quantile()` does). A narrow range means the clone holds together. Rows work like
  the tree: hover picks a clone out, click locks it, click again unlocks. The hovered dot's line now sits
  at the top of the panel. On a narrow screen the panel drops below the plot. The numbers come from
  `cloneSummary` in `ccf-data.js` (tested); the panel is `clone-panel.js`.
- **The zoom glides** (about half a second) instead of jumping. If your computer is set to reduce motion,
  or the tab is hidden, it still jumps.

## 2. Was it a real scatter? (the question that started this)

**The axes were always continuous** (`d3.scaleLinear`), but **the data wasn't**: format 1 stored each CCF
as one byte, `round(ccf × 100)`. A CCF could only be 0%, 1%, … 100%, so every dot sat on a 101 × 101
grid, and many dots landed exactly on top of each other. Square dots on a grid look like a heatmap. Zooming
would only have made the grid bigger, so the fix had to come first.

**Format 2** stores `round(ccf × 10,000)` in **two bytes** (0.01% steps). That's far finer than any CCF
from real read counts, and the file is still small (50,000 mutations × 2 samples = 200 kB).

**Lines of dots you may still see are real.** At low CCF a mutation has only a few reads, so its share
can only take a few values (1 read of 60, 2 of 60…). Dots piled on the 100% edge are mutations whose
CCF came out above 1 and was capped (guide 63, limitations).

## 3. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/clonal_bundle.py` §5b | `CCF_FORMAT = 2`, `ccf_units`, `struct.pack("<…H")` |
| 2 | `web/clonal/js/ccf-data.js` §1 | `FORMATS`, `parseCcf`: both formats → fractions, NaN for none |
| 3 | `web/clonal/js/ccf-scatter.js` | `update` → `layout` (the size, the scales' domains); then "The pointer" section |
| 4 | `web/clonal/js/subject-section.js` | `hasCcf`, the note, the caption's 0.1% |
| 5 | `web/clonal/demo/make_demo.py` §6 | the demo writes format 2 too (its data is unchanged, same seed) |

## 4. Concepts

**Bytes, and which byte comes first.** One byte holds 0–255; two bytes hold 0–65,535. A two-byte
number can be written small-byte-first ("little-endian") or big-byte-first. The engine says which
(`"<H"` in Python's `struct`), and the page reads it the same way (`DataView.getUint16(at, true)`).
That way it never depends on the machine.

**Decode once, then keep it.** `parseCcf` now hands the page plain fractions (`0.8437`), whatever the
file's format, so the scatter doesn't care how they were stored. Each sample is decoded the first time
it's asked for and kept in a `Map`. Missing CCFs are `NaN`, and `hasCcf(v)` is R's `!is.na(v)`.

**Zoom = new domains, same drawing.** A scale maps data to pixels: `domain([0, 1]) → range([58, 662])`.
Zooming only changes the domain, e.g. `[0.05, 0.37]`, then `layout()` redraws everything from it. Dots
outside the domain are left out, and the hover index is rebuilt from what's left. In R terms it's
`coord_cartesian(xlim = …, ylim = …)`, recomputed on every drag.

**Pixels back to data: `scale.invert`.** The drag box is in pixels; `sx.invert(px)` turns its corners
back into CCFs. `MIN_SPAN` stops a tiny drag from zooming in to nothing.

**A glide is many layouts.** `d3.interpolate(from, to)` gives a function of t, 0 → 1, that blends the
old domain into the new one; `d3.easeCubicInOut` makes it start and stop gently; `d3.timer` calls back once
per screen refresh. Each frame calls `layout()` with the in-between domains. Only the last frame builds the
hover index, which is the slow part at 20,000 dots.

**A morph is the same trick on the data.** Instead of blending domains, `blendCcfs` blends each dot's
CCFs: `old + (new − old) × t`, R's vectorised arithmetic written as a loop. A dot with no reads in the
new pair has nowhere to go, so it drops out; one with none in the old pair waits at its new place. It
only morphs within one subject; a new subject is drawn afresh.

**Two ways to fade.** The tree, fish and gene labels are SVG, so CSS fades them: one `transition:
opacity` line, timed by a `--fade` variable. The scatter's small dots are painted on a canvas, which CSS
can't reach, so `ccf-scatter.js` gives each clone a strength (how solid its dots are). When the pick
changes, it slides every clone from its strength now to its new one, repainting each frame. Starting
from "now" means sweeping fast across the tree never jumps.

**Square on purpose.** Both axes are the same quantity, so 10% across should be as long as 10% up.
Otherwise the diagonal isn't at 45°, and a clone that moved the same amount in each sample looks lopsided.

## 5. Check your understanding

1. Before this change, how many different places could a dot be drawn in a two-sample scatter?
2. Why couldn't the page just add random jitter to hide the grid?
3. Zoom in on P369, then hover a clone in the tree. Does the zoom stay? Which function keeps it?
4. You're zoomed in and pick another sample. Why does the view widen back to all of it during the morph?
5. A clone is locked and you hover another band, then move off. Why does the picture go back to the
   locked clone and not to "nothing"? (Look for `clone ?? locked`.)

## 6. Exercises (optional)

- Put the zoom in the address (`#zoom=0.05-0.37,0.01-0.18`) so a zoomed view can be shared. Where would
  you read it, and where write it?
- Make the dots 4 px when fewer than 500 are in view.

## 7. Known limitations

- **The zoom isn't in the address**, so Back doesn't undo it and a link doesn't keep it. Changing the
  subject or either sample starts zoomed out.
- The Reset zoom button sits over the plot's top-left corner and can hide a dot there.
- Real data keeps the 1% grid until `genvisnx-clonal` is run again.

## 8. Merge

These commits are on `web/sv-selection`, so merging that branch brings them (guide 64 §7).

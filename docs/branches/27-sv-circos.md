# Branch review: `sv/circos`

> **What it adds:** a **Structural variants** page. The genome is drawn as a circle, and
> each SV is a curve between its two breakpoints:
>
> ```
>                  1
>             X  ╭───╮  2          each chromosome an arc, with its cytobands
>           22 ╭╯ ╲ ╱ ╰╮ 3         translocations dive through the middle;
>          21 │ ───╳─── │ 4       events within one chromosome are shallow
>             ╰╮     ╭╯           loops just inside the ring
>               ╰───╯
> ```
>
> - **Colour** is the kind of event (translocation, deletion, duplication, inversion).
>   Deletions are blue and duplications red, like CN loss and gain everywhere else.
>   **Width** grows with how many samples share that exact event.
> - **Hover a curve** and the side panel shows it: both breakpoints (with CIPOS), the
>   **genes** at each end, the **fusion name** with the 5′ partner first (BCR–ABL1), how
>   the ends are joined, and every carrier with its **split reads** (span the junction)
>   and **read pairs** (encompass it). **Click** to keep it in the panel.
> - **Click a chromosome** and its arc **unrolls** into a straight line. Events within
>   it hang below as **dotted** arcs. Translocations become solid stems above, labelled
>   with the partner chromosome. Escape, the dropdown, or clicking it again rolls it back.
> - The cohort filter, the pinned filter strip and the banner work as on every page.
>
> Built on `docs/readme`.

---

## 1. Look at it (5 minutes)

The demo VCF isn't committed (`*.vcf` is git-ignored). Make it, then serve:

```bash
git switch sv/circos
python3 web/sv/demo/make_demo.py
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/sv/ (Cmd-Shift-R).

1. The headline says the most common translocation joins **chr9 and chr22**. The thick
   aqua curve from 9 to 22 is it. Hover it: the panel says **BCR–ABL1**, 8 samples, and
   lists each one's split reads and read pairs.
2. Click **chr9** on the ring and watch it unroll. Below the line, a stack of dotted
   arcs sits at ~22 Mb: the **CDKN2A** deletions. Each one is a different size, so this
   is recurrence by *place*, not by one shared record. Above the line, the tallest stem
   (labelled 22) is BCR–ABL1 again.
3. Pick **chr21** from the dropdown. chr9 rolls back up, then chr21 unrolls. The thick
   blue dotted arc is **TMPRSS2–ERG**, a ~3 Mb deletion.
4. Pick **chr3**. One sample (S001) has ~30 events packed into 60–110 Mb: a
   **chromothripsis** pattern. Hover a few. They all name the same sample.
5. Go to the Cohort page, keep **Subtype A** only, and come back. chr9–chr22 is now in
   28% of samples (vs 16% overall). Try Subtype B and chr21.
6. Hover a thin curve with "none; 231 kb downstream of …" in its Genes row. That
   breakpoint is between genes, and the panel says which gene is nearest.

Tests: `node --test web/` (154) and `cd engine && uv run pytest tests/test_cohort.py` (31).

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/sv/demo/make_demo.py` | §5: the four BND ALT shapes. §6: one event becomes one or **two** records. What `PR` and `SR` mean |
| 2 | `web/sv/js/sv-vcf.js` | §3: skipping the mate. §4: reading `N[chr9:100[` into a partner and a join. §5: who carries it |
| 3 | `web/sv/js/sv-data.js` | §2: narrowing to the cohort keeps only in-cohort carriers. §4: `fusionName`, the most intricate rule here |
| 4 | `web/sv/js/circos-geometry.js` | §3 `unroller`: one function for the circle, the line, and every frame between. §4: the Bézier control point |
| 5 | `web/sv/js/circos-plot.js` | §4 `frame()`: everything is recomputed from `t`. §5: roll up, then unroll. §7: `linkOpacity` |
| 6 | `web/sv/js/breakpoint-genes.js` | One-based vs zero-based, and "upstream" depending on strand |
| 7 | `web/sv/js/sv-panel.js` | Plain DOM. Hovered vs pinned |
| 8 | `web/sv/js/main.js` §5c | Gene lookups cached per event, and redrawn only if the panel still shows it |
| 9 | `engine/genvisnx/cohort.py` | One new line in `MODULES`. That's all it takes for the sidebar and Cohort page to know |

---

## 3. Concepts

**One event, two breakpoints.** Every SV joins two places. A deletion, duplication or
inversion is one VCF record (`POS` and `INFO/END`). A translocation is **two** records,
one written from each side, that name each other in `INFO/MATEID`. The parser keeps the
first record it meets and skips its mate. In R terms, it's `distinct()` on an unordered
pair of IDs.

**Reading a BND ALT.** `N[chr9:130854000[` packs two facts. The text inside the brackets
is the partner's position. The arrangement says which ends meet. Whether `N` comes first
says which end of *this* side; which way the brackets point says which end of the
partner. The four shapes are named `3to5`, `5to3`, `3to3` and `5to5`, like Manta's
`INFO/CT`. The table is at the top of `sv-vcf.js` §4.

**Spanning vs encompassing reads.** These are your words, and they match Manta's two
support fields:
- `FORMAT/SR`: **split** reads. One read crosses the junction itself, so it **spans** it.
- `FORMAT/PR`: read **pairs**. Each mate lands on a different side, so the pair
  **encompasses** the junction.

Both come as `ref,alt`. The panel shows `alt /ref`, so you can see the variant fraction.
Careful: fusion callers (STAR-Fusion, Arriba) use "spanning" for the *pairs*. The panel
says "Split" and "Pairs" so it can't be misread.

**Unrolling is one formula.** An arc of curvature κ (1/radius) and length L, walked
from its middle, puts a point at `sin(κs)/κ` along and `(1 − cos κs)/κ` across. As κ → 0
that becomes `s` and `0`: a straight line. So "unroll" means sliding three numbers in
straight lines from their circle values to their line values: the length, the curvature
and the middle's position and angle. Each frame is a real arc, which is why it reads as
the ring opening up. The tests check that t = 0 is *exactly* the circle and t = 1
*exactly* the line.

**Fusion order needs the strands.** A junction glues two pieces into one molecule. A
gene is read along it only if its strand agrees with its piece's direction. TMPRSS2 and
ERG are both on the − strand, and the deletion keeps both pieces facing forward. So both
genes read right-to-left, and TMPRSS2 (the right-hand piece) comes first. The worked
example is in `sv-data.js` §4.

**Why the arcs aren't in proportion.** A 500 kb deletion is 0.4% of chr9, so an arc
whose depth was proportional to its span would be flat. Depth goes as span^0.4 instead.
Small events get a visible hump, and long ones still reach deeper.

---

## 4. Check your understanding

1. The demo writes 534 events, but the headline says 466. Where did the other 68 go?
   Check your answer against the note under the plot. Why is it right that neither kind
   is drawn?
2. A filtered translocation has two records. Why does `skipped.filtered` go up by one,
   not two? Which line makes that true?
3. In `buildSvView`, the top chromosome pair is counted in **samples**, not records.
   BCR–ABL1 is split over three records in the demo. What would the headline say if it
   counted records?
4. `genesAt(table, 101)` finds a gene that starts at 100 in the file, but `genesAt(table, 100)`
   doesn't. Why?
5. Why is the hover dimming done in JavaScript (`linkOpacity`) rather than with a CSS
   `!important` rule? (Hint: the first version did use CSS. What happened to the curves
   of the *other* chromosomes while you hovered in the unrolled view?)

---

## 5. Optional exercises

- **Easy:** make inversions purple instead of amber (`index.html` §1). What other page
  uses `--mut-4`?
- **Medium:** a "minimum samples" dropdown that hides events shared by fewer than N
  samples. Where does the filter belong: `buildSvView` or the plot?
- **Stretch:** brush to zoom *within* the unrolled chromosome. `unroller` already takes
  a segment. What if that segment were 20–25 Mb of chr9 instead of all of it?

---

## 6. Known limitations

- **Focal events are spikes.** On a 138 Mb line, a 500 kb deletion is ~2 px wide, so
  its dotted arc is nearly vertical. The real fix is zooming inside the chromosome (the
  stretch exercise above).
- **I read "dotted" as *within the chromosome*.** That's what you wrote: in the unrolled
  view, intra-chromosomal events are dotted, and translocations are solid stems. If you
  meant the reverse, it's one function to flip (`setZoom` in `circos-plot.js`).
- **Only Manta's shapes are tested.** DELLY, GRIDSS and SvABA write the same ALT and
  MATEID forms, but their read-support fields have other names (DELLY: `DR`/`DV`,
  `RR`/`RV`). Those samples are still drawn, but with no read counts.
- **Curves aren't keyboard-reachable.** Chromosomes are (Tab, then Enter), but 466
  curves in the tab order would be a trap. A sortable event table beside the plot would
  be the accessible way in.
- **Insertions aren't drawn.** They have one breakpoint, so there's nothing to connect.
  The note counts them.
- **Fusion names use the first gene at each end.** Overlapping genes (`BCR` and a lncRNA)
  are all listed in the Genes row, but only the first protein-coding one names the fusion.
  "Same direction" is not a reading-frame check.
- **One inversion junction.** An inversion makes two junctions; `<INV>` records only
  one. The fusion name uses the `3to3` junction.
- Gene and cytoband files still live under `cn-portal/data/annotation/`. A third page now
  uses them, which adds to the case for a shared `web/data/annotation/`.

---

## 7. Merge

```bash
git switch main
git merge --no-ff sv/circos      # after the branches it's built on
```

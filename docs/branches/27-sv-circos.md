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
>   it hang below as solid arcs. Translocations become **dotted** stems above, labelled
>   with the partner chromosome. The **← Whole genome** button (or Escape) rolls it
>   back. There's no chromosome dropdown: you pick one on the ring itself.
> - **Zoom into the unrolled line** (drag across the ideogram, drag empty space to pan,
>   or **click a curve** to zoom to its two ends; a translocation zooms to the end here).
>   Below ~20 Mb the **genes** rise in under the axis, from the same GTF-derived files as
>   the Copy number page. Below ~2 kb per pixel each gene shows its **exons**, numbered
>   5′ → 3′. Each breakpoint drops a thin guide line, so you can see which exons sit on
>   either side of a break. The panel says where each break falls ("ALK (−), intron 19 of
>   29") and which exons a fusion would splice together ("EML4 exons 1–13 → ALK exons
>   20–29").
> - **Click a translocation's chord** on the circle and **both** its chromosomes unroll,
>   one above the other. Translocations between them run from the top line to the
>   bottom one; events within each hang on its outside (above the top one, below the
>   bottom one). The curve you're on gets a tick and its exact position on each line.
>   Click a chord *within* one chromosome and that chromosome unrolls, zoomed to it.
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
2. Click **chr9** on the ring and watch it unroll. Below the line, a stack of
   arcs sits at ~22 Mb: the **CDKN2A** deletions. Each one is a different size, so this
   is recurrence by *place*, not by one shared record. Above the line, the tallest stem
   (dotted, labelled 22) is BCR–ABL1 again.
3. Press **← Whole genome**, then click **chr21**. chr9 rolls back up, then chr21 unrolls. The thick
   blue arc is **TMPRSS2–ERG**, a ~3 Mb deletion.
4. Press **← Whole genome** and click the thick **chr9–chr22** chord. Both
   chromosomes unroll together: chr9 on top, chr22 below, BCR–ABL1 running between
   them, labelled "chr9:130,853,272" and "chr22:23,290,887". Hover the other three
   links between them. Click **chr22** to unroll it alone. The URL is `#pair=chr9,chr22`.
5. Go back and click **chr3**. One sample (S283) has ~30 events packed into 60–110 Mb: a
   **chromothripsis** pattern. Hover a few. They all name the same sample.
6. Go to the Cohort page, keep **Subtype A** only, and come back. chr9–chr22 is now in
   28% of samples (vs 16% overall). Try Subtype B and chr21.
7. Hover a thin curve with "none; 231 kb downstream of …" in its Genes row. That
   breakpoint is between genes, and the panel says which gene is nearest.
8. Zoom in on BCR–ABL1. Click the thick 9–22 chord (that pins it and opens the pair),
   click **chr22** to unroll it alone, then press
   the magnifier beside Breakpoint B. The view tweens to BCR: the guide line falls
   between exons 14 and 15. The panel's **Exons joined** row reads "BCR exons 1–14 →
   ABL1 exons 2–11", which is the classic e14a2 transcript.
9. Drag across the ideogram to zoom further, drag the empty space beside the arcs to
   pan, and try **Zoom out** and **Whole chromosome**. The URL gains `win=lo-hi`; reload
   and you land on the same window. Click a gene's bar to zoom to that gene.
   Click a curve: an arc within the chromosome zooms to both its ends (plus 10% each
   side), and a dotted stem zooms to 100 kb around its end here. Clicking it again lets
   go of the pin but keeps the zoom.
10. Go back, click **chr2**, and hover the solid arc from ~29 Mb to ~42 Mb: the
    **EML4–ALK** inversion. Press each magnifier in turn: the panel reads "EML4 exons
    1–13 → ALK exons 20–29".

If you made the demo before this commit, make it again: the planted fusions moved into
real introns, so the old VCF names no exons.

Tests: `node --test web/` (164) and `cd engine && uv run pytest tests/test_cohort.py` (31).

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/sv/demo/make_demo.py` | §5: the four BND ALT shapes. §6: one event becomes one or **two** records. What `PR` and `SR` mean |
| 2 | `web/sv/js/sv-vcf.js` | §3: skipping the mate. §4: reading `N[chr9:100[` into a partner and a join. §5: who carries it |
| 3 | `web/sv/js/sv-data.js` | §2: narrowing to the cohort keeps only in-cohort carriers. §3b: `eventWindow`, the window a click zooms to. §4: `fusionName`, the most intricate rule here |
| 4 | `web/sv/js/circos-geometry.js` | §3 `unroller`: one function for the circle, the line, and every frame between. §4: the Bézier control point |
| 5 | `web/sv/js/circos-plot.js` | §4 `frame()`: everything is recomputed from `t`. §5: roll up, then unroll. §7: `linkOpacity` |
| 6 | `web/sv/js/breakpoint-genes.js` | One-based vs zero-based, and "upstream" depending on strand |
| 7 | `web/sv/js/sv-panel.js` | Plain DOM. Hovered vs pinned |
| 8 | `web/sv/js/main.js` §5c | Gene lookups cached per event, and redrawn only if the panel still shows it |
| 9 | `web/sv/js/breakpoint-genes.js` §2–4b | `numberedExons` (exon 1 is the 5′ end, so − strand counts from the right), `regionInGene`, `keptExons` |
| 10 | `web/sv/js/sv-gene-track.js` | The track's height grows with `geneShare`, so the arcs slide down as genes fade in. Row packing is imported from the CN page |
| 11 | `web/sv/js/circos-plot.js` §5–6 | `goTo`: zoom out → roll up → unroll → zoom in, cancelled by a newer `sequence`. The brush and the pan drag |
| 12 | `web/sv/js/circos-plot.js` §3 `pairLinkPath`, §4 `drawMarks` | Two chromosomes unrolled at once: each its own `lineY`. Which curves go between, above or below. `circos-geometry.js` §4: `quadAsCubic` |
| 13 | `engine/genvisnx/cohort.py` | One new line in `MODULES`. That's all it takes for the sidebar and Cohort page to know |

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

**Exons are numbered from the 5′ end.** A + strand gene's exon 1 is its leftmost
block; a − strand gene's is its rightmost. `numberedExons` sorts by position and
reverses for −, like `rev()` on a data frame ordered by start. "Intron k" is the gap
*after* exon k in that order, so it always sits between exons k and k + 1.

**Which exons a fusion keeps.** The 5′ partner keeps everything from its start up to
the break; the 3′ partner keeps everything from the break to its end. A break in intron
k of the 5′ gene keeps exons 1–k. A break in intron k of the 3′ gene keeps exons
k + 1 to the last. A break *inside* an exon keeps that exon too, marked "(cut)", because
splicing can't tidy that up. This is `keptExons` in `breakpoint-genes.js`.

**Zoom is a window, not a scale factor.** The flat line always draws `[lo, hi]` across
the same pixels: `s = ((pos − centre) / span) · length`. Zoom tweens move the window's
*width* on a log scale (so 100 Mb → 10 kb feels even) and its centre linearly. Curves
whose ends fall outside are clipped by an SVG `clipPath`.

**Moves can be interrupted.** Going from zoomed chr9 to chr22 is four tweens in a row.
`goTo` is an `async` function that bumps a counter when it starts and checks it after
each `await`: if a newer move has begun, the old one quietly stops.

**Two chromosomes are two unrollers.** The pair view reuses `unroller` as it is. Each
chromosome gets its own copy of the layout with a different `lineY` (one above the
centre, one below), and the same t drives both. A link between them is a *cubic*
Bézier: it leaves the top line straight down and arrives at the bottom line straight
down. On the circle the same link is a quadratic. A quadratic can be written as a
cubic exactly (its two controls 2/3 of the way from each end to the one control), so
the animation slides between two cubics and t = 0 is still the circle's curve.

**Demo fusions in real introns.** The planted breakpoints are drawn from windows inside
the canonical introns (BCR intron 14, ABL1 intron 1, EML4 intron 13, ALK intron 19,
TMPRSS2 intron 1, ERG intron 3). They use their own random generator (`place_rng`) so
moving them didn't reshuffle every other event in the demo.

**Why the arcs aren't in proportion.** A 500 kb deletion is 0.4% of chr9, so an arc
whose depth was proportional to its span would be flat. Depth goes as span^0.4 instead.
Small events get a visible hump, and long ones still reach deeper.

---

## 4. Check your understanding

1. The demo writes 536 events, but the headline says 469. Where did the other 67 go?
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
6. ALK is on the − strand. A break in its intron 19 keeps which exons when ALK is the
   3′ partner? Would the answer change if the break were in exon 19?
7. Why does the gene track's height grow with `geneShare` instead of appearing at full
   size at 20 Mb? What would the arcs do otherwise?
8. You zoom chr9 to 130.8 Mb, then pick chr22. Why does the plot zoom *out* before it
   rolls up, instead of rolling up the zoomed line?
9. In the pair view, chr9 (138 Mb) and chr22 (51 Mb) are drawn the same width. What
   does that make a tick on chr22 worth, compared with one on chr9? When would a
   shared scale be better?
10. `pairFromHash` returns `orderedPair(a, b)`. What would go wrong if
    `#pair=chr22,chr9` and `#pair=chr9,chr22` were left as written?

---

## 5. Optional exercises

- **Easy:** make inversions purple instead of amber (`index.html` §1). What other page
  uses `--mut-4`?
- **Medium:** a "minimum samples" dropdown that hides events shared by fewer than N
  samples. Where does the filter belong: `buildSvView` or the plot?
- **Medium:** zoom with the mouse wheel, centred on the pointer. Which helper keeps the
  window inside the chromosome?
- **Stretch:** a transcript picker. The gene files keep one canonical transcript; what
  would it take to show all of them, and which would `keptExons` use?

---

## 6. Known limitations

- **The pair view doesn't zoom.** Each chromosome shows all of itself. To see the
  genes, click one (it unrolls alone) or use the panel's magnifier.
- **Each line of a pair has its own scale.** Both fill the width, so chr22's Mb are
  wider than chr9's. The axis under each says which is which.
- **A click on a chord now navigates.** On the circle, clicking a curve both pins it and
  zooms in (to a pair, or to one chromosome). Hovering still only shows it.
- **Focal events are spikes at full width.** On a 138 Mb line, a 500 kb deletion is
  ~2 px wide. Zoom in to see it properly.
- **Exons are thin at true scale.** Most exons are 100–200 bp in genes of 100 kb+, so
  they're 1-px slivers until you zoom right in. Exon numbers share space greedily.
- **One transcript per gene.** The gene files keep the canonical transcript only, so
  exon numbers are that transcript's. A break can be intronic in it and exonic in another.
- **An arc's far end can be off screen.** It's clipped at the edge with no label saying
  where it goes. Hover it: the panel says.
- **No wheel zoom.** Drag to zoom, drag to pan, or use the buttons.
- **Clicking the flat chromosome no longer rolls it up.** The brush covers the ideogram
  now. Use ← Whole genome or Escape.
- **Dotted = leaves the chromosome.** In the unrolled view, translocations are dotted
  and events within the chromosome are solid (you chose this after a first version had
  it the other way round). The rule is one line: `dotted` in `setZoom`, `circos-plot.js`.
- **Only Manta's shapes are tested.** DELLY, GRIDSS and SvABA write the same ALT and
  MATEID forms, but their read-support fields have other names (DELLY: `DR`/`DV`,
  `RR`/`RV`). Those samples are still drawn, but with no read counts.
- **Curves aren't keyboard-reachable.** Chromosomes are (Tab, then Enter), but 469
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
  uses them (and `sv-gene-track.js` imports the CN page's `track-layout.js`), which adds to the case for a shared `web/data/annotation/`.

---

## 7. Merge

```bash
git switch main
git merge --no-ff sv/circos      # after the branches it's built on
```

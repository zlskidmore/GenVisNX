# Branch review: `web/cn-portal-overview`

> **What it changes:** zooming moves off the recurrence plot and onto a new
> **chromosome sub-plot** under it. When you open a chromosome, the sub-plot slides in
> with two rows:
>
> - **an overview**: the whole chromosome as a banded ideogram, with a box marking where
>   you are. Drag the box to move, drag its edges to resize.
> - **a detail row**: the same window as the plot. **Drag across it to zoom in.** As you
>   zoom, its bands shrink into a strip and **genes from a GTF/GFF3 rise in below**.
>   Under ~2 Mb the genes show exons and strand. Click a gene to zoom to it.
>
> Clicking the recurrence plot still selects a gain/loss (the sample list and log2 panel
> are unchanged). Scroll-zoom and drag-pan are gone.
>
> Built on `web/cn-portal-sample`. Merge the earlier branches first.

---

## 1. Set it up (once)

The genes and bands come from two public files. They're large, so they live in the
gitignored `data/` folder, and the converted files are gitignored too.

```bash
# 1. the downloads (already in data/annotation/GRCh38/ on this machine)
#    GENCODE v50 basic GTF (80 MB):
#    https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_human/latest_release/gencode.v50.basic.annotation.gtf.gz
#    UCSC cytobands (12 KB):
#    https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/cytoBand.txt.gz

# 2. convert them for the page (~1 minute)
python3 web/cn-portal/tools/make_annotation.py \
    --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \
    --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \
    --out web/cn-portal/data/annotation/GRCh38

# 3. view
python3 -m http.server 8000 --directory web
```

Any GTF or GFF3 works for `--gtf` (gzipped or not). `--types all` keeps every gene type;
the default is protein-coding and lncRNA.

---

## 2. Look at it (5 minutes)

Open http://localhost:8000/cn-portal/ and click **chr9**.

- The sub-plot **slides in under the plot**. Watch the detail row during the zoom: it
  grows out of chr9's spot in the genome, because it follows the plot frame by frame.
- **Drag across the detail row** from ~15 to ~30 Mb. The plot animates there, the bands
  get names (p21.3, p22.1…), and the box in the overview marks where you are.
- **Drag again**, around 21–23 Mb. The bands shrink into a strip and genes rise in.
  *CDKN2A* sits under the 9p21 loss peak.
- **Click *CDKN2A*.** It zooms to the gene: exons, introns, and a ← for minus strand.
- **Drag the overview box** left or right to move along the chromosome.
  **Click** elsewhere in the overview to centre the window there.
- **Click the plot** above zero or below it: the samples list and log2 panel work as before.
- **Back** undoes each drag-zoom; **Reset zoom** returns to the whole chromosome.

---

## 3. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `web/cn-portal/tools/make_annotation.py` | ⭐ GTF vs GFF3 attributes, one-based → half-open, choosing one transcript per gene |
| 2 | `web/cn-portal/tools/test_make_annotation.py` | Same genes as GTF and GFF3 must give the same output |
| 3 | `web/cn-portal/js/track-layout.js` | ⭐ `geneness` (the morph, on a log scale), `packGenes` (rows without overlaps) |
| 4 | `web/cn-portal/js/chrom-track.js` | Two `d3.brushX`s, the morph in §4b/§4c, why `sourceEvent` is checked |
| 5 | `web/cn-portal/js/recurrence-plot.js` §9 | What was removed: `d3.zoom`, zoom targets |
| 6 | `web/cn-portal/js/main.js` §2g′ | `renderTrack` (draw now, again when loaded) and `onWindow(domain, how)` |
| 7 | `web/cn-portal/js/data.js` §8 | `loadAnnotation`: all optional; missing = `null` |

Run the tests:
```bash
node --test web/cn-portal/test/
python3 web/cn-portal/tools/test_make_annotation.py
```

---

## 4. Concepts worth understanding

**One click, one meaning per panel.** Before, the plot had click = select and
drag = pan, separated by a 3-pixel rule. Now the plot only answers questions (click)
and the track only navigates (drag). Nothing has to guess what you meant.

**Brush, then animate.** `d3.brushX` gives the pixel range you dragged. We turn it into
base pairs (`x.invert`), tidy it (`clampWindow`: inside the chromosome, at least 20 kb),
and hand it to the page with `"push"`. The page animates the plot exactly as for any
other jump, and the track redraws on every frame. There is no separate track animation.

**A morph that is just a function of width.** `geneness(window bp)` goes 0 → 1 between
30 Mb and 8 Mb, on a log scale because zooming multiplies. Band height, band position,
band label opacity, gene opacity and gene position are all simple blends using that
number. Zoom in slowly or quickly and the morph always matches the window.

**`sourceEvent` tells you who moved the brush.** We move the overview box ourselves on
every frame (`brush.move`), and D3 fires the same events as when you drag it. A real
drag has `event.sourceEvent` (the mouse event); ours doesn't. So the handlers ignore
events without one, and we don't move the box while you're holding it (`ovDragging`).

**GTF/GFF3 are one-based and closed.** `chr7 101 500` covers 400 bp, from 101 to 500
inclusive. In the portal's half-open coordinates that's `[100, 500)`. This is the same
conversion as `to_half_open` in `cn_records.py`. The tests check it on a hand-written
gene.

**One transcript per gene.** GENCODE marks one "Ensembl_canonical" transcript per gene.
We draw its exons. Without the tag, we use the transcript covering the most bp.

---

## 5. Check your understanding

1. Why does `geneness` use `Math.log`? What would a linear blend feel like when zooming?
2. Why is dragging the overview box `"replace"` but a brushed range `"push"`?
3. A GTF exon line says `1001 1300`. What is it in the portal, and how long is it?
4. What happens if `cytobands.json` is missing? If `genes/chr9.json` is missing?
5. Why do the band labels fade out by *halfway* through the morph, not at the end?

---

## 6. Small exercises

- **Easy:** change `MORPH_START_BP` / `MORPH_END_BP` and feel the morph happen earlier or later.
- **Easy:** colour lncRNA genes differently in `index.html` (`.gene.lncRNA`).
- **Medium:** a gene search box: type *MYC* and zoom to it (`onWindow` already exists).
- **Medium:** a "zoom out ×3" button next to Reset zoom.
- **Stretch:** show which genes the selected gain/loss step covers, in the samples header.

---

## 7. Known limitations → next

| Limitation | Where |
|---|---|
| Wheel-zoom is gone (by design); trackpad users may miss it | revisit after using it |
| Gene rows are capped at 4; dense regions say "+N more genes here" | fine for now |
| Annotation is per assembly folder; GRCh37 needs its own downloads | `cn/portal-bundle` |
| Gene files are per chromosome JSON (chr1 ≈ 1–2 MB) | fine locally; revisit when hosted |

---

## 8. Merge it

```bash
git switch main
git merge --no-ff cn/records
git merge --no-ff web/cn-portal-genome
git merge --no-ff web/cn-portal-select
git merge --no-ff web/cn-portal-sample
git merge --no-ff web/cn-portal-overview
```

# Branch review: `cn/loh`

> **What it adds:** copy-neutral loss of heterozygosity (CN-LOH) on the Copy number page. A switch above
> the plot shows either **Gains & losses** or **CN-LOH**, one at a time. Built on `cn/dragen`.

## 1. Try it

**a. The demo:** open the Copy number page with `?study=demo`, choose **DRAGEN**, and click **CN-LOH**.
The plot morphs: gains turn into CN-LOH, losses fold away, and CN-LOH gets the whole height. The demo
plants CN-LOH on 17p, 4q, 9p and 11q. Click `17` on the x-axis, then a sample: its CN-LOH call is a light
aqua band over the whole height of its log2 panel.

Choose **CNVkit** with CN-LOH on: the page says CNVkit gives no minor copy number, instead of drawing 0%.

**b. Your data: rebuild the copy-number bundle** (from `engine/`), with the same command as for
`cn/dragen`. Bundles built before this branch have no CN-LOH in them, so until you rebuild, the switch
says DRAGEN can't call it.

```bash
uv run genvisnx-cn ../data/study/cohort.csv ../data/study/cn-manifest.csv --name "My cohort" -o ../web/data/study/cn
```

DRAGEN's line now ends with ", N copy-neutral LOH".

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/cn_records.py` | `direction_from_total_cn`: the new `loh` branch, after gain and loss |
| 2 | `engine/genvisnx/cn_recurrence.py` | A third count, `loh`, next to `gain` and `loss` |
| 3 | `engine/genvisnx/cn_bundle.py` | `n_loh` and `has_minor_cn` in the manifest |
| 4 | `web/cn-portal/js/kinds.js` | New: the two views, and the words for each direction |
| 5 | `web/cn-portal/js/recurrence-plot.js` | `drawProfiles` (`up` / `down`), and `below` in the frame |
| 6 | `web/cn-portal/js/main.js` | `renderControls` (the switch), `renderText` (headline, table) |
| 7 | `web/cn-portal/js/data.js` | `peakInRange` now widens the peak to the whole plateau |

## 3. Concepts

**What CN-LOH is.** Two copies, as normal, but both from one parent. Total copy number can't see it, so
depth (CNVkit's log2, DRAGEN's SM) stays flat. Only the allele balance at heterozygous SNPs moves.
DRAGEN reports it as `MCN` (minor copy number) 0 with `CN` 2. In myeloid disease it's common, e.g.
on 4q (*TET2*), 7q, 9p (*JAK2*), 11q (*CBL*) and 17p (*TP53*): it makes a mutation homozygous.

**A third direction, not a new file.** The engine already had `minor_cn`. A segment at the expected
number of copies (2 on autosomes) with `minor_cn` 0 now gets direction `loh` instead of `neutral`. Gains
and losses are decided first, so a one-copy loss (which also has minor CN 0) stays a loss. Everything
else (the recurrence counts, the cohort rule `@cn:dragen,loh,chr17,…`, the minimum size) treats `loh`
like any other direction.

**One view at a time.** Above zero means "gain" in one view and "CN-LOH" in the other. Showing both at
once would need a second axis or a third colour sharing the top half. A switch keeps each picture readable,
and the morph between the two keeps you oriented. The y-axis is rescaled per view, because CN-LOH is
usually rarer than gains or losses.

**The colour.** `--loh` is the app's aqua (`#00b894`). It was run through the palette checker with gain
red and loss blue, in light and dark mode, so the three stay apart for colour-blind readers too.

**"Can't call" is not "0%".** A caller without minor copy numbers (`has_minor_cn` false in the manifest)
would draw an empty plot that looks like "no CN-LOH in this cohort". The page says it can't call it
instead.

**Peaks span the plateau.** The recurrence rows are shared by all three directions, so a loss breakpoint
can cut one flat CN-LOH stretch into slivers. The headline, the table and the hover readout used to
name the first sliver (chr17 "0.000–0.002 Mb"). Now they join the touching rows with the same count
(0.0–20.2 Mb). This also fixes the same quirk for gains and losses.

## 4. Check your understanding

1. A chrX segment in an XY sample has CN 1 and MCN 0. Is it CN-LOH? Why not?
2. A segment has CN 2, MCN 0, and FILTER `cnvQual`. Where does it appear, and is it counted?
3. Why is the CN-LOH check placed after the gain and loss checks in `direction_from_total_cn`?

## 5. Known limitations

- **CNVkit shows CN-LOH only if it was run with SNP allele frequencies** (`cnvkit.py call --vcf`), which
  adds a `cn2` (minor copy number) column to `call.cns`. The reader already uses it; your current CNVkit
  runs don't have it, so the switch says CNVkit can't call CN-LOH.
- Copy-*gain* LOH (CN 3, MCN 0) counts as a gain only; its LOH isn't shown.
- The one-sample panel shows depth only (no allele frequencies), so a CN-LOH band sits over a flat line.
  That is what CN-LOH looks like in depth, but you can't confirm it there.

## 6. Merge

```bash
git switch main
git merge --no-ff cn/loh             # includes every branch it's built on
```

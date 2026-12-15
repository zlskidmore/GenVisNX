# Branch review: `track/band-colours`

> **What it adds:** the cytoband file's own colours on the ideograms: the chromosome track (Copy number
> and Mutation landscape pages) and the Structural variants circos. Built on `cn/loh`.

## 1. Try it

**a. Rebuild the track files** (from the repo root), with the same command as before. Your
`cytoBand.hg38.txt.gz` is a CSV with a colour column, and the tool now reads it:

```bash
python3 web/cn-portal/tools/make_annotation.py --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz --out web/cn-portal/data/annotation/GRCh38
```

The last line says "862 bands, with the file's colours".

**b. Look:** open chr9 on the Copy number page. The centromere is maroon (`#660033`) and the large
heterochromatin block next to it purple (`#660099`, `gvar`). Hover a band: the readout shows its colour
beside the stain. The circos on the Structural variants page uses the same colours.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/cn-portal/tools/make_annotation.py` | §5: `BAND_COLUMNS`, `band_columns`, `read_cytobands` |
| 2 | `web/shared/bands.js` | New: `bandFill`, `bandOpacity`, `bandRowsOf` |
| 3 | `web/cn-portal/js/chrom-track.js` | `bandRows` and the two `.style("fill", bandFill)` |
| 4 | `web/sv/js/circos-plot.js` | `drawIdeogram`: the same two lines |
| 5 | `web/cn-portal/tools/test_make_annotation.py` | `test_cytobands_csv_with_colours` |

## 3. Concepts

**Columns by name, then by position.** Your file came out of R (`read.table` then `write.csv`), so its
header is `V5,V1,V2,V3,V4,V6`: R's default names, in a new order. The reader looks each column up by
name (`V1` or `chrom` is the chromosome, `V6` or `color` the colour, …). With no header it falls back to
UCSC's order. The `csv` module handles the quoted empty names (`""`) on the unplaced contigs.

**All or nothing.** The colour is kept only if every band has a valid `#RRGGBB`. Otherwise a few bands
would be in the file's colours and the rest in the page's greys.

**Two painting schemes.** With colours: each band is filled with its own colour, at full strength. Without
(UCSC's plain file): the page's ink at a strength set by the stain, as before. Both ideograms ask the
same small file, `shared/bands.js`, so they always agree.

## 4. Check your understanding

1. Your header was `V5,V1,V2,V3,V4,V6`. What would go wrong if the reader used positions only?
2. Why does the page fill a coloured band with `fill-opacity` 1, but a plain one with less?
3. In dark mode, `gneg` bands are white. Where does that come from, and why doesn't the page change it?

## 5. Known limitations

- The file's colours are made for a white page: in dark mode the `gneg` bands are bright white. That's
  your file's choice; the plain UCSC file still follows the theme.

## 6. Merge

```bash
git switch main
git merge --no-ff track/band-colours   # includes every branch it's built on
```

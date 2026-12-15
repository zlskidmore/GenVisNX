# Branch review: `mut/landscape`

> **What it adds:** the **Mutation landscape** page. Like the Copy number plot, but a peak is a stretch
> of genome with more mutations. Built on `mut/prepare`.

## 1. Try it

If you haven't prepared the demo's (or your own) mutations yet, do guide 38's step 1 first. Then
`python3 serve.py`, and open **Mutation landscape** in the sidebar.

1. Drag **the window slider**. Narrower windows give sharper peaks and more noise.
2. Click **Protein-changing**. The tall peaks are now where the mutated genes are.
3. Click **chr17**, then drag across the chromosome track to zoom in.
4. Choose **All**, whole genome, and filter to **Subtype B**. A peak appears on chr18. It was planted
   in the demo, and the other samples hide it.
5. Turn on **Leave out hypermutated samples**. Five samples were lifting the whole plot.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation-landscape/js/landscape-data.js` | All the counting, with no drawing. Start here |
| 2 | `web/mutation-landscape/test/landscape.test.mjs` | Small examples of what each function returns |
| 3 | `web/mutation-landscape/js/main.js` | How a setting travels: control → address → plot |
| 4 | `web/mutation-landscape/js/landscape-plot.js` | The drawing |
| 5 | `web/cn-portal/js/chrom-track.js` | The Copy number track, reused; it can now report a gene click |

`web/cn-portal/genome-view.css` isn't new: it's CSS moved out of the Copy number page so both can use it.

## 3. Concepts

**What the height is.** Mutations per Mb per sample. Dividing by window size and by samples means you can
compare window sizes, and a subtype of 44 with one of 61.

**Why the slider is quick.** The mutations are a long column of numbers, already in memory. Counting is
one pass: `position / windowSize`, rounded down, is the window to add one to. In R:
`table(pos %/% window)`. With 2 million mutations a step takes 10–75 ms.

**One height per pixel.** At 10 kb the genome has 310,000 windows and the plot about 1,000 pixels. Each
pixel shows its *highest* window, so a narrow peak can't vanish between two pixels.

**The morph.** Change the window size and each pixel's height slides to its new value. It starts from
what's on screen *now*, so if you keep dragging mid-morph it carries on instead of jumping
(`landscape-plot.js` §3).

**The height axis** fits the chromosome you've opened, and stays put while you zoom and pan in it.

**A peak isn't a driver.** Mutation rates vary several-fold along a normal genome: late-replicating,
closed chromatin mutates more. With exomes, peaks mostly show where genes are.

## 4. Check your understanding

1. Why would the *average* window per pixel be a worse choice than the highest?
2. The last window of a chromosome is usually cut short. What would go wrong if we divided by the full size?
3. Why can a few hypermutated samples change the whole plot, when the height is *per sample*?

## 5. Known limitations

- **Only tested on synthetic data** (up to 2 million mutations).
- **GRCh38 only**, like the files it reads.
- **No test of significance.** That needs a background model (replication timing, chromatin, sequence
  context), as in MutSigCV or ActiveDriverWGS.
- **Centromeres and other repeats** can show false peaks: GRCh38 models their sequence, and short reads
  often align to the wrong copy. Regions that are still Ns look like low burden.
- The readout lists only genes with protein-changing mutations.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/landscape      # includes every branch it's built on
```

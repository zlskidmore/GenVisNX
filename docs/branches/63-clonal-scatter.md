# Branch review: `web/clonal-scatter`

> **What it adds:** under the fish plot, **every mutation's CCF** as a scatter: one dot per mutation,
> its own CCF in two samples, coloured by clone. It answers "do the mutations PhyClone put in one clone
> really move together?" It stays smooth at 20,000+ mutations. Built on `clonal/ccf-files` (guide 62).

## 1. Try it

Open `clonal/?study=demo`:

| Subject | What to look for |
|---|---|
| `P369` | Five clones as five separate clouds. Clone 4's dots sit on the x axis: gone at relapse |
| `P404` | **20,002 mutations** (the stress test). Hover around: it should feel instant |
| `P029` | One sample: a strip per clone instead of a scatter |

**Across / Up** pick the two samples (`#x=…&y=…` in the address). Hover a dot: its clone lights up in the
tree and the fish, and the line under the plot names the mutation. Hover a clone in the tree or fish, and
its dots stand out.

**On your study:** add the `input` column to `clonal-manifest.csv` (guide 62), then re-run `genvisnx-clonal`.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/clonal/js/ccf-data.js` | `parseCcf` (bytes → numbers), `choosePair`, `dotsToDraw` (thinning) |
| 2 | `web/clonal/js/ccf-scatter.js` | The header: canvas below, SVG above. Then `paint()` and `drawHoverLayer()` |
| 3 | `web/clonal/js/subject-section.js` | "Every mutation's CCF": loading, the cache, the ticket, `showDot` |
| 4 | `web/clonal/demo/make_demo.py` §6 | Made-up reads, so the demo's dots scatter like real ones |

## 3. Concepts

**Canvas vs SVG.** SVG makes every dot its own page element. That's easy to style and hover, but slow at
tens of thousands. A canvas is one picture the code paints. Thousands of small squares take a few
milliseconds, and there's nothing for the browser to keep track of. So the 20,000 dots are on a canvas,
and the few things that need to be crisp or clickable (axes, gene dots, labels, the hover ring) are in an
SVG laid over it. In R terms: base `plot()` onto a PNG for the points, then annotations on top.

**Finding the dot under the pointer.** A canvas doesn't know where its dots are, so we keep their positions
and build a `d3.Delaunay` index: a mesh joining each dot to its neighbours. `delaunay.find(x, y)` walks
that mesh to the nearest dot in a handful of steps, not 20,000. Measured on the demo: 0.6 ms per pointer
move, and 3.5 ms to repaint when a clone is picked out. A smooth frame is about 16 ms.

**Bytes straight into a view.** `parseCcf` doesn't copy the CCFs: `bytes.subarray(i·n, (i+1)·n)` is a
window onto sample *i*'s block of the file. Reading a dot's CCF is one array lookup.

**Load once, keep it, and don't draw stale results.** A subject's files are fetched the first time it's
opened and kept in a `Map`, so switching samples or coming back is instant. Each draw takes a ticket. If
you pick another subject while a big file is still loading, the old load sees its ticket is stale and
stops.

**Thinning, said out loud.** Above 100,000 mutations, `dotsToDraw` keeps the same share of every clone,
spread evenly through its list, plus every gene mutation. The note says "Showing X of Y". There's no
randomness, so the same dots come back every time.

**Colours from CSS.** Canvas can't use CSS classes, so `cloneColours()` asks the page what `.clone-0` …
`.clone-5` resolve to (`getComputedStyle`). The dots follow light and dark mode like everything else.

## 4. Check your understanding

1. Why does hovering a clone in the fish make the scatter repaint, but not rebuild the Delaunay index?
2. A subject has 300,000 mutations: 270,000 in clone 0 and 30,000 in clone 1. About how many of each are
   drawn?
3. Why are dots with no reads in one of the two samples left out, rather than drawn at 0?

## 5. Exercises (optional)

- Make the dots 2 px instead of 2.5 in `paint()`. Does P404 read better?
- Add the mutation's clone CCF (from `trees.json`) as a cross per clone: where PhyClone put the clone, next
  to where its mutations are.

## 6. Known limitations

- **Purity is 1** unless the input has `tumour_content`, so CCFs read low in samples with many normal
  cells. Clones still separate within a sample.
- **CCFs are capped at 1**, so mutations at 100% pile up on the edge (visible in the founder's cloud).
- Two samples at a time. With many samples, a grid of every pair would be the next step.
- Strip plots for one-sample subjects spread dots up and down at random (but steadily). The height
  within a strip means nothing.

## 7. Merge

```bash
git switch main
git merge --no-ff web/clonal-scatter     # includes every branch it's built on
```

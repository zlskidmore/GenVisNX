# Branch review: `mut/lollipop-zoom`

> **What it adds:** zoom in on part of a gene in the lollipop plot. Built on `mut/sites-only`.

## 1. Look at it

`python3 serve.py`, then open <http://localhost:8800/mutation/?study=demo#gene=RYR2>, a gene with over 100 exons.

1. **Drag across the plot** to zoom in. Drag again to go closer.
2. Under the plot is the whole gene, with a box round what you're seeing. **Slide the box** to move along
   the gene, or **pull its edges**.
3. **Double-click** the plot, click **Reset zoom**, or click the strip outside the box to zoom out. Back
   works too.
4. Switch to **True scale** while zoomed: you stay at the same bases.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation/js/gene-model.js` §4d, §5 | `toPos` (pixels back to bases) and the view |
| 2 | `web/mutation/js/lollipop-plot.js` (c, e) | The brush, and the one changed scale: `x()` |
| 3 | `web/mutation/js/lollipop-overview.js` | New: the strip under the plot |
| 4 | `web/mutation/js/lollipop-section.js` | `drawPlot`, and `region` in the address |

## 3. Concepts

**A brush** is D3's drag-to-select box. It reports two pixel positions; what they mean is up to you. Here
they become two bases, which become the new view.

**Focus and context.** Zooming in loses your place. The strip keeps the whole gene in sight.

**Zooming only changes `x()`.** Every stick is still drawn, and a clip path hides what's outside. That's
why the sticks slide when you zoom: each is the same element, moving to a new place.

**The samples axis stays put**, so a stick is as tall zoomed in as zoomed out.

## 4. Check your understanding

1. With introns compressed, why does the brush need `toPos` rather than simple proportion?
2. `lollipop-overview.js` ignores events with no `sourceEvent`. What would go wrong otherwise?

## 5. Known limitations

- The closest zoom is 30 bases.
- Dragging needs a mouse or a finger; there's no keyboard zoom.
- The sentence above the plot is about the whole gene, not the part on screen.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/lollipop-zoom      # includes every branch it's built on
```

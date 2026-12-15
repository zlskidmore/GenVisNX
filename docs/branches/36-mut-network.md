# Branch review: `mut/network`

> **What it adds:** a **Mutation network** page: a force diagram of which genes are mutated
> in the same samples. Click a bubble for that gene's lollipop plot. The old Mutations page
> is now called **Oncoprint**. Built on `web/sortable-table`.

## 1. Look at it

```bash
git switch mut/network
python3 serve.py
```

Open <http://localhost:8800/mutation-network/?study=demo>. (Your own study has no mutation
VCF yet, so the two pages are only in the demo's sidebar.)

- **Hover** APC: its lines and neighbours stay, the rest fades. Hover a line: how many samples
  the pair shares, and how many chance alone would give.
- **Drag** TP53 into a corner. The others make room.
- **Click** KRAS: the page scrolls to its lollipop plot, and the bubble keeps a ring.
- Move **Line if they share at least** to 1. That's the hairball the default avoids.
- Pin **classification** on the Cohort page, come back, and click through the subtypes: TP53
  shrinks in Subtype B.

```bash
node --test web/
```

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation-network/js/network-data.js` | Bubbles, lines, `expected`, and how the default threshold is chosen |
| 2 | `web/mutation-network/js/network-plot.js` §3 | The five forces. Then `draw()` §e: why radius is a square root |
| 3 | `web/mutation-network/js/main.js` | The page's controls and words |
| 4 | `web/mutation/js/mutation-page.js` | **Moved, not new**: what both pages share. A page supplies one `draw()` |
| 5 | `web/mutation/js/lollipop-section.js`, `page-hash.js`, `web/mutation/mutation.css` | **Moved, not new**: out of the old `main.js` and `index.html` |
| 6 | `web/shared/nav.js` §0b | One module (the data), two pages (views of it) |

## 3. Concepts

**Area, not radius.** A circle's area is πr², so doubling the radius makes it four times as
big. For area to follow the sample count, `r = k × √samples`. The size key is redrawn for each
cohort, because `k` is chosen to fill the plot: compare bubbles within one picture, not
between two.

**Position isn't data.** As you said, a gene at the edge could be rare, unconnected, or just
pushed there. The forces decide where bubbles sit; only area and lines carry numbers.

**A line isn't evidence that two genes work together.** TP53 and KRAS share 24 samples, which
sounds like a lot, but both are so common that chance alone predicts 23. FLG and KRAS share
only 11, but chance predicts 6.5. That's why the tooltips and the table show both numbers.

```r
M <- unclass(table(mut$sample, mut$gene)) > 0
shared   <- crossprod(M)                                  # samples in common
expected <- outer(colSums(M), colSums(M)) / n_sequenced   # if the genes ignored each other
```

## 4. Check your understanding

1. KRAS and BRAF never share a sample in the demo. How does the network show that? How does
   the oncoprint? Which is clearer?
2. One hypermutated sample has 25 mutated genes. How many pairs does it add a shared sample to?
3. Set `FORCE.push` to 0 in `network-plot.js`. What still keeps the bubbles apart?

## 5. Known limitations

- Lines favour common genes: big bubbles get the thick lines whatever the biology.
- Mutual exclusivity has no line, by definition, so it's invisible here.
- A VCF chosen with "Open a VCF…" doesn't follow you to the other page.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/network      # includes every branch it's built on
```

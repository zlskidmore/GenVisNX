# Branch review: `mut/select-region`

> **What it adds:** on the Mutation landscape, use the samples with a mutation in the region on screen, on
> every page. Built on `mut/select-samples`.

## 1. Look at it

`python3 serve.py`, then open the demo's Mutation landscape, zoomed in on *TP53*:
<http://localhost:8800/mutation-landscape/?study=demo#chrom=chr17&from=7660000&to=7690000>.

1. Click **Protein-changing**, and watch the number on the **Use the … samples** button.
2. Click it. The banner names the region and the types, and every page follows.
3. Zoom out to the whole chromosome: the button goes away.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation/js/selection.js` | The new rule, `region`, and `samplesInRegion` |
| 2 | `web/mutation-landscape/js/main.js` | `renderUse`, §5 |
| 3 | `web/mutation/test/selection.test.mjs` | The last tests |

## 3. Concepts

**The rule remembers the types.** "A missense mutation in this region" is a different group from "any
mutation in this region", so the types switched on are part of the rule:
`@mut:region,chr17,7660001,7690000,coding`.

**Why only when zoomed in?** With whole genomes, nearly every sample has a mutation somewhere on a
chromosome, so the button would select everybody.

## 4. Check your understanding

1. Why can the number on the button be smaller than the number of mutations in the region?
2. In the demo, *TP53* protein-changing gives the same samples here as on the Oncoprint. When might it not?

## 5. Known limitations

- **Hypermutated samples are selected too**, even with "Leave out hypermutated samples" on. The number on
  the button includes them.
- There's no "without a mutation here".
- Following a region rule, another page loads every mutation in the study (8 bytes each).

## 6. Merge

```bash
git switch main
git merge --no-ff mut/select-region      # includes every branch it's built on
```

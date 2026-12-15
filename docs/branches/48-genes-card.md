# Branch review: `mut/genes-card`

> **What it changes:** the "Several genes" row moves out of the lollipop plot and onto the Cohort page,
> as a **Mutated genes** card with its own choice of mutation types. Built on `mut/gene-sets`.

## 1. Look at it

Open the demo's Cohort page: <http://localhost:8800/?study=demo>

1. Under **Filter samples → By mutated gene**, click **Mutated genes** to open it.
2. Type `tp53, kras`. Capitals don't matter. It reads "Add to the cohort: 97 samples".
3. Click **Truncating**: the types change, and the label says "(truncating)". Switch the menu to
   *a mutation in all of*: 0 samples, so the button can't be clicked.
4. Back to *any of*, then **Add to the cohort**. The banner shows the selection, the overview and table
   narrow to 25 samples, and every module page you open follows it.
5. Open the Oncoprint at TP53: the lollipop section no longer has the extra row. Its legend switches only
   change the plot and its own "with / without TP53" buttons.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/home/gene-card.js` | The card: settings in sessionStorage, data loaded only when opened, `renderResult` |
| 2 | `web/home/main.js` | §3d: the card's button *adds* a rule, keeping the filter and other rules |
| 3 | `web/index.html` | `#gene-filter`; the card's styles (§5) |
| 4 | `web/mutation/js/selection.js` | `TRUNCATING`, the "(truncating)" label, `mutatedGenes` |
| 5 | `web/mutation/js/lollipop-section.js` | What was taken out |

## 3. Concepts

**A cohort filter belongs where cohorts are made.** "TET2 or DNMT3A" says *which samples*, not *how to
read one gene*, so it sits with the other filters. The lollipop keeps what's about its one gene.

**No hidden links between controls.** Before, the gene list counted whichever types the lollipop legend
showed, so tidying a plot could change a cohort. The card now has its own "Counting" choice, shown right
next to the genes.

**Which genes it offers.** Only genes with at least one protein-changing mutation, the most often
mutated first, each with its sample count (`mutatedGenes` in selection.js). Not the mutation data's full
gene list (`geneNames`): that's every symbol VEP put on *any* variant, including introns and 5 kb up- or
downstream, tens of thousands on a whole genome, against far fewer with something to count. (The lollipop's
Gene box still offers them all, since it also draws non-coding variants.)

**Loaded on demand.** The card fetches the study's mutations only when you open it, and the mutation
pages share that one copy (`studyMutations()`).

## 4. Check your understanding

1. Why does nothing happen while you type, when the other cards apply each click at once?
2. The note says "of the N samples in your cohort with mutation data". Why does N matter for *none of*?
3. What would break if the card loaded the mutations on every page load instead?

## 5. Known limitations

- Rules in the banner still combine with AND only; OR works within one card's list.
- The card isn't in the filter strip on module pages (it can't be pinned).

## 6. Merge

```bash
git switch main
git merge --no-ff mut/genes-card     # includes every branch it's built on
```

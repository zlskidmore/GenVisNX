# Branch review: `mut/gene-sets`

> **What it adds:** choose which mutation types count in the lollipop plot, and select samples by
> several genes at once: any of (OR), all of (AND) or none of (NOT). Built on `web/favicon`.

## 1. Look at it

Open the demo's Oncoprint at TP53: <http://localhost:8800/mutation/?study=demo#gene=TP53>

1. **Types.** Click *Missense* in the lollipop legend. It's struck through, the missense lollipops leave,
   the sentence recounts (29 of 160 samples), and the button reads "29 with TP53 mutated (of the types
   shown)". Click *Not protein-changing* to hide the grey lollipops below the gene.
2. **Several genes.** In the "Several genes" row, type `TP53, KRAS`. The button reads
   "Use the 29: TP53 or KRAS mutated (not missense)". Change the menu to *all of*, then *none of*,
   and watch the number change. Type a gene that isn't there (`TPYO`) and it says so.
3. Click the button, then open Copy number: the banner reads the same, and the page shows those samples.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation/js/selection.js` | §1 the gene rule now holds `{ genes, which, classes }`; `samplesForGenes` (any/all/none); `geneSetLabel`; `readGeneList` |
| 2 | `web/mutation/js/lollipop-section.js` | `classesFromHash`, the legend's switches, the filter before `buildLollipop`, `renderGeneSet` |
| 3 | `web/mutation/mutation.css` | `.class-switch`, `.gene-set` |
| 4 | `web/mutation/test/selection.test.mjs` | The OR / AND / NOT truth table |

## 3. Concepts

**One rule, three ways to combine.** In R terms, make a sample × gene table of "has a mutation of the
chosen classes", then:

```r
any  <- rowSums(hits) > 0           # OR
all  <- rowSums(hits) == n_genes    # AND
none <- rowSums(hits) == 0          # NOT (among SEQUENCED samples only)
```

**The address stays readable and backwards-compatible.** `@mut:gene,TP53,with` still means what it
did. New forms: `@mut:gene,TET2+DNMT3A,with-all` and `…,with,missense+nonsense` (the browser shows
`+` as `%2B`).

**Synonymous was never "mutated".** The gene buttons have always counted protein-changing
classes only. What changes is that you can now count just some of them, e.g. truncating only.

**Mixing with other rules.** Rules in the banner still narrow each other (AND). For OR across genes,
use one "Several genes" rule rather than two gene buttons.

## 4. Check your understanding

1. TP53 *none of* with only nonsense switched on: is a sample with a TP53 missense in or out? Why?
2. Why does the legend build from *all* the gene's variants, not the filtered ones?
3. Why does the evaluator refuse a rule naming a gene not in the data, instead of ignoring that gene?

## 5. Known limitations

- The "Several genes" list isn't kept in the address, only the rule it makes.
- A clicked lollipop's "Use these samples" picks everyone at that position, whatever types are switched on
  (one position almost always has one type).
- The Oncoprint and network above still count every protein-changing class; the switches are the lollipop's.
- Rules in the banner combine only with AND; OR works within one gene rule.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/gene-sets      # includes every branch it's built on
```

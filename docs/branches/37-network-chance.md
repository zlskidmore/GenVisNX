# Branch review: `mut/network-chance`

> **What it adds:** a second kind of line on the Mutation network page, **Compared with chance**:
> pairs of genes that share more, or fewer, samples than luck would give. Plus a switch to leave
> out hypermutated samples. Built on `mut/network`.

## 1. Look at it

```bash
git switch mut/network-chance
python3 serve.py
```

Open <http://localhost:8800/mutation-network/?study=demo> and click **Compared with chance**.

- **No lines.** That's the honest answer for the demo at FDR < 10%. The sentence names the closest pair.
- Set **Line if** to **FDR < 25%**: KRAS–BRAF appears, dashed blue. They share 0 samples; chance says 6.5.
- Set it to **p < 0.05, uncorrected**: 41 lines. Now tick **Leave out hypermutated samples**: 7.
  Four samples out of 160 made almost all of them.
- Hover a line for its odds ratio, p and FDR. Open the table for the 50 strongest pairs.

## 2. Read the code in this order

| File | What to look for |
|---|---|
| `web/mutation-network/js/fisher.js` | Fisher's test and the FDR correction, written out |
| `web/mutation-network/js/network-data.js` | §3 which pairs get tested · §4 what counts as hypermutated |
| `web/mutation-network/js/main.js` | §2 the sentence for each outcome · the `draw` function |
| `web/mutation-network/js/network-plot.js` | `kind`: "less" lines don't pull the genes together |
| `web/mutation/js/mutation-page.js` | one line: the lollipop plot counts the same samples as the network |

## 3. The idea: test every pair, then correct

```r
fisher.test(table(mutA, mutB))$p.value     # one pair: is the overlap more or less than luck?
p.adjust(p, method = "BH")                 # all 435: what share of my hits would be false?
```

`fisher.js` gives R's answers (checked on 401 tables). R's `estimate` differs a little from our odds ratio: R's
is the conditional one; ours is the plain `(a × d) / (b × c)`.

Why correct? Test 435 pairs at p < 0.05 and luck alone can hand you about 20 "discoveries".

## 4. Check your understanding

1. With 50 genes instead of 30, KRAS–BRAF's p stays the same. What happens to its FDR, and why?
2. Why are genes in under 5% of samples left out of the tests?
3. How does one hypermutated sample make two unrelated genes look linked?

## 5. Known limitations

- **Exploratory.** Fisher assumes every sample is equally easy to mutate. Leaving out the far outliers
  helps but doesn't fix it; DISCOVER models it properly, and would belong in the Python engine.
- Mixed disease types can create or hide a link. Filter the cohort to one subtype and look again.
- "Hypermutated" is a statistical outlier (over Q3 + 3 × IQR), not a clinical threshold.
- Only the genes on screen are tested, so the gene count changes the FDR.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/network-chance      # includes every branch it's built on
```

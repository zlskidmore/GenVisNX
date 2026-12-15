# Branch review: `mut/select-samples`

> **What it adds:** choose samples by their mutations, and see them on every page. Until now only the Copy
> number page could do that. Built on `mut/help`.

## 1. Look at it

`python3 serve.py`, then open <http://localhost:8800/mutation/?study=demo#gene=TP53>.

1. Above the lollipop plot, click **63 with TP53 mutated**. The banner says so, and the page narrows.
2. Open **Copy number**: the same samples.
3. Back on the Oncoprint, click a lollipop, then **Use these 8 samples** in its details.
4. Remove a selection with its × in the banner.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation/js/selection.js` | The rules, and who each one picks |
| 2 | `web/mutation/test/selection.test.mjs` | Small examples |
| 3 | `web/mutation/js/use-samples.js` | The button |
| 4 | `web/shared/selections.js` §1 | The one line that tells every page about mutation rules |
| 5 | `web/mutation/js/mutation-source.js` §4 | `studyMutations`: loaded once, shared |

## 3. Concepts

**A rule, not a list.** The address holds `@mut:gene,TP53,with`, not 63 sample IDs. Each page works out who
that is, so links stay short and follow your data when it changes.

**"Without" means sequenced, and not mutated.** A sample with no mutation data is in neither group: we don't
know. In the demo, 63 + 97 = 160, the sequenced samples, not all 500.

**Selections narrow.** Two rules keep the samples that match both.

## 4. Check your understanding

1. Why does a page showing a VCF you opened have no buttons?
2. In the demo, why does "97 without" go to 0 once you've clicked "63 with"?

## 5. Known limitations

- **"Mutated" means protein-changing**, as on the Oncoprint. For a promoter mutation (*TERT*), use its lollipop.
- **No "either gene"**: rules can't be combined with OR.
- The Structural variants page follows selections, but can't make one.
- Other pages load the study's protein-changing mutations to follow a rule.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/select-samples      # includes every branch it's built on
```

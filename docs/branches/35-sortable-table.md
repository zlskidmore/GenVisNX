# Branch review: `web/sortable-table`

> **What it changes:** click any column name in the Cohort page's sample table to sort by
> it. Built on `web/full-width`.

## 1. Look at it

```bash
git switch web/sortable-table
python3 serve.py
```

Open <http://localhost:8800/?study=demo> and scroll to **Samples**.

- Click **purity**: ▲ lowest first. Again: ▼ highest first. Again: sample-sheet order.
  Samples with no purity stay at the bottom both ways.
- Click **DRAGEN** twice: the samples it failed on come first.
- Filter to Subtype B: the sort stays. It also survives a reload, until you close the tab.

```bash
node --test web/home/test/
```

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/home/sample-table.js` §1 | `sortRows`: the whole idea |
| 2 | `web/home/test/sample-table.test.mjs` | The table in the comment lets you check each answer by eye |
| 3 | `web/home/sample-table.js` §2, 3, 5 | Remembering the sort, the header buttons, the redraw |
| 4 | `web/index.html` §6 | `.sort-button`, `.sort-arrow` |

## 3. Concept: sort the row numbers, not the data

The table is drawn from a list of row numbers, so sorting reorders that list and nothing
else. In R:

```r
rows[order(purity[rows], na.last = TRUE)]
```

Every sort starts from the original list, so sample-sheet order is never lost, and no
filter or count can be affected.

A missing attribute always goes last. A caller status of "not run" doesn't: it's a status
of its own, so the order is profiled, failed, not run, and descending reverses all three.

## 4. Check your understanding

1. In `sortRows`, why are the two `null` checks not multiplied by `sign`?
2. Two samples have the same purity. Which comes first, and why?

## 5. Merge

```bash
git switch main
git merge --no-ff web/sortable-table      # includes every branch it's built on
```

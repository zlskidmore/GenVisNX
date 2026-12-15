# Branch review: `web/local-study`

> **What it changes:** your own data gets a folder git can't commit (`web/data/local/`),
> and `?study=local` makes every page read it. The demo works as before. Built on `main`.

---

## 1. Try it (5 minutes)

```bash
git switch web/local-study
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

- <http://localhost:8000/>: the demo, unchanged.
- <http://localhost:8000/?study=local>: an error saying it couldn't load
  `data/local/cohort.json`. That's right: you haven't made one yet.

Check that git really ignores the folder (it prints the rule that blocks it):

```bash
git check-ignore -v web/data/local/cohort.json
```

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/study.js` | The whole idea: `studyFile()` finds a study's files, `appUrl()` makes links that stay in it |
| 2 | `web/shared/test/study.test.mjs` | What a study name may and may not be |
| 3 | `.gitignore` | `web/data/*`, then `!web/data/demo/` to let the demo back in |
| 4 | The other JS diffs | One line each: a fixed demo path becomes `studyFile()`, a link becomes `appUrl()` |

## 3. Concepts

**Query string vs hash.** In `?study=local#cohort=tissue:primary`, the part after `?` says
*which data*; the part after `#` says *what you're looking at in it*.

**`--bind 127.0.0.1`.** Without it, Python's server answers anyone on your network. Fine
for a demo, not for patient data.

## 4. Check your understanding

1. Why does `studyFromSearch` refuse `../x`?
2. Why does `appUrl` leave `?study=` off for the demo?

## 5. Known limitations

- Pinned filters are remembered per browser, not per study.
- `?vcf=` and `?data=` still override one page, but the sidebar links don't carry them.

## 6. Merge

```bash
git switch main
git merge --no-ff web/local-study
```

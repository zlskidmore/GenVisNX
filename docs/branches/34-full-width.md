# Branch review: `web/full-width`

> **What it changes:** every page now fills the window beside the sidebar. CSS only.
> Built on `cn/min-size`.

## 1. Look at it

```bash
git switch web/full-width
python3 serve.py
```

Make the window wide and visit each page. Width at a 1920px window:

| Page | Before | Now |
|---|---|---|
| Cohort | 1180px | 1730px |
| Copy number (demo, whole genome) | 825px | 1730px |

Mutations fills the window too. On Structural variants, the circle keeps its 760px
maximum and is centred with its panel.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/scss/_layout.scss` | The `body.app > main` rule: the whole fix |
| 2 | `web/sv/index.html` | `.circos-body`: the circle and its panel, centred |
| 3 | The other three `index.html` files | Each lost its own `max-width` |

## 3. Concept: why Copy number was smaller than its own limit

`margin: 0 auto` centres a block, and the block still fills its parent up to `max-width`.
Inside a **grid**, it also makes the item shrink to fit its content. The plots size
themselves to the page, so they had no width of their own to hold it open, and the page
shrank to the width of its longest line of text. `chore/cleanup` introduced this.

## 4. Check your understanding

1. Why do paragraphs such as `.note` still have a `max-width`?

## 5. Merge

```bash
git switch main
git merge --no-ff web/full-width      # includes every branch it's built on
```

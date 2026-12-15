# Branch review: `mut/help`

> **What it adds:** a "?" beside each plot on the Oncoprint, Mutation network and Mutation landscape pages,
> opening a pop-up on how to read it, as on the Copy number page. Built on `mut/lollipop-zoom`.

## 1. Look at it

`python3 serve.py`, open each mutation page, and click **?** at a plot's top right. Esc, or a click outside,
closes it. Please read the words as well as the code: they make scientific claims.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/help.css` | The header: the HTML to copy for a new plot. The rules moved here from the Copy number page |
| 2 | `web/mutation/index.html`, `web/mutation-network/index.html`, `web/mutation-landscape/index.html` | The words, near the end |
| 3 | `web/mutation/js/lollipop-section.js` | The lollipop plot's help, written once for two pages |

## 3. Concepts

**Popovers need no JavaScript.** `popovertarget="help-oncoprint"` on a button opens the element with that
`id`, and the browser handles Esc, clicks outside, and staying on top.

**One Esc, two meanings.** On the Mutation landscape, Esc also returns to the whole genome, so `main.js`
first checks that no help is open.

**Also corrected:** guide 39 said nothing can be called in centromeres. In GRCh38, it can.

## 4. Check your understanding

1. Why is the lollipop's help in a `.js` file when the others are in HTML?

## 5. Known limitations

- The Structural variants page has no help yet.
- The words are fixed. If a rule changes (the 5% in the chance test, say), they have to be changed too.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/help      # includes every branch it's built on
```

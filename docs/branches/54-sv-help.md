# Branch review: `sv/help`

> **What it adds:** the "?" help pop-up on the Structural variants page, as on the other pages, in place of
> the instructions that were written out around the plot. Built on `sv/filters`.

## 1. Try it

Open Structural variants (`?study=demo` for the demo). Click the **?** in the plot's top-right corner: the
pop-up explains how to read the plot, how to use it, the filters, and what isn't drawn. **Esc**, a click
outside, or **Close** shuts it.

Around the plot, only short text is left:

| Where | Before | Now |
|---|---|---|
| Side panel, nothing hovered | Three sentences of instructions | "Hover a curve to see its details here." |
| Note under the plot | What colour and width mean, then what wasn't drawn | Only what wasn't drawn |
| Pair view headline | Ended with "Click a chromosome to unroll it alone." | The numbers only |

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/sv/index.html` | The `help-sv` pop-up at the end; the `.circos-main` wrapper holding the "?" |
| 2 | `web/shared/help.css` | Unchanged: how every page's "?" and pop-up look |
| 3 | `web/sv/js/sv-panel.js`, `web/sv/js/main.js` | The shorter hint and note |

## 3. Concepts

**No JavaScript for the pop-up.** It's the browser's own `popover`: the button names its pop-up with
`popovertarget`, and the browser opens it, closes it on Esc or an outside click, and puts it above the
page.

**Why a wrapper for the "?".** The plot (`#circos`) is marked `role="img"`, so a screen reader reads it as
one picture. A button inside it would be hidden. The "?" therefore sits beside it, in `.circos-main`.

**Esc does one thing at a time.** The page's own Esc (roll an unrolled chromosome back up) runs before
the browser closes the pop-up, so without a check it did both at once. It now steps aside while a help
pop-up is open, or while you're typing in a filter box, as the Copy number and Mutation landscape pages
already do.

**How-to vs. data.** Instructions moved into the pop-up; numbers stayed on the page. "Not shown: 47
filtered calls" describes *this* data, so it remains under the plot.

## 4. Check your understanding

1. With a chromosome unrolled and the help open, Esc closes the help but leaves the chromosome unrolled.
   Which line in `main.js` (§7, the keydown handler) makes that so, and why is it needed?
2. Where would you add a line to the help, and do you need to touch any JavaScript?

## 5. Known limitations

- The help text is written by hand. If a control changes, the pop-up must be updated with it.

## 6. Merge

```bash
git switch main
git merge --no-ff sv/help            # includes every branch it's built on
```

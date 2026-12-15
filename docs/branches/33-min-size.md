# Branch review: `cn/min-size`

> **What it changes:** a **Minimum size** box on the Copy number page. Gains and losses
> shorter than it aren't counted. Built on `web/study-first`.

## 1. Try it

```bash
git switch cn/min-size
python3 serve.py
```

Open Copy number, type `5` in **Minimum size**, press Enter. Nothing needs rebuilding.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/cn-portal/js/size-filter.js` | The whole rule, with a drawing of why it joins segments first |
| 2 | `web/cn-portal/test/size-filter.test.mjs` | §1: each case in a few lines |
| 3 | `web/cn-portal/js/cohort-view.js` | The recount when a size is set |
| 4 | `web/cn-portal/js/selection.js` | "Use these samples" remembers the size |

## 3. Concepts

**Measure the event, not the segment.** A deep 1 Mb piece inside a 15 Mb loss is kept:
it's part of a 15 Mb event.

**Label, don't delete.** Small calls get a filter label ("under 5 Mb"). The page already
knew how to leave out and outline filtered calls, so little else had to change.

## 4. Check your understanding

1. Why can't the page use the recurrence file the engine wrote when a size is set?
2. A sample has losses at 0–3 Mb and 4–7 Mb. With a 5 Mb minimum, what's counted?

## 5. Known limitations

- **It hides real focal events too**, such as a one-gene deletion or a focal amplification.
- **A gap splits an event.** Two long losses either side of a centromere are judged apart.
- **Large artifacts survive.** A false call longer than the minimum still counts. Masking
  centromeres and telomeres by position would be the next step.

## 6. Merge

```bash
git switch main
git merge --no-ff cn/min-size      # includes every branch it's built on
```

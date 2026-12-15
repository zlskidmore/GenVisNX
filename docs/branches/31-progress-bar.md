# Branch review: `cli/progress-bar`

> **What it changes:** `genvisnx-cn` and `genvisnx-cohort` show progress bars. Built on
> `chore/data-layout`.

## 1. Read it

1. `engine/genvisnx/progress.py`: the bar, about 30 lines of code.
2. `git diff chore/data-layout -- engine/genvisnx/cn_bundle.py`: using it is one word
   around a loop's list.

## 2. Concept: generators

`progress()` uses `yield`, so it's a **generator**: it gives out one item, pauses, and
carries on when the loop wants the next. That's how it can draw between items without the
loop knowing.

## 3. Check your understanding

1. Why does the bar go to stderr, and not where the results are printed?
2. What would you see in a log file if it didn't check `isatty()`?

## 4. Known limitations

- `genvisnx-cohort` finishes almost at once, so its bar just flashes to 100%.
- Between two bars there's a short pause with none (checking and counting the calls).

## 5. Merge

```bash
git switch main
git merge --no-ff cli/progress-bar      # after the branches it's built on
```

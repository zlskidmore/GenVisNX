# Branch review: `web/fish-demo`

> **What it adds:** a demo whose clones change over time, so the fish plot has stories to show. The demo
> sheet gets a `day` column. Subjects with a diagnosis and a relapse sample get one of four stories:
> a subclone **expands**, therapy **sweeps** one away, a subclone **emerges**, or the clones stay
> **stable**. It also brings two fixes to the subject section that the new demo showed up. Built on
> `web/clonal-subject` (guide 60).

## 1. Try it

Open `clonal/?study=demo` and pick a two-sample subject:

| Subject | What you'll see |
|---|---|
| `P369` | A sweep: clone 1 grows from 17% to 75%, while clone 4 is wiped out (29% → 0%) |
| `P008` | Emerges: clone 1 (*CBL*) goes from 1% to 75% by day 240 |
| `P416` | A sweep that clears a whole lineage: clone 1 and everything under it are gone by day 764 |
| `P082` | Stable: no subclone moves by more than 5 points |
| `P001` | Its relapse sample has **no day**, so only one sample is placed; the headline and note say so |

The Cohort page now has a **day** filter as well (a number range), which comes free from the new column.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/cn-portal/demo/make_demo.py` | `day_cell`: diagnosis 0, relapse 90–900 days, 8% blank |
| 2 | `web/clonal/demo/make_demo.py` | The header's stories, then `sizes_from_weights` and `sizes_over_time` |
| 3 | `web/clonal/js/clonal-data.js` (end) | `biggestChanges`: the rise *and* the fall |
| 4 | `web/clonal/js/subject-view.js` §3 | Labels above or below, cut when crowded |

## 3. Concepts

**Nested by construction.** The old demo drew each clone's CCF as a share of its parent's, one sample at
a time, with no memory between samples. The new one starts from **weights**: how many cells are that
clone and none of its children (PhyClone's `clonal_prev`). A clone's CCF is its own share plus all of its
descendants' shares, i.e. a sum down the tree. A sum that includes the child can't be smaller than the
child, so the nesting rule holds at every time point, whatever the story does to the weights. In R terms:
`ccf <- own + rowSums(own[descendants])`.

**A story is a change to the weights.** The relapse weights are the diagnosis weights with some drift
(×0.7–1.3), plus:
- **expands**: one subclone ×4–10.
- **sweeps**: the biggest subclone, and everything under it, goes to 0, and a survivor ×4–8.
- **emerges**: one clone that was ~0 at diagnosis gets a big weight.
- **stable**: drift only.

**Keeping the old demo where it mattered.** The gene bars and gene lists (guides 57–58) quote demo
subjects like P049. The old sizes used the generator's main random numbers, so removing them would shift
every gene that follows. They're still drawn and thrown away, and the new sizes use their **own** random
numbers, seeded per subject. I checked that every mutation's gene, clone and status is the same as before.
Only the CCFs changed. The CN generator does the same for `day`: its own seed, so re-running it changed
`cohort.csv` and nothing else.

**One real rounding case.** Rounding each clone's share to 2 decimals makes one demo parent overfilled by
0.01. That's exactly what PhyClone's rounding does on real data, so the fish plot's "shrunk to fit" note
now has a case to show.

**Two fixes the demo showed up (to the subject section from guide 60):**
- The headline named only the clone that changed most, so a sweep read as "clone 1 grows". It now names
  the biggest **rise** and the biggest **fall**, each if it's at least 5 points:
  "Clone 1 grows from 17% to 75%, while clone 4 shrinks from 29% to 0%".
- In a chain of four clones, the tree's labels overlapped. Labels now alternate above and below the
  nodes, level by level. A long gene list is cut to its first gene and a count (`TET2 +2`), and hovering
  shows the full list.
- The hover table listed samples in `cohort.csv` row order, with no headers. It now follows the fish's
  left-to-right order (`fishOrder` in `clonal-data.js`), with columns **#** (the fish's column),
  **Sample**, **When** (`day N`, "order only" when there are no days, or "no day") and **CCF**. A sample
  the fish couldn't place comes last, faded.

> **Without `day`, "the fish's order" is `cohort.csv`'s row order.** In a real sheet the baseline isn't
> always first (it could even be the last row). The table then matches the fish, but
> both are in sheet order until `day` is added.

## 4. Check your understanding

1. In the weights model, why can't a sweep leave a child alive when its parent is at 0? (Look at what
   the sweep does to descendants, and at how CCF is summed.)
2. Why does `biggestChanges` ignore changes under 5 points?
3. P001's relapse has no day. Why is that better than guessing day 365?

## 5. Exercises (optional)

- Add a fifth story, **relapse from a founder only**: every subclone goes to 0. Which existing story is it
  closest to? (Hint: P416.)
- Change `DAY_MISSING_RATE` to 0.5, re-run both generators and rebuild `cohort.json`. How many fish now
  have only one placed sample?

## 6. Known limitations

- **At most two samples per subject**, because that's how the demo sheet was made. The curve
  between samples only really shows when a subject has many more.
- The stories are made up, and the four kinds aren't drawn from anything real.
- The tree's label room is estimated at ≈7 px per character, not measured.

## 7. Merge

```bash
git switch main
git merge --no-ff web/fish-demo     # includes every branch it's built on
```

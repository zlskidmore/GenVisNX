# Branch review: `web/clonal-gene-panel`

> **What it adds:** click a gene's bar on the Clonal architecture page to list its subjects under the
> plot. For each mutation you see its status, its protein change, where its clone sits in the tree
> (`0 → 1 → 2`), and its CCF in each of the subject's samples. Built on `web/clonal-genes`.

## 1. Try it

```bash
python3 serve.py
```

Open <http://localhost:8800/clonal/?study=demo#gene=TET2>, or click any bar.

- **Click a bar** to select its gene. The row gets a ring, the readout keeps its numbers, and
  **See its N subjects ↓** scrolls to the list.
- **Click it again**, press **Esc**, or use **✕** to let go. The cohort filter stays.
- Subjects with **two TET2 hits** (P049, P055…) have a line for each, earliest first.
- Filter to **timepoint: relapse** on the Cohort page. Diagnosis samples in the CCF column turn grey:
  they're outside the cohort, but the tree was still built from them.
- **Hover a mutation** for its genomic position and PyClone-VI's certainty.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/clonal/js/clonal-data.js` | §6 `subjectsOfGene`, §7 `clonePath` |
| 2 | `web/clonal/test/clonal.test.mjs` | §6: the panel's order and the path |
| 3 | `web/clonal/js/gene-panel.js` | The picture in the header; `rowSpan` in §2; `ccfCell` in §3 |
| 4 | `web/clonal/js/main.js` | `onSelect`, `renderPanel`, and `showIdle`'s first branch |
| 5 | `web/clonal/js/gene-bars.js` | §2f: click, Enter and Space all select |

## 3. Concepts

**The selection lives in the address.** `#gene=TET2` means a link reopens the same list, Back undoes a
click, and a cohort change redraws the list for the new cohort. The page finds the gene among *all*
genes, not just the bars on screen, so raising **In ≥** past TET2 hides its bar but keeps its list open.

**Walking up a tree.** `trees.json` stores each clone's parent (`{"2": "1", "1": "0", "0": "root"}`),
which is how PhyClone's Newick file describes it too. To get the path down to clone 2, `clonePath` starts
at 2, steps to each parent until it reaches `root`, then reads the list backwards. If the file ever had a
loop, the walk would never end, so it stops and says so.

**`rowSpan`: one subject, several lines.** A subject with two hits gets one name cell spanning both of
its lines. Only the first line draws a top border, so the pair reads as one group. In R terms, it's a
`gt` table grouped by subject.

**Samples outside the cohort are greyed, not hidden.** The tree and its CCFs come from all of a subject's
samples (your Q6 choice). Hiding the rest would make a subclone that only appears at relapse look like it
came from nowhere.

**Keyboard too.** Each bar is a focusable button (`role="button"`, `aria-pressed`). Tab to a row and
press Enter or Space to select it.

## 4. Check your understanding

1. In the tree `((1)0,2)root;`, what does `clonePath` return for clone 1? What does the panel write in
   **In the tree**, and for clone 2?
2. P049 has TET2 at clone 0 and at clone 1. Which line decides P049's colour on the bar, and why?
3. Why does the panel look for the selected gene in `all` rather than in `rows`?
4. A sample's CCF bar is grey. Was that sample used to build the tree?

## 5. Exercises (optional)

- Sort the panel's subjects by CCF in their first sample instead of by name. Where would you change it?
  Write the test first.
- Add the number of clones in the subject's tree to the **In the tree** column, e.g. `0 → 1 (of 3)`.

## 6. Known limitations

- There's no per-subject view yet: clicking a subject doesn't open its tree or fish plot. The `day` column
  will make that possible.
- A long list (a common gene in a big cohort) isn't paged.
- The demo's CCFs are random, so one subject's samples aren't related over time.

## 7. Merge

```bash
git switch main
git merge --no-ff web/clonal-gene-panel   # includes every branch it's built on
```

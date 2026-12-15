# Branch review: `web/clonal-genes`

> **What it adds:** the Clonal architecture page. Each gene gets one bar: subjects whose mutation in it is
> clonal point right, subclonal point left. The page follows the cohort filter and has a `?` help
> pop-up. The module also joins the sidebar and the Cohort page. Built on `clonal/genes`.

## 1. Try it

**a. The demo** (no building needed; its files are committed):

```bash
python3 serve.py
```

Open <http://localhost:8800/clonal/?study=demo>. Hover a gene, switch **Most often clonal**, and try
**In ≥ 20**. Then pick a filter on the Cohort page and come back to see the bars move.

**b. Your study.** Build the clonal files (guide 56), then rebuild `cohort.json` with one more `--module`
(from `engine/`; keep your other modules):

```bash
uv run genvisnx-cohort ../data/study/cohort.csv --module cn=../data/study/cn-manifest.csv --module mut=../data/study/variant-manifest.csv --module sv=../data/study/sv-manifest.csv --module clonal=../web/data/study/clonal/samples.csv --name "My cohort" -o ../web/data/study/cohort.json
```

Restart `python3 serve.py`. **Clonal architecture** is now in the sidebar, and the Cohort page shows how
many samples have a tree.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/clonal/js/clonal-data.js` | The header's two rules; `countGenes`, then `barPieces` |
| 2 | `web/clonal/test/clonal.test.mjs` | The three-subject cohort; the two-hit test |
| 3 | `web/clonal/js/main.js` | §4 `render`: cohort → subjects → count → draw |
| 4 | `web/clonal/js/gene-bars.js` | §2 `update`: one scale for both sides; the keyed joins |
| 5 | `web/clonal/index.html` | §1 the colours; the help pop-up's words |
| 6 | `web/clonal/demo/make_demo.py` | `GENES`: the story the demo is built to tell |
| 7 | `engine/genvisnx/cohort.py`, `web/shared/nav.js`, `web/shared/study.js` | One line each: the module's name, icon and files |

## 3. Concepts

**A diverging bar.** The page asks one question with two answers, early or late, so the answers point
away from one line, and you compare lengths from a shared baseline. Both sides use **one scale**, so one
subject is the same width on either side. `barPieces` turns the four counts into `{from, to}` pieces in
subjects (left is negative); D3 only has to scale them.

**Counting is separate from drawing.** `clonal-data.js` has no D3 and no page, so the two rules you chose
are tested in Node on a cohort small enough to check by hand. In data.table terms, `countGenes` is
`m[, .(status = earliest(status)), by = .(gene, subject)][, .N, by = .(gene, status)]`.

**The cohort picks samples; the page counts subjects.** `subjectsInCohort` keeps a subject if any of its
samples passes the filter (your Q6 choice). The banner says how many subjects that leaves.

**Keyed joins make the bars move.** `.data(rows, d => d.gene)` matches each bar to its gene, not to its
position. When the cohort or the order changes, TET2's bar moves to TET2's new row and grows or shrinks,
instead of every bar being redrawn. The pieces are keyed by status the same way.

**The headline avoids small numbers.** A gene seen in 3 subjects can be 100% clonal by chance. The
headline compares genes in 10 or more subjects when there are at least two of them, and says so.

**The demo writes the engine's output directly.** Running the engine would need fake PhyClone folders
and a mutation bundle too big to commit. `make_demo.py` copies the status rule from `clonal_records.py`
instead, and its header says so.

## 4. Check your understanding

1. Subject P1 has samples S1 (Subtype A) and S2 (Subtype B). With the cohort filtered to Subtype B, is
   P1 on the page? Is its tree the one built from S2 alone?
2. Why does the x-axis show "10" on both sides of 0 rather than "-10" on the left?
3. What would the bars look like if each side had its own scale? Why would that mislead?
4. With **Most often clonal**, why is **In ≥ 3** the default rather than 1?

## 5. Exercises (optional)

- Add a third sort, "Most often subclonal". You only need to change `SORTS` and `chooseRows`. Write the
  test first.
- In `index.html`, change the co-founder colour from 40% to 60% blue. Is it still clearly a lighter
  version of clonal, in both light and dark mode?

## 6. Known limitations

- Hover only. Clicking a gene to list its subjects, their mutations and the CCF in each sample is the
  next branch, `web/clonal-gene-panel`.
- A number box being typed in isn't updated if the address changes elsewhere at the same time, as on the
  SV page.
- The demo's trees and CCFs are random, and samples from one subject aren't related over time. Fish plots
  will need a better demo.

## 7. Merge

```bash
git switch main
git merge --no-ff web/clonal-genes      # includes every branch it's built on
```

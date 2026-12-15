# Branch review: `cn/cnvkit-reader`

> **What it changes:** CNVkit `call.cns` files now reach the Copy number page, with one
> command. Built on `web/local-study`.

---

## 1. Try it with your data

**a. Put the files together** in `data/study/` (git-ignored), with two small tables.

`cn-manifest.csv` (paths are relative to this file):

```csv
sample_id,caller,file
S001,cnvkit,tumor1.call.cns
S002,cnvkit,tumor2.call.cns
```

A sample that's in `cohort.csv` but has no path here simply has no copy-number data. It
shows as "not run" and isn't counted.

`cohort.csv`. Only `subject` and `sample` are required; every extra column becomes a
filter. `sex` is worth adding: without it, chrX and chrY aren't counted.

```csv
subject,sample,tissue,sex
P001,S001,primary,XX
P002,S002,relapse,XY
```

**b. Build the page's files:**

```bash
git switch cn/cnvkit-reader
cd engine
uv run genvisnx-cn ../data/study/cohort.csv ../data/study/cn-manifest.csv --name "My cohort" -o ../web/data/study/cn
uv run genvisnx-cohort ../data/study/cohort.csv --module cn=../data/study/cn-manifest.csv --name "My cohort" -o ../web/data/study/cohort.json
```

**c. Look** (from the repository root), at <http://localhost:8800>:

```bash
python3 serve.py
```

**d. Check it:** find an event you already know, and compare it with CNVkit's own plot.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/cn_cnvkit.py` | One file → a table; then the same cleaning every caller gets |
| 2 | `engine/genvisnx/cn_recurrence.py` | The four counting steps |
| 3 | `engine/genvisnx/cn_bundle.py` | Which JSON files the page needs, and the command |
| 4 | `engine/tests/test_cn_cnvkit.py` | A cohort small enough to count by hand |
| 5 | `web/cn-portal/js/log2-panel.js` | The sample panel now copes with segments but no bins |

## 3. Concepts

**The call is `cn`, not `log2`.** Your second row has log2 −0.35 and cn 1. It's a loss
because *CNVkit* said 1 copy. We never pick a log2 cut-off ourselves.

**One sample, one vote.** CNVkit may split a loss into touching segments (cn 1, then
cn 0). They're merged before counting.

**Testing against a second opinion.** `test_recurrence_matches_the_demo` recounts 500
samples and must match the demo's files exactly.

## 4. Check your understanding

1. Why does a sample with no gains or losses still need a path in the manifest?
2. A male sample has cn 1 on chrX. Why isn't that a loss?
3. Why is a plain `.cns` file (no `cn` column) an error?

## 5. Known limitations

- **No dots in the sample panel.** Bins are in CNVkit's `.cnr` files, which aren't read yet.
- **Every gain or loss counts, however small.** `call.cns` has no filter column, so a 90 kb
  segment counts like a whole arm. Real data may look busy.
- **cn 3 and cn 10 are both "gain"**, and cn 1 and cn 0 are both "loss".
- **chrX/chrY trust CNVkit's sex settings.** If every sample gains or loses X, check how
  CNVkit was run. chrY is not counted in XX samples.
- **GRCh38 only.**

## 6. Merge

```bash
git switch main
git merge --no-ff web/local-study
git merge --no-ff cn/cnvkit-reader
```

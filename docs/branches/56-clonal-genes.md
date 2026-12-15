# Branch review: `clonal/genes`

> **What it adds:** `genvisnx-clonal`, which reads every subject's PhyClone folder, looks up each
> mutation's gene in the mutation bundle, and writes the files the clonal page will read. There's no
> page yet. Built on `clonal/records`.

## 1. Try it

**a. A manifest** (`data/study/clonal-manifest.csv`), with one row per subject. `dir` is the folder your
pipeline wrote, the one with `tree.nwk`, `mutations.tsv` and `.complete`:

```
subject_id,dir
SUBJ-0001,/Volumes/…/SUBJ-0001
SUBJ-0002,/Volumes/…/SUBJ-0002
```

A blank `dir` means that subject has no clonal data.

**b. Build** (from `engine/`). The mutation bundle must be built first, because the genes come from it:

```bash
uv run genvisnx-clonal ../data/study/cohort.csv ../data/study/clonal-manifest.csv --mut ../web/data/study/mut -o ../web/data/study/clonal
```

It prints the number of subjects, samples and mutations with a gene, and what it left out: mutations with
no gene, subjects with several founding clones, and folders without `.complete`.

**c. Look at the output** (it's JSON, so any text editor will do, or):

```bash
uv run python -c "import json; m = json.load(open('../web/data/study/clonal/mutations.json')); print(len(m)); print(m[0])"
```

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/clonal_bundle.py` | The header: the picture of the gene lookup |
| 2 | `engine/genvisnx/clonal_bundle.py` | §2 `read_gene_lookup`: a dict keyed by the site |
| 3 | `engine/genvisnx/clonal_bundle.py` | §3 `check_against_sheet`, then §5 `build` from top to bottom |
| 4 | `engine/genvisnx/clonal_bundle.py` | §4 `mutation_rows`: long → one row per mutation |
| 5 | `engine/tests/test_clonal_bundle.py` | The made-up cohort at the top; `make_mut_bundle` |

## 3. Concepts

**The gene is looked up by site.** `mutation_id` is `chrom:pos:ref:alt`, the same four things that
identify a row of `coding.tsv.gz`. `read_gene_lookup` builds a Python **dict** keyed by the tuple
`(chrom, pos, ref, alt)`. That's like a keyed data.table (`setkey(DT, chrom, pos, ref, alt)`): looking up
one key is instant, however big the table. The gene belongs to the site, not the sample, so the first
row for a site is kept and the rest are skipped.

**Only protein-changing mutations get a gene.** `coding.tsv.gz` holds only those, which is the same rule
as the oncoprint. A WGS run's intronic and intergenic mutations still shape the tree, but they aren't on
a gene's bar. They're counted in `skipped.no_gene` and printed, never dropped silently.

**One row per mutation, not per sample.** `mutations.tsv` is long (mutation × sample). The page wants
one row per mutation with its CCFs side by side, `"ccf": {"S1_base": 0.70, "S1_day90": 0.60}`, so this
is the `dcast()` step. Clone and status come from the first sample's row; `read_subject` has already
checked they're the same in every sample.

**The cohort sheet is the referee.** A sample in a subject's run must belong to that subject in
`cohort.csv`. If it doesn't, one person's mutations would land in another person's tree, so the command
stops with both names.

**`trees.json` is for later.** It holds each tree and every clone's `ccf` and `clonal_prev` per sample:
everything a fish plot needs except time, which is the `day` column you're adding to `cohort.csv`.

**`samples.csv` is a manifest for another command.** It lists every sample in a finished run, as
`sample_id,caller`, which is the shape `genvisnx-cohort` already reads. The next branch adds the clonal
module to the app, and then `--module clonal=../web/data/study/clonal/samples.csv` shows coverage on the
Cohort page. It waits until then so the sidebar never links to a page that doesn't exist yet.

## 4. Check your understanding

1. Your PyClone input has a mutation `chr4:105243567:C:T`, but the mutation bundle was built from VCFs
   that write the chromosome as `4`. Does the lookup still find it? Which function makes sure?
2. Why does the lookup skip a site it has already seen, instead of keeping the last one?
3. Subject S2 has three mutations, but `mutations.json` has two rows for S2. Where did the third go,
   and where is it counted?
4. What would go wrong on the page if the command didn't check that a run's samples belong to its
   subject?

## 5. Exercises (optional)

- Run it on your study. What fraction of mutations have a gene? Is that what you'd expect for WGS?
- Add a count of mutations per status to the printed summary (hint: `collections.Counter`).

## 6. Known limitations

- Genes come only from protein-changing mutations in the mutation bundle. A mutation that was filtered
  out of the VCFs but kept in the PyClone input has no gene.
- If the VCFs and the PyClone input write an indel differently (e.g. with and without the padding
  base), the lookup won't match it. Check `no_gene` against what you expect.
- Not in `cohort.json` yet (next branch).

## 7. Merge

```bash
git switch main
git merge --no-ff clonal/genes          # includes every branch it's built on
```

# Branch review: `clonal/ccf-files`

> **What it adds:** an optional `input` column in the clonal manifest: the file you gave PyClone-VI.
> From its read counts and copy number, `genvisnx-clonal` works out **each mutation's own CCF** and
> writes it, one subject per file pair, for the scatter (`docs/plans/clonal-scatter.md`). This includes
> mutations with no gene, and outliers. Nothing on screen yet: `web/clonal-scatter` draws it. Built on
> `docs/clonal-scatter-plan`.

## 0. Why the input file

PhyClone's `mutations.tsv` has a `ccf` per mutation, but it's the **clone's** CCF copied onto every
mutation. On real output, all clones with two or more gene mutations had identical CCFs within the
clone. A scatter of those would show one dot per clone, so the CCFs have to come from the reads.

```
subject_id,dir,input
SUBJ-0001,/Volumes/…/SUBJ-0001,/Volumes/…/SUBJ-0001.tsv
SUBJ-0002,/Volumes/…/SUBJ-0002,                ← no input: no scatter for this subject
```

The input's columns: `mutation_id sample_id ref_counts alt_counts major_cn minor_cn normal_cn`, plus an
optional `tumour_content`. Without it, purity is taken as 1, which is what PyClone-VI did too.

## 1. Try it

```bash
cd engine
uv run pytest -q tests/test_clonal_bundle.py
```

Add the `input` column to `data/study/clonal-manifest.csv` and re-run your `genvisnx-clonal` command.
`web/data/study/clonal/ccf/` appears, with a `.json` and a `.bin` per subject that has an input. The
command says how many subjects have a scatter, and how many input rows were for mutations PhyClone
didn't report (those are not drawn, because they have no clone).

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/clonal_bundle.py` §5b | `mutation_ccf`: reads + copy number → CCF |
| 1b | same | The picture of the byte layout, then `ccf_files` |
| 2 | same, `safe_name` | Subject IDs that can't be file names |
| 3 | same, `write_bundle` | Old `ccf/` files cleared first |
| 4 | `engine/tests/test_clonal_bundle.py` (end) | `read_back`: the bytes turned back into CCFs |

## 3. Concepts

**A mutation's CCF from its reads.** The share of reads carrying the mutation (VAF) depends on the share
of cells carrying it (CCF), on how many copies of the site those cells have, and on purity:

```
VAF = purity × CCF × m / (purity × (major + minor) + (1 − purity) × normal)
```

Solved for CCF, with `m` (copies carrying the mutation) = 1. If that gives more than 1, the mutation must
be on more copies (e.g. after copy-neutral LOH), so `m` becomes the nearest whole number, at most `major`.
The result is capped at 1. Worked example: 20 of 100 reads, two copies, purity 1 → 0.2 × 2 / 1 = **0.4**.
This is the usual quick estimate, not PyClone-VI's full model, which also weighs read depth. That makes it
a good check *on* the fit.

**Bytes, not text.** In JSON, `0.70` is 4–5 characters plus a comma. PhyClone writes 2 decimals, so
`round(ccf × 100)` fits in one **byte** (0–255) with nothing lost. 255 means "no CCF". At 50,000 mutations ×
10 samples that's 500 KB, and building it takes under a second. R analogy:
`writeBin(as.raw(round(ccf * 100)), con)`.

**Sample by sample.** The bytes are all of sample 1's mutations, then all of sample 2's. The page then
gets one sample's column with a single slice (`bytes.subarray(i * n, (i + 1) * n)`), which is all a
scatter of two samples needs.

**Column-wise JSON.** `{"mutation_id": [...], "clone": [...], "gene": [...]}`, one list per column, like a
data.table. It's in the same order as the bytes, so mutation *k* is entry *k* of every list and byte *k*
of each sample's block.

**Safe file names.** Subject IDs become file names, so `a/b` would create a folder. `safe_name` keeps
letters, digits and `. _ -`, and turns anything else into `_`. If two IDs clean to the same name, the
second gets `-2`. The manifest maps each subject to its file, so the page never guesses.

## 4. Check your understanding

1. 90 of 100 reads carry a mutation, at major 2 / minor 0 (CN-LOH). What CCF does `mutation_ccf` give,
   and what is `m`?
2. A mutation has CCF 0.005 in a sample. What byte is stored, and what does the page show?
3. Why are stale `ccf/*.bin` files deleted before writing?
4. Which byte holds mutation 3's CCF in sample 2, if there are 1,000 mutations?

## 5. Known limitations

- Rounds to 2 decimals (one byte).
- Purity is 1 unless the input has `tumour_content`. With real purity below 1, every CCF here is an
  underestimate, but evenly within a sample, so clones still separate.
- Input rows for mutations PhyClone didn't report are counted and left out.
- A subject's files are rewritten on every run, even if its folder didn't change.

## 6. Merge

```bash
git switch main
git merge --no-ff clonal/ccf-files
```

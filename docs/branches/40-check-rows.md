# Branch review: `mut/check-rows`

> **What it adds:** `genvisnx-mut` stops, and says why, when a VCF is malformed. Before, it reported
> "0 mutations" as if that were a result. Built on `mut/landscape`.

## 1. Try it

Run `genvisnx-mut` (guide 38, step 1b) on a VCF whose rows have fewer columns than its header:

```
error: /path/to/S001.vcf: a row has 9 columns, but the header has 11. Every row must have the header's columns.
```

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/mut_bundle.py` §3 | `read_mutations`: the check at the top of the loop |
| 2 | `engine/tests/test_mut_bundle.py` | The last section |

## 3. Concepts

**What was wrong.** A VCF's `#CHROM` line names its columns, and every row must have them all. In the
first real VCFs, the rows had lost their sample columns. The script took such short rows for blank lines
and skipped them.

**Why not read them anyway?** An earlier commit on this branch did: it assumed every row was a mutation in
the file's one sample. But a short row can also mean a file that was cut off mid-copy, and a guess would
hide that. Better to fix the file.

**Nothing is dropped silently.** Rows the sample doesn't carry are now counted, and finding no mutations
at all is an error. That check runs before the old output is touched.

## 4. Check your understanding

1. Why is a row with too *many* columns an error too?

## 5. Known limitations

- A valid VCF with no sample columns at all (in the header either) is still refused. The next branch, `mut/sites-only`, reads them.
- **Open a VCF…** on the pages reads VCFs with its own code, which doesn't have this check.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/check-rows      # includes every branch it's built on
```

# Branch review: `mut/sites-only`

> **What it adds:** `genvisnx-mut` reads VCFs with no sample columns ("sites-only" VCFs). Built on
> `mut/check-rows`.

## 1. Try it

Run `genvisnx-mut` on your study (guide 38, step 1b). It notes how many VCFs had no sample columns.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/mut_bundle.py` §3 | `choose_column` can return `None`: no column to read |
| 2 | `engine/genvisnx/mut_bundle.py` §5 | The error for a VCF that samples share |
| 3 | `engine/tests/test_mut_bundle.py` | The last section |

## 3. Concepts

**Sample columns are optional.** The VCF format needs only eight columns, CHROM to INFO. The manifest says
whose VCF it is, so every row is that sample's mutation.

**How this differs from a broken file.** Here the header and the rows agree that there are no samples. If
the header lists samples and the rows lack them, it's still an error (`mut/check-rows`).

## 4. Check your understanding

1. Why can't two samples share a VCF like this?
2. A row has two ALTs. Why are both counted?

## 5. Known limitations

- **No allele fractions**: they come from the sample column. The pages show "–".
- **Every row counts**, so the VCF must hold only that sample's somatic calls.
- **Open a VCF…** on the pages reads VCFs with its own code, which still needs sample columns.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/sites-only      # includes every branch it's built on
```

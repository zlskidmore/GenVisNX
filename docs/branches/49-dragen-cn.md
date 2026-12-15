# Branch review: `cn/dragen`

> **What it adds:** DRAGEN's copy-number VCFs (`<prefix>.cnv.vcf.gz`) on the Copy number page, next to
> CNVkit or on their own. Built on `mut/genes-card`.

## 1. Try it

**a. Add DRAGEN rows to your copy-number manifest** (the same file as CNVkit's; paths are relative to the
manifest's folder, or absolute):

```
sample_id,caller,file
SAMP-0002,cnvkit,cnvkit/SAMP-0002.call.cns
SAMP-0002,dragen,/Volumes/…/SAMP-0002.cnv.vcf.gz
```

A sample can have rows for both callers. Leave `file` empty for a sample DRAGEN wasn't run on.

**b. Rebuild** (from `engine/`). The first reads every caller in the manifest; the second tells the Cohort
page which samples have DRAGEN data. If your `genvisnx-cohort` command has more `--module` options, keep them.

```bash
uv run genvisnx-cn ../data/study/cohort.csv ../data/study/cn-manifest.csv --name "My cohort" -o ../web/data/study/cn
```

```bash
uv run genvisnx-cohort ../data/study/cohort.csv --module cn=../data/study/cn-manifest.csv --module mut=../data/study/variant-manifest.csv --name "My cohort" -o ../web/data/study/cohort.json
```

It prints one line per caller ("DRAGEN: 90 of 100 samples have copy-number data, …").

**c. Look:** on the Copy number page, choose DRAGEN in the caller menu. Click a sample: the panel shows
its log2 level, and DRAGEN's estimated purity beside its name.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/cn_dragen.py` | The header comment (which fields, and why); `read_dragen_vcf` |
| 2 | `engine/genvisnx/cn_bundle.py` | `READERS`, `callers_in`, `write_caller`: one loop over the manifest's callers |
| 3 | `engine/genvisnx/cn_cnvkit.py` | `read_samples` and `find_files` now take the caller's name |
| 4 | `engine/tests/test_cn_dragen.py` | The made-up cohort, and what each test pins down |

## 3. Concepts

**The VCF, not the GFF.** The VCF has named fields (`CN`, `MCN`, `SM`, `FILTER`) and every segment,
normal ones too. The GFF is a genome-browser export.

**CN decides; SM is only drawn.** On your tumour/normal runs, `CN` is the tumour's copy number corrected
for purity, so it says gain or loss. `SM` is raw depth against the normal baseline, *not* corrected: in a
tumour that's 25% pure, a one-copy loss is only log2(0.875) ≈ −0.19. So the one-sample panel's level can
look flat while the call is a clear loss. That's expected, and why the call never comes from the level.

**Coordinates: two kinds of row.** `END` is always the segment's last base. `POS` depends on `ALT`, as the
VCF rules say:

| Row | ALT | POS is | First base |
|---|---|---|---|
| Normal segment | `.` | the first base | `POS` |
| Gain, loss, … | `<DUP>`, `<DEL>`, `<CNV>` | the base *before* it (a "padding" base) | `POS + 1` |

So `start = first − 1`, `end = END`. The ID always holds the true first and last bases
(`DRAGEN:LOSS:chr1:1500001-1550000` with `POS` 1500000), and every row is checked against it. The first
real run found this: the reader at first assumed every row was like the `REF` one, and the check stopped
the build instead of shifting every gain and loss by a base.

**Missing values.** DRAGEN writes `NA` (as well as the standard `.`) for a value it couldn't estimate.
Both are read as missing. A segment with no `CN` can't be a gain or a loss, so it isn't counted; the
build prints how many segments that is (`note: DRAGEN: … have no copy number`), rather than hiding it.
A value that is neither a number nor missing stops the build, naming the file, line and field.

**Filters.** DRAGEN's `cnvQual`, `cnvLength`, `binCount` and `segmentMean` calls are kept, drawn outlined,
and not counted, as for any caller's filtered calls.

## 4. Check your understanding

1. A segment has CN 3 and SM 1.04. Gain, loss or neutral? Why might SM be so close to 1?
2. Why does the reader refuse a VCF with two sample columns instead of taking the first?
3. Where would a copy-neutral LOH segment (CN 2, MCN 0) show on the page today?

## 5. Known limitations

- **Copy-neutral LOH isn't drawn.** `minor_cn` is kept, but the page only knows gain, loss and neutral.
- DRAGEN's `HET` flag (a subclonal segment) is read but not kept.
- DRAGEN's depth tracks (bins) aren't read: the panel shows segments only, as for CNVkit.
- Germline-mode VCFs should read the same way (no purity line), but only tumour/normal ones have been seen.

## 6. Merge

```bash
git switch main
git merge --no-ff cn/dragen          # includes every branch it's built on
```

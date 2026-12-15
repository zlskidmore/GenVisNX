# The demo cohort

A **made-up** cohort, so a fresh clone has something to show. It's also the data many of the tests run on.

| | |
|---|---|
| Subjects | 48: 16 colorectal (CRC), 16 non-small cell lung (NSCLC), 16 melanoma |
| Samples | 60: six subjects were "sampled" three times (baseline, on treatment, progression) |
| Chromosomes | 2, 5, 7, 9, 12, 17, 18 |
| Labels | `SUBJ-0001`, `SAMP-0001`: numbered in a shuffled order, so they say nothing about the cancer |

## What's real and what isn't

- **Made up:** every subject, sample, read count, copy-number call, rearrangement and clone tree. Nothing was taken from,
  fitted to or checked against a private study.
- **Real, public reference:** the genome, the gene models (GENCODE v50), the cytobands (UCSC), and the coding
  variants, which are real positions annotated by Ensembl VEP (`variants.tsv`).
- **Roughly like the literature:** how often each gene is hit. The rates are round numbers in the neighbourhood of
  the TCGA papers on [colorectal](https://doi.org/10.1038/nature11252),
  [lung adenocarcinoma](https://doi.org/10.1038/nature13385) and
  [melanoma](https://doi.org/10.1016/j.cell.2015.05.044). **Don't use the demo to learn biology**: 16 subjects per
  cancer is far too few, and some rare events are over-represented so there's one to look at.

## Why only seven chromosomes

Gene models are the biggest part of the demo. Seven chromosomes (protein-coding genes only) are about a third of
the genome's, and hold most of the best-known genes of these cancers:

| Chromosome | Genes |
|---|---|
| 2 | ALK, EML4 (the fusion), ACVR2A, MSH6 |
| 5 | APC, TERT |
| 7 | EGFR, MET, BRAF, RAC1 |
| 9 | CDKN2A |
| 12 | KRAS, CDK4, MDM2 |
| 17 | TP53, NF1, ERBB2, RNF43 |
| 18 | SMAD4 |

**What that leaves out:** NRAS (chr1), PIK3CA (chr3), PTEN (chr10), STK11 and KEAP1 (chr19), among others. So
a melanoma with no driver here isn't a mystery: in a real cohort many would be NRAS-mutant.

## The files

| File | What it is |
|---|---|
| `make_cohort.py` | Invents the cohort, writes the callers' files to `data/demo/`, and runs the `genvisnx-*` tools on them |
| `variants.tsv` | The variants it can use: the hotspots, and random coding changes for the passengers |
| `fetch_variants.py` | How `variants.tsv` was made (asks Ensembl; you don't need to run it) |

## Change it

Edit the rates at the top of `make_cohort.py`, then, from `engine/`:

```bash
uv run python ../demo/make_cohort.py
```

A test (`engine/tests/test_demo.py`) remakes the demo and fails if the committed files don't match.

The gene files come from the same tool as for your own data, limited to the demo's chromosomes:

```bash
python3 web/cn-portal/tools/make_annotation.py --types protein_coding \
    --chroms chr2,chr5,chr7,chr9,chr12,chr17,chr18 \
    --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \
    --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \
    --out web/data/demo/annotation/GRCh38
```

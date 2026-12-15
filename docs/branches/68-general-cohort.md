# Branch review: `demo/general-cohort`

> **What it adds:** a new demo cohort, made from scratch: colorectal cancer, non-small cell lung cancer
> and melanoma, with generic labels, on seven chromosomes. A fresh clone shows it with no setup, and the
> tests use it too. Built on `demo/remove`.

## 1. Try it

```bash
python3 serve.py
```

| Page | Look for |
|---|---|
| Cohort | Three cancers; the "synthetic data" badge |
| Copy number | chr7 gained, chr18 and 9p lost. Filter to one cancer and watch the profile change |
| Oncoprint → lollipop | KRAS at G12/G13, BRAF at V600, EGFR L858R and exon 19 |
| Structural variants | chr2: EML4–ALK. Click a chr2–chr7 curve: HIP1–ALK |
| Clonal architecture | The six subjects with three samples: one clone shrinks on treatment, another takes over |

## 2. Why seven chromosomes

The gene files are the big part. All 24 chromosomes (with lncRNAs) are 11 MB; protein-coding genes on these
seven are 2 MB. That's small enough to commit, so a fresh clone needs no download and no build step.

The pages draw only those seven, rather than 24 with most of them empty: an empty chromosome would look
like "nothing happens there" when the truth is "not in this data". That works for real data as well:
`genvisnx-cn`, `genvisnx-mut` and `genvisnx-sv` now take `--chroms` (for a gene panel, say).

## 3. Read in this order

| # | File | What to look for |
|---|---|---|
| 1 | `demo/README.md` | What's made up and what's real |
| 2 | `demo/make_cohort.py` | §1 the rates; §5 what happens to a subject; §7 how clone + copies + purity become read counts |
| 3 | `engine/genvisnx/genome.py` | `chroms_from_text()` and `genome_layout(chroms=…)` |
| 4 | `web/shared/study.js` | `defaultStudy()` (yours if built, else the demo) and `annotationPath()` |
| 5 | `engine/tests/test_demo.py` | Remakes the whole demo and compares it with the committed files |

## 4. Concepts

- **A seeded generator** (`random.Random(20)`, like `set.seed(20)`): random, but the same every time. That's
  what lets a test compare the committed files with a fresh run.
- **Exact counts, not coin flips.** With 16 subjects, "50% each" could easily give 4 or 12. So a rate becomes a
  count first (8 of 16), and chance only picks *which* subjects.
- **Expected VAF** = purity × CCF × mutated copies ÷ (purity × tumour copies + (1 − purity) × 2). The reads are
  then drawn from it, so the clonal page's CCFs have to be worked back out, as with real data.

## 5. Known limits

- NRAS, PIK3CA, PTEN, STK11 and KEAP1 aren't on these chromosomes.
- Passengers outside coding exons have REF = `N`: their positions are invented and we don't look up the base.
- The demo's gene files cover its seven chromosomes only. If you open your own VCF on top of the demo, genes
  elsewhere have no lollipop until you make the full gene files and build a study.

## 6. Check yourself

1. Why would a melanoma in the demo have no BRAF, NF1 or other driver? (Hint: chr1.)
2. `test_demo.py` unzips the `.gz` files before comparing them. Why not compare the bytes?
3. A founder mutation in a sample of purity 0.5, two normal copies: what VAF do you expect?

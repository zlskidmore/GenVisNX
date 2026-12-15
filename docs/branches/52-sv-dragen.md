# Branch review: `sv/dragen`

> **What it adds:** your own structural variants on the Structural variants page, from one DRAGEN (or
> Manta) SV VCF per sample. Built on `track/band-colours`.

## 1. Try it

**a. A manifest** (`data/study/sv-manifest.csv`), like the others. `sample_id` must be the **tumour's**
name, as in the VCF's `#CHROM` line (your copy-number manifest's IDs should be the same):

```
sample_id,caller,file
SAMP-0002,dragen,/Volumes/…/SAMP-0002.sv.vcf.gz
```

If a VCF names the tumour differently, add a `vcf_sample` column with the name it uses. Leave `file`
empty for a sample with no SV calls run.

**b. Build** (from `engine/`). The first writes the page's events; the second adds the SV page to the
sidebar and the Cohort page. Keep your other `--module` options.

```bash
uv run genvisnx-sv ../data/study/sv-manifest.csv -o ../web/data/study/sv.json
```

```bash
uv run genvisnx-cohort ../data/study/cohort.csv --module cn=../data/study/cn-manifest.csv --module mut=../data/study/variant-manifest.csv --module sv=../data/study/sv-manifest.csv --name "My cohort" -o ../web/data/study/cohort.json
```

It prints how many samples, calls and events, the file's size, and what was left out (filtered,
insertions, off chr1-22/X/Y).

**c. Look:** restart `python3 serve.py` and open Structural variants. Under the title, the source reads
"sv.json (one VCF per sample)".

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/sv_bundle.py` | The header; `read_events` (§3) next to `parseSvVcf` in `web/sv/js/sv-vcf.js` |
| 2 | `engine/genvisnx/sv_bundle.py` | `merge_same_events` (§4) |
| 3 | `engine/tests/test_sv_bundle.py` | The made-up cohort; `test_same_events_as_the_page` |
| 4 | `web/sv/js/main.js` | `loadPrepared`, `loadStudy` |
| 5 | `serve.py` | `log_error`: the `X-Optional` header |

## 3. Concepts

**Why JSON, not one merged VCF.** A merged VCF needs a column per sample, nearly all `.`, on every
row. The page only needs its list of events, so the engine writes that, in the same shape the
page's own VCF reader returns. Everything after loading is unchanged.

**The tumour's column only.** Your VCFs have two sample columns, the normal and the tumour. These calls
are somatic and have no `GT`, so the page's rule is "any supporting read (PR or SR) makes a carrier". With
both columns read, a normal with one stray read would count as a carrier. The engine picks the column
named like `sample_id` (the same rule as the mutation bundle) and stops with an error if there isn't one,
rather than guessing.

**IDs repeat across files.** DRAGEN numbers records per run, so `DRAGEN:BND:100:…` can be in many
samples. A translocation's two records are paired within each file, and each event's key says whose it
is (`SAMP-0001/DRAGEN:BND:…`).

**The same SV in several samples is one event.** Same type and the same two breakpoints to the base
become one event with several carriers, as in a jointly called VCF. A translocation can be kept from
either side in different files, so its ends are compared as a pair. The line width (samples sharing the
exact event) means what it says. Nearby but not identical breakpoints stay separate events.

**One rule set, checked twice.** `read_events` copies `parseSvVcf` step by step. A test runs the page's
JS reader on the same file through `node` and checks both give identical events.

**What's left out**, as before: FILTER not PASS (e.g. `MaxDepth`, `SystematicNoise`, `MinSomaticScore`),
insertions (one breakpoint), and calls off chr1-22/X/Y.

**A quiet 404.** A study without `sv.json` (the demo) reads its `sv.vcf` instead. The page asks for
`sv.json` with the header `X-Optional: 1`, and `serve.py` doesn't print that 404.

## 4. Check your understanding

1. A PASS deletion has `PR 20,3:15,2` in the normal and `18,0:12,0` in the tumour. Is it drawn? Why?
2. Sample A's VCF keeps a translocation's chr9 record, sample B's its chr22 record. Why do they still
   merge?
3. Why does the engine stop on a tumour/normal VCF whose columns don't match `sample_id`, instead of
   taking the second column?

## 5. Known limitations

- `SOMATICSCORE`, `CONTIG`, `HOMSEQ` and the other INFO fields aren't kept.
- Breakpoints a few bases apart in different samples are separate events (no fuzzy matching).
- DRAGEN's single breakends (ALT like `C.`) and insertions aren't drawn: they have no partner.
- `sv.json` is plain JSON. For a large cohort, check the size the command prints.

## 6. Merge

```bash
git switch main
git merge --no-ff sv/dragen          # includes every branch it's built on
```

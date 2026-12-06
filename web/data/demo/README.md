# web/data/demo: the synthetic cohort for the home page

**Nothing here is real data.** All the files describe the same 500 made-up samples
the copy-number demo uses. The mutation VCF covers 160 of them.

| File | Made by | What it is |
|---|---|---|
| `cohort.csv` | `web/cn-portal/demo/make_demo.py` | The sample sheet: subject, class, tissue, timepoint, sex, purity (a number, a few blank), site (12 values) |
| `cn-manifest.tsv` | `web/cn-portal/demo/make_demo.py` | Which samples each CN caller profiled or failed |
| `cohort.json` | the engine: `genvisnx-cohort` | The sheet and both manifests joined; what the home page loads |
| `mut-manifest.tsv` | `web/mutation/demo/make_demo.py` | Which samples are in the mutation VCF (160 profiled, 6 failed); puts Mutations in the sidebar |
| `sv-manifest.tsv` | `web/sv/demo/make_demo.py` | Which samples are in the SV VCF (140 profiled, 5 failed); puts Structural variants in the sidebar |
| `sv.vcf` | `web/sv/demo/make_demo.py` | A Manta-style SV VCF for 140 of the samples, with planted BCR-ABL1, TMPRSS2-ERG, MYC-IGH, EML4-ALK, CDKN2A deletions and one chromothripsis sample. **Not committed**: run the script |
| `mutations.vep.vcf` | `web/mutation/demo/make_demo.py` | A VEP-annotated VCF for 160 of the samples, for the mutation page. **Not committed** (`.gitignore` blocks `*.vcf`): run the script to make it |

## Rebuild

From the repository root:

```bash
python3 web/cn-portal/demo/make_demo.py
python3 web/mutation/demo/make_demo.py
python3 web/sv/demo/make_demo.py
```

The mutation demo places its variants on real gene structures, so it needs the gene files
first (made once from the GTF in `data/annotation/`; the CN page's track uses them too):

```bash
python3 web/cn-portal/tools/make_annotation.py \
    --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \
    --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \
    --out web/cn-portal/data/annotation/GRCh38
```

Then from `engine/`:

```bash
uv run genvisnx-cohort ../web/data/demo/cohort.csv --module cn=../web/data/demo/cn-manifest.tsv --module mut=../web/data/demo/mut-manifest.tsv --module sv=../web/data/demo/sv-manifest.tsv --name "Synthetic demo cohort" --synthetic -o ../web/data/demo/cohort.json
```

`engine/tests/test_cohort.py` rebuilds `cohort.json` from the sheet and the two manifests and fails
if the committed copy is out of date, so the files can't drift apart.

# Branch review: `mut/prepare`

> **What it adds:** `genvisnx-mut`, a command that turns a cohort's VEP-annotated VCFs (whole
> genome or exome) into small files the mutation pages can load. A browser can't open gigabytes of
> VCF. Built on `mut/network-chance`.

## 1. Try it with your data

**a.** `data/study/mut-manifest.csv` (paths are relative to it):

```csv
sample_id,caller,file
S001,vep,vcfs/S001.vep.vcf.gz
S002,vep,vcfs/S002.vep.vcf.gz
```

Several samples in one VCF? Give them the same file. Tumour/normal VCFs usually work as they are; if
the command asks which column is the tumour, add a `vcf_sample` column with its name.

**b.** Build. The second command is the one you already run, with mutations added:

```bash
cd engine
uv run genvisnx-mut ../data/study/mut-manifest.csv -o ../web/data/study/mut
uv run genvisnx-cohort ../data/study/cohort.csv --module cn=../data/study/cn-manifest.csv --module mut=../data/study/mut-manifest.csv --name "My cohort" -o ../web/data/study/cohort.json
```

**c.** `python3 serve.py` from the repository root: Oncoprint and Mutation network are in the sidebar.

**Use somatic VCFs.** Germline variants in the file would be counted as mutations.

### Or with the demo

```bash
python3 web/mutation/demo/make_genome_demo.py
cd engine
uv run genvisnx-mut ../data/demo/mut-vcfs/manifest.csv -o ../web/data/demo/mut
```

The pages should look as before, but a lollipop plot now has background mutations below the gene.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `engine/genvisnx/mut_bundle.py` | The header, then §5: two passes, so memory stays small |
| 2 | `engine/tests/test_mut_bundle.py` | `built`: three samples you can count by eye |
| 3 | `web/mutation/js/mutation-source.js` | One shape for both kinds of data, so the pages don't care |
| 4 | `web/mutation/js/vcf.js` §5 | The transcript fix (below) |
| 5 | `web/mutation/demo/make_genome_demo.py` | The story planted in the demo |

## 3. Concepts

**Streaming.** `fread()` loads a whole file. This reads one line, writes what it needs, forgets it. So
2 million mutations took 19 seconds and 245 MB of memory.

**Tiles.** A lollipop plot needs the variants near one gene. They're cut into 1 Mb pieces, like the
squares of an online map, and the page fetches one or two.

**A bug fixed on the way.** One mutation can be missense in your gene and "upstream" of the next gene's
canonical transcript. We took whichever VEP listed first, so a missense change could vanish from the
oncoprint. Now the most severe wins. Nothing in the demo changes.

## 4. Check your understanding

1. Why is `manifest.json` written last?
2. A variant far from any gene is in `landscape.bin` but not in `variants/`. Why is that enough?
3. What would happen to the counts if `choose_column` guessed wrong?

## 5. Known limitations

- **GRCh38 only.** A VCF whose header says otherwise is refused.
- **No allele fraction without `AD`.** Strelka's calls are read, but their fraction shows as "–".
- **Re-run it when your VCFs change.** The pages don't notice on their own.
- If a study has both `mut/` and `mutations.vep.vcf`, the pages use `mut/`.

## 6. Merge

```bash
git switch main
git merge --no-ff mut/prepare      # includes every branch it's built on
```

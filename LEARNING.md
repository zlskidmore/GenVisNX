# Learning roadmap

This is the map. Work top to bottom and tick boxes as you go.

---

## One-time setup (about 10 minutes)

1. **Install uv.** It manages Python versions and packages, roughly like `renv` plus `rig` in R.
   ```bash
   brew install uv
   ```
2. **Install the engine's dependencies.** uv downloads Python 3.12 automatically.
   ```bash
   cd engine
   uv sync
   ```
3. **Install an editor.** VS Code with the "Python" extension (by Microsoft) works well.
   Open the `GenVisNX` folder and pick `engine/.venv` as the interpreter when it asks.
4. **Check that it works.**
   ```bash
   uv run python -c "import polars, cyvcf2; print('ready')"
   ```

---

## How every step works

Every file in `engine/genvisnx/` starts with a header block describing the step:
the **goal**, what **you'll learn**, the **R analogy**, and **docs** links.
Inside each function, numbered comments walk you through the pieces.
The function ends with `raise NotImplementedError(...)`: delete that line once you've written the code.

The loop:

```
 1. Read the header block of the step's file
 2. Run that step's test  → it fails (red). That's expected.
 3. Fill in the code, one numbered comment at a time
 4. Re-run the test       → repeat until it passes (green)
 5. Ask Claude to review it ("review my step 1.3")
 6. Tick the box below
```

Run one step's tests:

```bash
cd engine
uv run pytest -k step_1_3 -v
```

Run everything: `uv run pytest -v`

The tests run against `data/test/tiny.vcf`, a small hand-made VCF (synthetic, no patient data)
with 5 records chosen to include the tricky cases: a multiallelic site, an insertion, a deletion,
a filtered call, and a missing sample. Open it and read it. It's short.

**When you're stuck:** read the error from the bottom up (Python puts the real cause last),
then ask Claude for a **hint**, not the answer, unless you want the answer.

---

## Branch workflow: Claude builds, you review and merge

Each feature lives on its own branch, with a review guide in `docs/branches/`.
`main` only changes when **you** merge. The overall copy-number plan is in
[docs/plans/cn-portal.md](docs/plans/cn-portal.md).

```bash
git branch                          # list branches (* = the one you're on)
git switch cn/records               # check one out to try it
git diff main...cn/records          # everything the branch changes
git log main..cn/records            # its commits
git switch main && git merge --no-ff cn/records   # accept it
```

| Branch | Review guide | Status |
|---|---|---|
| `cn/records` | [docs/branches/01-cn-records.md](docs/branches/01-cn-records.md) | ready for review |
| `web/cn-portal-genome` | [docs/branches/02-cn-portal-genome.md](docs/branches/02-cn-portal-genome.md) | ready for review (built on `cn/records`) |
| `web/cn-portal-select` | [docs/branches/03-cn-portal-select.md](docs/branches/03-cn-portal-select.md) | ready for review (built on the one above) |
| `web/cn-portal-sample` | [docs/branches/04-cn-portal-sample.md](docs/branches/04-cn-portal-sample.md) | ready for review (built on the one above) |
| `web/cn-portal-overview` | [docs/branches/05-cn-portal-overview.md](docs/branches/05-cn-portal-overview.md) | ready for review (built on the one above) |
| `web/cn-portal-readout` | [docs/branches/06-cn-portal-readout.md](docs/branches/06-cn-portal-readout.md) | ready for review (built on the one above) |
| `web/cn-portal-window` | [docs/branches/07-cn-portal-window.md](docs/branches/07-cn-portal-window.md) | ready for review (built on the one above) |
| `cohort/records` | [docs/branches/08-cohort-records.md](docs/branches/08-cohort-records.md) | ready for review (built on the one above). Plan: [docs/plans/cohort-home.md](docs/plans/cohort-home.md) |
| `web/app-shell` | [docs/branches/09-app-shell.md](docs/branches/09-app-shell.md) | ready for review (built on the one above) |
| `web/cohort-filter` | [docs/branches/10-cohort-filter.md](docs/branches/10-cohort-filter.md) | ready for review (built on the one above) |
| `web/cn-portal-cohort` | [docs/branches/11-cn-portal-cohort.md](docs/branches/11-cn-portal-cohort.md) | ready for review (built on the one above) |
| `web/cohort-summary` | [docs/branches/12-cohort-summary.md](docs/branches/12-cohort-summary.md) | ready for review (built on the one above) |
| `cohort/csv-numeric` | [docs/branches/13-csv-numeric.md](docs/branches/13-csv-numeric.md) | ready for review (built on the one above) |
| `web/filter-cards` | [docs/branches/14-filter-cards.md](docs/branches/14-filter-cards.md) | ready for review (built on the one above) |
| `web/filtered-banner` | [docs/branches/15-filtered-banner.md](docs/branches/15-filtered-banner.md) | ready for review (built on the one above) |
| `web/cn-selection` | [docs/branches/16-cn-selection.md](docs/branches/16-cn-selection.md) | ready for review (built on the one above) |
| `mut/oncoprint` | [docs/branches/17-mut-oncoprint.md](docs/branches/17-mut-oncoprint.md) | ready for review (built on the one above). First mutation page: oncoprint from a VEP VCF |
| `web/pinned-filters` | [docs/branches/18-pinned-filters.md](docs/branches/18-pinned-filters.md) | ready for review (built on the one above). Pin filters to every module page |
| `mut/oncoprint-transitions` | [docs/branches/19-oncoprint-transitions.md](docs/branches/19-oncoprint-transitions.md) | ready for review (built on the one above). Staged, cascading D3 transitions |
| `style/palette` | [docs/branches/20-style-palette.md](docs/branches/20-style-palette.md) | ready for review (built on the one above). Website palette in Sass, light + dark |
| `style/type-icons` | [docs/branches/21-type-icons.md](docs/branches/21-type-icons.md) | ready for review (built on the one above). Playfair + Inter, Font Awesome nav icons, page title rule |
| `web/cohort-sections` | [docs/branches/22-cohort-sections.md](docs/branches/22-cohort-sections.md) | ready for review (built on the one above). Elbow section heading; Cohort page in three sections |
| `web/analysis-sections` | [docs/branches/23-analysis-sections.md](docs/branches/23-analysis-sections.md) | ready for review (built on the one above). Section headings on Copy number and Mutations |
| `mut/lollipop` | [docs/branches/24-mut-lollipop.md](docs/branches/24-mut-lollipop.md) | ready for review (built on the one above). Click a gene in the oncoprint: a lollipop plot on its GTF gene model, non-coding variants below, a side panel per site |
| `web/theme-toggle` | [docs/branches/25-theme-toggle.md](docs/branches/25-theme-toggle.md) | ready for review (built on the one above). Light / dark switch in the sidebar, remembered across pages |
| `chore/cleanup` | [docs/branches/26-cleanup.md](docs/branches/26-cleanup.md) | ready for review (built on the one above). Shared helpers (dom.js, format.js), shared page CSS, missing comments |
| `sv/circos` | [docs/branches/27-sv-circos.md](docs/branches/27-sv-circos.md) | ready for review (built on `docs/readme`). Structural variants: a circos plot from a Manta-style VCF, a hover panel with read support and genes, click a chromosome to unroll it, zoom in to genes and numbered exons, and see which exons a fusion joins; click a translocation to unroll both its chromosomes |
| `web/local-study` | [docs/branches/28-local-study.md](docs/branches/28-local-study.md) | ready for review (built on `main`). Your own data in a git-ignored folder, opened with `?study=local` |
| `cn/cnvkit-reader` | [docs/branches/29-cnvkit-reader.md](docs/branches/29-cnvkit-reader.md) | ready for review (built on the one above). CNVkit `call.cns` files → the Copy number page; includes the planned `cn/exact-recurrence` |
| `chore/data-layout` | [docs/branches/30-data-layout.md](docs/branches/30-data-layout.md) | ready for review (built on the one above). Inputs in `data/`, built files in `web/data/`; toy data in `data/demo/`, yours in `data/study/` |
| `cli/progress-bar` | [docs/branches/31-progress-bar.md](docs/branches/31-progress-bar.md) | ready for review (built on the one above). Progress bars for `genvisnx-cn` and `genvisnx-cohort` |
| `web/study-first` | [docs/branches/32-study-first.md](docs/branches/32-study-first.md) | ready for review (built on the one above). The app opens your study, not the demo; `serve.py` starts it with no stale files |
| `cn/min-size` | [docs/branches/33-min-size.md](docs/branches/33-min-size.md) | ready for review (built on the one above). Copy number: a minimum size for gains and losses |
| `web/full-width` | [docs/branches/34-full-width.md](docs/branches/34-full-width.md) | ready for review (built on the one above). Every page fills the window |
| `web/sortable-table` | [docs/branches/35-sortable-table.md](docs/branches/35-sortable-table.md) | ready for review (built on the one above). Sort the sample table by any column |
| `mut/network` | [docs/branches/36-mut-network.md](docs/branches/36-mut-network.md) | ready for review (built on the one above). Mutation network: a force diagram into the lollipop plot; Mutations is now Oncoprint |
| `mut/network-chance` | [docs/branches/37-network-chance.md](docs/branches/37-network-chance.md) | ready for review (built on the one above). Mutation network: lines for more or less overlap than chance (Fisher + FDR); leave out hypermutated samples |
| `mut/prepare` | [docs/branches/38-mut-prepare.md](docs/branches/38-mut-prepare.md) | ready for review (built on the one above). `genvisnx-mut`: whole-genome or exome VCFs → the mutation pages' files |
| `mut/landscape` | [docs/branches/39-mut-landscape.md](docs/branches/39-mut-landscape.md) | ready for review (built on the one above). Mutation landscape: mutation burden along the genome, by type, with a window-size slider |
| `mut/check-rows` | [docs/branches/40-check-rows.md](docs/branches/40-check-rows.md) | ready for review (built on the one above). `genvisnx-mut` stops at a malformed VCF instead of reporting 0 mutations |
| `mut/sites-only` | [docs/branches/41-sites-only.md](docs/branches/41-sites-only.md) | ready for review (built on the one above). `genvisnx-mut` reads VCFs with no sample columns |
| `mut/lollipop-zoom` | [docs/branches/42-lollipop-zoom.md](docs/branches/42-lollipop-zoom.md) | ready for review (built on the one above). Lollipop plot: drag to zoom in, with the whole gene underneath |
| `mut/help` | [docs/branches/43-mut-help.md](docs/branches/43-mut-help.md) | ready for review (built on the one above). A "?" beside each mutation plot: how to read it |
| `mut/select-samples` | [docs/branches/44-select-samples.md](docs/branches/44-select-samples.md) | ready for review (built on the one above). Choose samples by mutated gene or lollipop, for every page |
| `mut/select-region` | [docs/branches/45-select-region.md](docs/branches/45-select-region.md) | ready for review (built on the one above). Mutation landscape: use the samples with a mutation in the region on screen |
| `web/favicon` | [docs/branches/46-favicon.md](docs/branches/46-favicon.md) | ready for review (built on the one above). A tab icon, so the server stops reporting a missing file |
| `mut/gene-sets` | [docs/branches/47-gene-sets.md](docs/branches/47-gene-sets.md) | ready for review (built on the one above). Lollipop legend switches mutation types; select samples by several genes (any / all / none of) |
| `mut/genes-card` | [docs/branches/48-genes-card.md](docs/branches/48-genes-card.md) | ready for review (built on the one above). The several-genes selector moves to the Cohort page as a "Mutated genes" card with its own type choice |
| `cn/dragen` | [docs/branches/49-dragen-cn.md](docs/branches/49-dragen-cn.md) | ready for review (built on the one above). DRAGEN copy-number VCFs, next to CNVkit; `genvisnx-cn` reads every caller in the manifest |
| `cn/loh` | [docs/branches/50-cn-loh.md](docs/branches/50-cn-loh.md) | ready for review (built on the one above). CN-LOH on the Copy number page: a switch between Gains & losses and CN-LOH |
| `track/band-colours` | [docs/branches/51-band-colours.md](docs/branches/51-band-colours.md) | ready for review (built on the one above). The cytoband file's own colours on the CN track and the SV circos |
| `sv/dragen` | [docs/branches/52-sv-dragen.md](docs/branches/52-sv-dragen.md) | ready for review (built on the one above). Your own SVs: `genvisnx-sv` reads one DRAGEN/Manta VCF per sample (tumour column) into the SV page's events |
| `sv/filters` | [docs/branches/53-sv-filters.md](docs/branches/53-sv-filters.md) | ready for review (built on the one above). SV filters: type (click the legend); number boxes for split reads, read pairs, samples, size |
| `sv/help` | [docs/branches/54-sv-help.md](docs/branches/54-sv-help.md) | ready for review (built on the one above). The SV page's "?" help pop-up, in place of written-out instructions |
| `docs/clonal-plan` | [docs/plans/clonal.md](docs/plans/clonal.md) | plan for review (built on the one above). Clonal architecture module from PyClone-VI + PhyClone |
| `clonal/records` | [docs/branches/55-clonal-records.md](docs/branches/55-clonal-records.md) | ready for review (built on the one above). Read one subject's PhyClone folder; clonal / co-founder / subclonal / outlier from the tree |
| `clonal/genes` | [docs/branches/56-clonal-genes.md](docs/branches/56-clonal-genes.md) | ready for review (built on the one above). `genvisnx-clonal`: every subject's PhyClone folder + the gene of each mutation → `web/data/study/clonal/` |
| `web/clonal-genes` | [docs/branches/57-clonal-genes-page.md](docs/branches/57-clonal-genes-page.md) | ready for review (built on the one above). The Clonal architecture page: clonal vs subclonal bars per gene, cohort filter, help; demo data |
| `web/clonal-gene-panel` | [docs/branches/58-clonal-gene-panel.md](docs/branches/58-clonal-gene-panel.md) | ready for review (built on the one above). Click a gene: its subjects, each mutation's place in the tree and CCF per sample |
| `docs/clonal-fish-plan` | [docs/plans/clonal-fish.md](docs/plans/clonal-fish.md) | plan for review (built on the one above). One subject over time: PhyClone tree + fish plot |
| `web/fish-layout` | [docs/branches/59-fish-layout.md](docs/branches/59-fish-layout.md) | ready for review (built on the one above). Fish plot geometry: tree + CCFs + days → each clone's band edges (no drawing yet) |
| `web/clonal-subject` | [docs/branches/60-clonal-subject.md](docs/branches/60-clonal-subject.md) | ready for review (built on the one above). One subject over time: PhyClone tree beside a fish plot, linked hover |
| `web/fish-demo` | [docs/branches/61-fish-demo.md](docs/branches/61-fish-demo.md) | ready for review (built on the one above). Demo `day` column; clones that expand, sweep, emerge or stay stable |
| `docs/clonal-scatter-plan` | [docs/plans/clonal-scatter.md](docs/plans/clonal-scatter.md) | plan (built on the one above). Every mutation's CCF as a scatter; smooth at 50k mutations |
| `clonal/ccf-files` | [docs/branches/62-clonal-ccf-files.md](docs/branches/62-clonal-ccf-files.md) | ready for review (built on the one above). genvisnx-clonal writes every mutation's CCF per subject (JSON + bytes) |
| `web/clonal-scatter` | [docs/branches/63-clonal-scatter.md](docs/branches/63-clonal-scatter.md) | ready for review (built on the one above). Every mutation's CCF as a canvas scatter, linked to the tree and fish |
| `web/sv-selection` | [docs/branches/64-sv-selection.md](docs/branches/64-sv-selection.md) | ready for review (built on the one above). Click an SV: select its samples or their subjects, for every page (an `@sv:` cohort rule; `.subjects` scope works for any module) |
| `web/sv-selection` (also) | [docs/branches/65-clonal-scatter-zoom.md](docs/branches/65-clonal-scatter-zoom.md) | ready for review (on the same branch). CCF scatter: bigger and square, exact CCFs (format 2, 0.01% steps, no more 1% grid), drag to zoom |
| `web/readability-pass` | [docs/branches/66-readability-pass.md](docs/branches/66-readability-pass.md) | ready for review. Tidying: long functions split into named steps, clearer names and comments; `docs/redundancy-report.md` lists the helpers written more than once, and the low-risk ones are merged into `web/shared/` and `engine/genvisnx/files.py` |
| `demo/remove` | [docs/branches/67-remove-demo.md](docs/branches/67-remove-demo.md) | ready for review (built on the one above). The demo cohort and its scripts are gone; pages say what's missing; tests run on random calls |
| `demo/general-cohort` | [docs/branches/68-general-cohort.md](docs/branches/68-general-cohort.md) | ready for review (built on the one above). A new made-up demo: CRC, NSCLC and melanoma on seven chromosomes, small enough to commit, and also the test data |

Keep branches small: one view or one input format each. If a review
grows past about an hour, ask Claude to split the branch.

---

## Stage 1: the engine (VCF → Parquet)

| ✓ | Step | File | What you build |
|---|------|------|----------------|
| ☐ | 0   | `scratch/00_hello_vcf.py` | Open a VCF and print things. No tests, just poke around |
| ☐ | 1.1 | `genvisnx/schema.py`      | **Read only.** The column contract every step produces |
| ☐ | 1.2 | `genvisnx/vcf_header.py`  | Get sample names + the CSQ field names from the header |
| ☐ | 1.3 | `genvisnx/vcf_extract.py` | `extract_sites`: one row per variant allele |
| ☐ | 1.4 | `genvisnx/vcf_extract.py` | `extract_calls`: one row per variant allele × sample |
| ☐ | 1.5 | `genvisnx/csq.py`         | `to_vep_allele`: the indel allele gotcha |
| ☐ | 1.6 | `genvisnx/csq.py`         | `explode_csq`: unpack the CSQ string with Polars |
| ☐ | 1.7 | `genvisnx/csq.py`         | `pick_transcript`: one annotation per variant |
| ☐ | 1.8 | `genvisnx/variants.py`    | `build_variants`: join, compute VAF, final table |
| ☐ | 1.9 | `genvisnx/cli.py`         | Wire it together, then **run it on your own VCF** 🎉 |

How the pieces flow:

```
tiny.vcf / your.vcf.gz
   │
   ├─ vcf_header.py ──► sample names, CSQ field names
   │
   ├─ vcf_extract.py ─► sites  (chrom,pos,ref,alt,filter,csq_raw)
   │                 └► calls  (chrom,pos,ref,alt,sample_id,ref_count,alt_count)
   │
   ├─ csq.py ─────────► sites + gene/consequence/protein change (one per site)
   │
   └─ variants.py ────► variants.parquet  ← every future plot reads this
```

## Later stages (each gets its own scaffold when you get there)

| Stage | Learn | Build |
|---|---|---|
| 2 | D3 basics (plain HTML) | Lolliplot for one gene from `variants.parquet` |
| 3 | D3 + Canvas | Waterfall / oncoprint |
| 4 | Svelte | Both plots on one page with a shared filter |
| 5 | FastAPI | Upload a VCF in the browser → see your plots |
| 6 | Scrollytelling | Your first data story |
| 7 | Patient view, deployment | Something other people can use |

---

## Cheat sheet: R → Python

| R | Python |
|---|---|
| `x <- 5` | `x = 5` |
| `TRUE`, `FALSE`, `NULL`, `NA` | `True`, `False`, `None` (Polars uses `null` for NA) |
| `library(data.table)` | `import polars as pl` |
| `c(1, 2, 3)` | `[1, 2, 3]` (a *list*) |
| `list(a = 1, b = 2)` | `{"a": 1, "b": 2}` (a *dict*) |
| `x[1]` (1-based!) | `x[0]` (**0-based!**) |
| `for (i in seq_along(x))` | `for i, value in enumerate(x):` |
| `function(x) { x + 1 }` | `def f(x):` + indented body + `return x + 1` |
| `paste0("a", "b")` | `"a" + "b"` or `f"{a}{b}"` |
| `strsplit(s, "\\|")[[1]]` | `s.split("|")` |
| `print(x)` / `str(x)` | `print(x)` / `type(x)`, `df.schema` |
| Braces `{ }` define blocks | **Indentation** defines blocks (use 4 spaces) |

## Cheat sheet: data.table → Polars

| data.table | Polars |
|---|---|
| `fread("f.tsv")` | `pl.read_csv("f.tsv", separator="\t")` |
| `DT[VAF > 0.1]` | `df.filter(pl.col("VAF") > 0.1)` |
| `DT[, .(gene, VAF)]` | `df.select("gene", "VAF")` |
| `DT[, vaf2 := VAF * 2]` | `df.with_columns((pl.col("VAF") * 2).alias("vaf2"))` |
| `DT[, .N, by = gene]` | `df.group_by("gene").len()` |
| `DT[, .(m = mean(VAF)), by = gene]` | `df.group_by("gene").agg(pl.col("VAF").mean().alias("m"))` |
| `merge(a, b, by = "id")` | `a.join(b, on="id")` |
| `merge(..., all.x = TRUE)` | `a.join(b, on="id", how="left")` |
| `setnames(DT, "old", "new")` | `df.rename({"old": "new"})` |
| `setorder(DT, -VAF)` | `df.sort("VAF", descending=True)` |
| `unique(DT, by = "id")` | `df.unique(subset="id")` |
| `tidyr::separate_rows(x, sep=",")` | `.with_columns(pl.col("x").str.split(",")).explode("x")` |
| `fwrite(DT, "f.tsv")` | `df.write_parquet("f.parquet")` |

The Polars user guide is the best reference: https://docs.pola.rs/user-guide/

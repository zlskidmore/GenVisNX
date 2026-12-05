# Branch review: `mut/oncoprint`

> **What it adds:** the first page of a **mutation module**. It reads a **VEP-annotated VCF**
> and draws an **oncoprint**:
> - **cells** are mutations, coloured by class (missense, frameshift, nonsense, splice site,
>   in-frame indel, start/stop lost)
> - **samples across** (x), **the most recurrent genes down** (y)
> - samples **hierarchically sorted**, so each gene's mutated samples form one block
> - **top bars:** mutations per sample. **Right bars:** mutations per gene. Both are
>   stacked by class.
>
> It is in the **sidebar** and has a **tile on the home page**, and it follows the cohort
> (`#cohort=…`) like the CN page does.
> Built on `web/cn-selection`. The VCF is parsed **in the browser**, so no engine step is
> needed yet, and the engine's stage-1 exercises (yours to write) are untouched.

---

## 1. Look at it (5 minutes)

```bash
git switch mut/oncoprint
python3 web/mutation/demo/make_demo.py
python3 -m http.server 8000 --directory web
```

The middle command writes the synthetic demo VCF (`web/data/demo/mutations.vep.vcf`, about
1 MB) and its manifest (`mut-manifest.tsv`). The VCF isn't committed because `.gitignore`
keeps every `*.vcf` out of git, which is the right rule for patient data. Run it once after
switching to the branch.

Open http://localhost:8000/ (Cmd-Shift-R if it looks stale).

- **The home page** has a new **Mutations** tile: 160 of 500 samples, VEP VCF 160 profiled ·
  6 failed · 334 not run. The filter cards have a **Mutations data** section, so "only
  sequenced samples" is one click.
- **Mutations** in the sidebar opens the page.

- **Read the headline**: *TP53* is mutated in 63 of 160 samples (39%).
- **Look at the sort**: TP53's samples form one block on the left. Inside it, KRAS's block
  comes first, then PIK3CA's. Each gene sorts *within* the one above it.
- **Find the mutual exclusivity**: KRAS and BRAF never share a sample (the demo planted
  this). BRAF's marks sit only where KRAS has none.
- **Find the hypermutated samples**: the four tall spikes in the top bars.
- **Hover** a cell, a top bar, or a right bar. Each one shows its numbers and the protein
  changes.
- **20 genes ▾**: try 10 or 50.
- **Cohort**: open
  http://localhost:8000/mutation/#cohort=classification:Subtype%20A
  The banner appears, 61 of the 160 sequenced samples remain, and TP53 rises to 64%. The
  demo planted TP53 as a Subtype A gene.
- **Open a VCF…**: pick any VEP-annotated `.vcf` or `.vcf.gz` from your disk. It is read in
  the browser and never uploaded.

Tests:

```bash
node --test web/mutation/test/
```

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation/demo/make_demo.py` | The planted story (`DRIVERS`). The table in §2 explains why a deletion's CSQ Allele is `-`. §5 writes the manifest |
| 1b | `engine/genvisnx/cohort.py` | How a module gets into the sidebar: one line in `MODULES`, and `join_module()` (was `join_cn_module`, now shared) |
| 2 | `web/mutation/js/consequence.js` | ~40 SO terms → 6 classes, and the severity order that breaks ties |
| 3 | `web/mutation/js/vcf.js` | **The core.** Four gotchas, one section each (§2, §4, §5, §6) |
| 4 | `web/mutation/js/oncoprint-data.js` | The three `by =` summaries (data.table analogies in the header) and the sort in §5 |
| 5 | `web/mutation/js/oncoprint-plot.js` | Three panels sharing two band scales; one invisible hover rect for the whole grid |
| 6 | `web/mutation/js/main.js` | Loading, the cohort, the headline |
| 7 | `web/mutation/test/mutation.test.mjs` | Each gotcha pinned by a tiny hand-made VCF line |

---

## 3. Concepts

**What counts as a mutation.** One rule, applied in `vcf.js` §7:
`FILTER` is PASS (or `.`), **and** the sample's GT carries the allele, **and** the picked
transcript's consequence is one of the six classes. Calls that fail are counted, not lost.
The note under the plot says how many filtered and non-coding calls were left out.

**The denominator is the samples in the VCF.** A sequenced sample with no coding mutation
is still a column. Leave it out and every percentage goes up.

**Recurrence = samples, not mutations.** Genes are ranked by *how many samples* carry a
mutation (`rankGenes`). One hypermutated sample with 10 TTN hits shouldn't put TTN at the
top. The right-hand bars do show *mutations*, which is why their order can differ from the
row order.

**The hierarchical ("waterfall") sort.** Each sample is a row of 0/1s, one per gene. Rows are
sorted like dictionary words, with 1 before 0. In R that is
`setorderv(dt, genes, order = -1L)`. Ties go to the sample with more mutations, so the top
bars fall from left to right inside each block.

**Multi-hit cells.** When a sample has 2+ mutations in one gene, the cell takes the most
severe class's colour and gets a dot. The tooltip lists every mutation.

**How a module joins the app.** The sidebar and the home tiles are drawn from
`cohort.json`, never from a hard-coded list. A module gets in with a **manifest**, the same
three columns for every module (`sample_id caller status`). The engine joins it onto the
sample sheet as a `mut:vep` column. It is `dcast()` then `merge()`, exactly as for CN.
`test_demo_cohort_json_is_up_to_date` fails if anyone forgets to rebuild.

**Colour.** The six classes use the app's validated categorical order, and dark mode has its
own steps. A class keeps its colour whatever is on screen. Four of the light-mode colours
are below 3:1 contrast on white, so the legend and tooltips always name the class in text.

---

## 4. Check your understanding

1. A record has `REF=C ALT=T,CT`. What CSQ Allele will VEP write for the insertion, and why
   isn't it `T`? (`vcf.js` §4)
2. A sample's GT is `1/2`. How many rows does it add to `mutations`?
3. An allele has two transcripts: canonical = `intron_variant`, other = `missense_variant`.
   Is the sample's cell coloured? Is that what you want? (§5. The demo plants exactly this
   in TP53.)
4. Why does `buildOncoprint` filter mutations to the cohort *before* ranking genes, instead
   of ranking first and then dropping columns?
5. Pick 10 genes, then 50. Do the first 10 samples on the left change? Why or why not?

---

## 5. Optional exercises

- **Easy:** add `"stop_retained_variant"` or `"incomplete_terminal_codon_variant"` to a
  class in `consequence.js` and watch the counts in the note change.
- **Medium:** add a "Sort by" control with a second option: samples by total burden only.
  How much harder is the plot to read?
- **Stretch:** a clinical track under the grid, one coloured row per cohort attribute
  (classification, tissue). It's the same `x` band scale. Read the values from
  `cohort.json`.

---

## 6. Known limitations (on purpose, for a first look)

- **Two lists of samples.** The home page counts samples from `mut-manifest.tsv`, and the
  plot counts the samples in the VCF. In the demo they match. With your own data, the
  manifest should list exactly the VCF's samples (plus any that failed).
- **Browser-side parsing** reads the whole file into memory. That is fine for a few
  thousand records. A whole-exome cohort VCF should go through the engine (stage 1) and the
  page should read its Parquet/JSON output.
- **Germline vs somatic** is not distinguished. Every PASS call counts.
- **No VAF or depth thresholds** yet, and no "Sort by" option.
- **bgzipped VCFs** use the browser's gzip reader. Recent Chrome, Safari and Firefox read
  bgzip's chained blocks. If one fails, `gunzip -k` the file first.

---

## 7. Merge

```bash
git switch main
git merge --no-ff mut/oncoprint      # after the branches it's built on
```

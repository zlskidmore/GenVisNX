# Branch review: `mut/lollipop`

> **What it adds:** click a gene in the oncoprint (its name, its row, or its bar) and a
> **lollipop plot** of that gene opens in a new section below:
>
> ```
>  samples          ●  R175H                protein-changing: ABOVE the gene,
>     8 ┤      •    │      ●                coloured by class
>       │      │    │   •  │
>    ─┄┄┄──▬▮▮─▮▮▮▮─▮▮▮▮▮──▮▮──▬┄┄┄─         the gene, from the GTF: CDS tall, UTR short,
>       │        │     │                    introns a line, 2 kb flanks dashed
>     1 ┤        ∘     ∘                    everything else BELOW: intron, UTR,
>                                           synonymous, promoter
> ```
>
> - **Stick length and head area** both count the **samples** with a variant at that position.
> - **Click a head** to open the **side panel** for that position. It shows each allele,
>   every field VEP wrote, and the carriers with their VAF (from `FORMAT/AD`) and the
>   values of your **pinned** filters.
> - The **axis compresses introns** by default. Exons get 70% of the width, and introns
>   share the rest by √length. **True scale** slides everything to genomic proportions,
>   and the move is animated.
> - **Cohort changes animate** the same way the oncoprint does: sticks grow and shrink,
>   new sites rise out of the gene in a left-to-right cascade, and leaving sites sink
>   back into it.
>
> Built on `web/analysis-sections`.

---

## 1. Look at it (5 minutes)

The plot needs the **gene files** (made from the GTF) and a **new demo VCF**. Neither is
committed:

```bash
git switch mut/lollipop
python3 web/cn-portal/tools/make_annotation.py \
    --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \
    --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \
    --out web/cn-portal/data/annotation/GRCh38          # ~1 min; now also writes each CDS
python3 web/mutation/demo/make_demo.py                   # the VCF, now on real gene positions
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/mutation/ (Cmd-Shift-R).

1. Click **TP53** in the oncoprint. The page scrolls to **Lollipop plot**, and TP53's label
   is underlined.
   - **R175H** and **G245S** pile up (the planted hotspots).
   - The orange splice-site heads sit on the **intron line, right at exon edges**.
   - Exon **1 is on the right**, because TP53 is on the − strand.
2. Click the **R175H** head. The panel lists the allele (C > T), VEP's fields, and the 8
   carriers with their VAF.
3. Click **KRAS**: one tall stick at codon 12, labelled **G12V / G12D**. That's the
   multiallelic record, with two alleles in one site.
4. Type **TERT** in the Gene box. Nothing is above the gene, and a promoter pile-up sits in
   the dashed flank just past exon 1. TERT never reaches the oncoprint, because promoter
   variants don't change the protein. This is why the plot shows non-coding variants.
5. Click **True scale** and watch the exons shrink to their real size. Click
   **Introns compressed** to bring them back.
6. With **classification** pinned (guide 18), click **Subtype A**. The sticks shrink in
   place. Press **Back** and they grow back.

Tests: `node --test web/` (131) and `python3 web/cn-portal/tools/test_make_annotation.py` (7).

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/cn-portal/tools/make_annotation.py` | §3: `CDS` + `stop_codon` lines are read. §4: `cds_span`. The gene files gain `transcript` and `cds` columns; the CN track ignores them |
| 2 | `web/mutation/js/gene-model.js` | §3 `variantStart` (VCF's padding base), §3b exon numbering by strand, §4 the compressed axis: a **piecewise-linear scale** |
| 3 | `web/mutation/js/consequence.js` §5 | `otherGroup`: the coarse groups below the gene, and why their order matters |
| 4 | `web/mutation/js/vcf.js` | `variants` (everything) vs `mutations` (the oncoprint's). §6b `alleleFraction` |
| 5 | `web/mutation/js/lollipop-data.js` | Variants are picked **by position, not SYMBOL**. A site = position × side; alleles inside it |
| 6 | `web/mutation/js/lollipop-plot.js` | §d one count scale for both halves; §i sticks and heads as keyed joins; §j greedy label placement |
| 7 | `web/mutation/js/site-panel.js` | Plain DOM. `vepRows` shows whatever fields your VEP run wrote |
| 8 | `web/mutation/js/main.js` §5b | `loadGeneModel`, `#gene=` / `#scale=` in the URL, `selectedKey` surviving a cohort change |
| 9 | `web/mutation/js/oncoprint-plot.js` §m | The new click targets (and keyboard buttons) on gene labels |
| 10 | `web/mutation/demo/make_demo.py` §2b | `Placer`: codon → genome position on either strand, and why it has its **own** random stream |

---

## 3. Concepts

**Genomic, not protein, coordinates.** Many lollipop plots (cBioPortal's, for example) use
the *protein* as the x-axis, with domains drawn on it. That works for coding mutations, but
an intron or promoter variant has no protein position, and you asked for those too. So the
x-axis here is the **genome**, with the gene drawn from the GTF. The cost is that introns
take up room, which the compressed axis handles.

**A piecewise-linear scale.** `buildAxis` cuts the window at every exon edge and gives each
piece its own slice of the width. Inside a piece the scale is still linear, so every
position maps to exactly one place, and nothing reorders. In R it's like
`approxfun(breaks, cumsum(widths))`: a lookup table with linear interpolation between the
knots.

**One scale, two halves.** The count axis is mirrored, but it's one scale. A 3-sample stick
is the same length above and below, so you can compare the halves. Each half is only as tall
as its own longest stick, so TP53's lower half is short and TERT's upper half is short.

**Why position, not SYMBOL.** VEP names the gene it thinks a variant affects. A promoter
variant 1 kb upstream may be annotated to a *neighbouring* gene, and an intergenic variant
to none. You asked for everything "in the gene region", which is a question about position.

**Keys carry the gene.** A site's key is `TP53:7675087:up`. Switching genes changes every
key, so the old gene fades out and the new one grows in. Without the gene in the key, D3
might match a TP53 site to a KRAS site and slide one into the other, which would be
meaningless motion.

---

## 4. Check your understanding

1. On the true scale, why do almost all of TP53's heads crowd together? What fraction of
   the gene is exon?
2. `variantStart(100, "CAG", "C")` returns 100, not 99. Why? Where would the deletion's
   stick stand if we used `pos − 1`?
3. A sample carries both G12D and G12V (genotype `1/2`). How many samples does the KRAS
   site count? Which line in `buildLollipop` decides that?
4. Why does the TERT promoter variant count in the lollipop plot but not in `skipped` as
   "filtered"? Where *is* it counted on the page?
5. The demo's `Placer` uses `PLACE_SEED`, not the main `rng`. What would have changed in the
   oncoprint if it used the main stream?

---

## 5. Optional exercises

- **Easy:** make the flank 5 kb (`FLANK` in `gene-model.js`). What does TERT look like?
- **Medium:** colour the lower half by group (intron / UTR / flank) using a *second*,
  quieter palette, and run the palette validator from the dataviz skill on it.
- **Stretch:** a protein view. With `Protein_position` already in each variant, draw a
  second axis (1…protein length) under the gene, and connect each coding exon to its stretch
  of protein with a trapezoid.

---

## 6. Known limitations

- **Demo changes, slightly.** The demo VCF now places variants on real genes. Who carries
  what is unchanged (the main random stream is the same), but where two made-up variants
  now land on the same base, the old "position clash" rule changes three of the 593
  oncoprint mutations. TP53 is still 63 of 160; NRAS enters the top 20 at 8%.
- **REF bases are made up** in the demo (no reference genome is read). The demo's
  transcript IDs also aren't GENCODE's.
- **One transcript per gene** (Ensembl canonical). A variant in an exon of *another*
  transcript shows as intronic, or as "in the gene, outside the drawn transcript".
- **Gene files live in `cn-portal/data/annotation/`.** Both pages use them now, so they
  should move to a shared `web/data/annotation/`. That's left out here to keep this branch
  to the mutation page.
- A gene with **no variants in the VCF** can't be opened: its chromosome comes from the
  VCF.
- Nearby heads overlap (PIK3CA E542K / E545K). The ring and hover separate them; a zoom
  would be the real fix.

---

## 7. Merge

```bash
git switch main
git merge --no-ff mut/lollipop      # after the branches it's built on
```

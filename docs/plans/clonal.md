# Plan: clonal architecture module (PyClone-VI + PhyClone)

> **Status:** draft for review. No code yet.
> **Scope:** a new module, `clonal`, that reads each subject's PyClone-VI clusters and
> PhyClone tree. The **first page is cohort-wide**: for each gene, how often its
> mutations sit in the **founding clone** (clonal, truncal) versus a **later clone**
> (subclonal). Patient views (tree, fish plot, CCF scatter) come after it (§7).

---

## 0. Starting point

- **Decided (2026-12-09):** PyClone-VI / PhyClone were run **once per subject**, with all
  of that subject's samples (baseline + serial) in one run. So clones are already
  linked across a subject's timepoints, and the tree belongs to the **subject**, not
  to one sample.
- **Decided:** the inputs are the tools' **standard, unmodified output**, one folder per
  subject (confirmed from a real run, 2026-12-10; `phyclone map`, not `consensus`):

  | File | Made by | One row per | Columns |
  |---|---|---|---|
  | `pyclone.clusters.tsv` | `pyclone-vi write-results-file` | mutation × sample | `mutation_id sample_id cluster_id cellular_prevalence cellular_prevalence_std cluster_assignment_prob` |
  | `mutations.tsv` | `phyclone map -o` | mutation × sample | `mutation_id clone_id cluster_id sample_id ccf clonal_prev` |
  | `prevalence.tsv` | `phyclone map -s` | clone × sample | `sample_id clone_id ccf clonal_prev` |
  | `tree.nwk` | `phyclone map -t` | the whole tree | Newick, e.g. `(((2)1)0)root;` |

  The `.h5` files are the raw fits; `write-results-file` / `map` already pick the answer
  from them, so we never read them.
- **What the tree file says.** `(((2)1)0)root;` reads inside-out: clone 2's parent is 1,
  1's parent is 0, 0's parent is `root`. **`root` is not a clone**: it's PhyClone's
  empty starting node (in `prevalence.tsv` it has `ccf` 1.0 and a tiny `clonal_prev`).
  So the **founding clone is root's child** (here clone 0, `ccf` 0.95).
- **`clone_id` ≠ `cluster_id`.** PhyClone renumbers: in the example, PyClone-VI cluster 2
  became PhyClone clone 0. We always use `clone_id`; `cluster_id` is kept only to look up
  PyClone-VI's `cluster_assignment_prob` and `cellular_prevalence_std`.
- **`ccf` vs `clonal_prev`.** `ccf` = fraction of cancer cells carrying the clone's
  mutations, **including its descendants** (nested). `clonal_prev` = fraction that are
  *this* clone and none of its children. For a fish plot, `ccf` is the one to draw (§7).
- **Genes are not in either file.** `mutation_id` is free text that we wrote when we made
  the PyClone input. The mutation module already knows each mutation's gene
  (`web/data/study/mut/coding.tsv.gz`: `chrom pos ref alt sample vaf csq`), so the gene
  comes from a **join**: `mutation_id` is `chrom:pos:ref:alt` (e.g. `chr1:1000000:A:G`).

---

## 1. Architecture

Same shape as the other modules: Python reads the big private files once; the page
reads small JSON.

```
 clonal-manifest.csv ─┐
  subject_id, dir     │                     web/data/study/clonal/
                      ├─► genvisnx-clonal ─►  manifest.json   subjects, which have a tree
                      │      (engine)         mutations.json  one row per subject × mutation:
 mut/coding.tsv.gz ───┘                                         gene, clone, status, CCFs
  (gene of each mutation)                     trees.json      each subject's clone tree
                                                    │
                                                    ▼
                                    web/clonal/  "Clonal vs subclonal" page
                                    (cohort filter from the URL, as everywhere)
```

- **Manifest** (minimal, like the others): `subject_id,dir`, where `dir` holds the four
  files above under the names your pipeline gives them. Paths relative to the manifest
  or absolute. A subject with no row, or a folder with no `.complete`, = no clonal data.
- `cohort.json` gains a `clonal` module, so the sidebar lists it and the home page shows
  coverage. Coverage is per **subject**: every sample of a subject with a tree counts as
  covered.

---

## 2. What "clonal" means here (the one rule)

We use **PhyClone's tree**, never a CCF cut-off we choose (the same principle as using
the caller's own gain/loss calls in copy number).

| Status | Rule |
|---|---|
| **clonal** (truncal) | the mutation's clone is the **founding clone**: the *only* child of `root` in `tree.nwk` |
| **co-founder** | `root` has **several** children and the mutation's clone is one of them: "one of several founders". Drawn as a lighter shade of clonal (decided 2026-12-10, §8 Q3) |
| **subclonal** | any clone below a founding clone |
| **outlier / lost** | PhyClone's clone `-1` (outlier modelling or `--assign-loss-prob`). Shown separately, never counted as subclonal |

One function, `clonal_status()` in the engine, decides this, and the page only reads
the result. The page's footnote says how many subjects have several founders.

---

## 3. Getting the gene

1. Parse `mutation_id` into `chrom`, `pos`, `ref`, `alt` (the pattern is set in one
   place once we see yours, §8 Q2).
2. Look it up in the mutation bundle's `coding.tsv.gz` for any of the subject's samples.
3. A hit gives the gene and consequence (missense, nonsense…). Only **protein-changing**
   mutations get a gene, the same rule as the oncoprint.
4. No hit (non-coding, or filtered out of the VCF) → no gene. Counted in `skipped`, shown
   in the page's footnote, never silently dropped.

So `genvisnx-mut` must have run first; `genvisnx-clonal` says so plainly if it hasn't.

---

## 4. The page: "Clonal vs subclonal"

```
            subclonal ◄───┼───► clonal          subjects with a mutation
  TET2   ███████████████  │  ████████████████    62
  SF3B1             ████  │  ████████████████    41
  ASXL1        █████████  │  ████████            33
  TP53                ██  │  ███████████         21
  …                       │
            ░ outlier / lost (shown as a thin grey end-cap)
```

- One row per gene, sorted by how many subjects have it (or by % clonal: a switch).
- **One vote per subject per gene.** A subject with two TET2 mutations, one clonal and one
  subclonal, counts once, as clonal: its earliest TET2 hit, ranked clonal > co-founder >
  subclonal > outlier (decided 2026-12-10, §8 Q5). The side panel lists every hit.
- Bars are counts; hover gives `clonal 30 / 62 subjects (48%)` and the subjects.
- **Cohort filter:** rows follow the URL's `cohort=` as on every page. Because the tree is
  per subject, a subject counts if **any** of its samples is in the filtered cohort
  (decided 2026-12-10, §8 Q6). The help says each tree is built from all of a subject's
  samples. Dropping mutations absent from the filtered samples waits for the fish plots.
- Minimum subjects per gene (number box, as on the SV page) to hide genes seen once.
- `?` help pop-up like the other pages, explaining §2 in plain words.
- Click a gene → side panel: each subject, the mutation, its clone and its CCF in each
  sample (the seed of the patient view, §7).

Why a diverging bar: the question is "early or late?", so the two answers point in two
directions from one baseline, and the reader compares lengths, not colours.

---

## 5. Data written (shape)

```jsonc
// mutations.json
{ "format": 1,
  "subjects": ["SUBJ-0001", …],
  "rows": [ { "subject": "SUBJ-0001", "mutation_id": "chr2:25234373:C:T",
              "gene": "DNMT3A", "consequence": "missense_variant",
              "clone": 1, "status": "clonal",
              "ccf": { "SAMP-0001": 0.90, "SAMP-0002": 0.95 } }, … ],
  "skipped": { "no_gene": 812, "no_tree": 3 } }

// trees.json: parent of each clone, and ccf / clonal_prev per sample (prevalence.tsv)
{ "SUBJ-0001": { "parent": { "0": "root", "1": "0", "2": "1" },
                 "ccf": { "SAMP-0001": { "0": 0.95, "1": 0.70, "2": 0.40 } } } }
```

---

## 6. Branches

Each is small and gets a `docs/branches/NN-*.md` guide, as before.

| # | Branch | What | You'll learn |
|---|---|---|---|
| 1 | `clonal/records` | Read PhyClone `TABLE.tsv` + `TREE.nwk` (+ PyClone-VI table); `clonal_status()`; toy files in `data/test/clonal/`; tests | parsing Newick (a tree written as nested brackets), walking a tree |
| 2 | `clonal/genes` | `genvisnx-clonal`: manifest, the gene join (§3), writes `web/data/study/clonal/` (incl. `samples.csv` for `genvisnx-cohort`) | looking rows up by a key (like a data.table join on a key) |
| 3 | `web/clonal-genes` | The page in §4; `clonal` in `cohort.json` (sidebar + home coverage, so the link never points at a missing page); cohort filter and help | diverging bars in D3 |
| 4 | `web/clonal-gene-panel` | Click a gene → subjects, clones, CCF per sample | linking two views |

Then the patient views (§7).

---

## 7. Later (not in this plan)

- **Patient view:** the PhyClone tree beside a **fish plot** of each clone's prevalence
  across the subject's samples over time (the serial samples make this worthwhile).

  **What a fish plot needs, and whether we have it:**

  | Needs | Have it? |
  |---|---|
  | each clone's parent | ✅ `tree.nwk` |
  | each clone's size in each sample, **nested** (a child never bigger than its parent; children together never bigger than their parent) | ✅ PhyClone's `ccf` in `prevalence.tsv`. It comes from the tree, so it's nested by construction. PyClone-VI's cluster CCFs are *not* guaranteed nested, which is why fish plots must come from PhyClone |
  | the samples in time order, ideally with the time between them | ❌ **the one missing piece**: `cohort.csv` says Baseline / Serial, not when |

  So no extra PyClone/PhyClone step: the extra step is **one column in `cohort.csv`**,
  e.g. `day` (days since that subject's baseline: 0, 90, 210…). With only an order
  (1, 2, 3) the samples would be evenly spaced, which hides how fast clones grew.
- **Optional, for fish plots of all cells:** PhyClone's `ccf` is a fraction of *cancer*
  cells. To show the normal cells too, scale by each sample's purity (the `tumour_content`
  in your PyClone input; DRAGEN's purity header is another source). Decide when we get there.
- **CCF scatter:** mutation CCF in sample A vs sample B, coloured by clone.
- **Selections:** "subjects with a clonal TET2" as a cohort rule (`@clonal:gene,TET2,clonal`),
  like `@mut:` rules.

---

## 8. Questions (all answered 2026-12-10)

1. PhyClone files: `phyclone map`; formats in §0.
2. `mutation_id`: `chrom:pos:ref:alt`.
3. Several children of `root`: status **co-founder**, a lighter shade of clonal (§2).
4. No tree: every finished folder (`.complete`) has one.
5. Two hits in one gene: the subject counts **once, by its earliest hit** (§4).
6. Cohort filter: a subject counts if **any** of its samples passes (§4).
7. Fish plots: the user is adding `day` (days since that subject's baseline) to `cohort.csv`.

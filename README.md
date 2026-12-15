# GenVisNX

**An interactive portal for exploring a cancer genomics cohort in the browser.**
It is the next iteration of [GenVisR](https://bioconductor.org/packages/GenVisR/).

Start from a sample sheet (a CSV) and the outputs of your callers. GenVisNX gives you:

- a **Cohort** page to filter the study by any column of the sheet;
- a **Copy number** page showing where gains and losses recur across the genome;
- **Oncoprint** and **Mutation network** pages leading to per-gene lollipop plots, and a **Mutation landscape** (burden along the genome), from a VEP-annotated VCF;
- a **Structural variants** page: the genome as a circle, each SV a curve between its two
  breakpoints, with read support per sample. Click a chromosome to unroll it.

The filter you build on the Cohort page follows you to every analysis page. It is
stored in the URL, so a link reproduces exactly what you were looking at.

> All the data committed in this repository is **made up**: a demo cohort of three common cancers
> ([demo/](demo/README.md)) and a few tiny test files (`data/test/`). No patient data is ever committed
> (see [Your own data stays local](#your-own-data-stays-local)).

---

## Contents

1. [Quick look: start the app](#1-quick-look-start-the-app)
2. [Dependencies](#2-dependencies)
3. [First-time setup](#3-first-time-setup)
4. [How your data gets in](#4-how-your-data-gets-in)
5. [Repository layout](#5-repository-layout)
6. [Tests](#6-tests)
7. [Changing the look (Sass)](#7-changing-the-look-sass)
8. [Learning and review docs](#8-learning-and-review-docs)

---

## 1. Quick look: start the app

The web app is plain HTML and JavaScript, with no build step. Any static file server
will do, and macOS already has one in `python3`. From the repository root:

```bash
python3 serve.py
```

Then open <http://localhost:8800>.

**You'll see the demo**: 60 made-up samples of colorectal cancer, non-small cell lung cancer and melanoma,
on seven chromosomes ([demo/README.md](demo/README.md) says what's in it). Nothing else to install or
build. Once you've built a study of your own ([§4](#4-how-your-data-gets-in)), that opens instead, and
the demo stays at <http://localhost:8800/?study=demo>.

You can also open a VCF of your own with the **Open a VCF…** button on the mutation and Structural
variants pages. It never leaves your computer.

---

## 2. Dependencies

| What | Version | Needed for | Install (macOS) |
|---|---|---|---|
| A web browser | any recent | viewing the app | (you have one) |
| Internet access | | D3, fonts and icons load from CDNs (jsDelivr, Google Fonts, cdnjs) | |
| Python 3 | any 3.x | the static server and the annotation script. These scripts use only the standard library | comes with macOS |
| [uv](https://docs.astral.sh/uv/) | 0.9+ | the **engine**: builds `cohort.json` from your sample sheet | `brew install uv` |
| Python 3.12 + Polars + cyvcf2 | from `engine/pyproject.toml` | the engine (uv installs all of these for you) | `cd engine && uv sync` |
| Node.js | 18+ | the JavaScript tests only (`node --test`). There is nothing to `npm install` | `brew install node` |
| [Dart Sass](https://sass-lang.com/dart-sass/) | 1.80+ | only if you edit the styles in `web/shared/scss/` | `brew install sass/sass/sass` |

That is the whole list. There is no bundler, no `node_modules` and no framework:
D3 v7 is imported directly from jsDelivr by the modules that draw.

---

## 3. First-time setup

Only for your own data. The demo needs none of this.

### 3a. The engine (Python)

```bash
cd engine
uv sync                                                    # makes engine/.venv, installs Python 3.12 if needed
uv run python -c "import polars, cyvcf2; print('ready')"   # check
```

### 3b. Reference files: genes and cytobands (one-off download)

The chromosome track and the lollipop plots need a gene annotation and a cytoband table
for **GRCh38**. Download two files into `data/annotation/GRCh38/` (git ignores
everything in `data/`):

- **The gene annotation.** Download the *basic* GTF (or GFF3) from
  [GENCODE](https://www.gencodegenes.org/human/), for example
  `gencode.v50.basic.annotation.gtf.gz`.
- **The cytobands.** Download UCSC's
  [`cytoBand.txt.gz`](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/cytoBand.txt.gz)
  and save it as `cytoBand.hg38.txt.gz`.
  A CSV of the same table with a colour column (`#RRGGBB`) also works: the ideograms then
  use those colours.

Then turn them into the small per-chromosome JSON files the browser reads:

```bash
python3 web/cn-portal/tools/make_annotation.py \
    --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \
    --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \
    --out web/cn-portal/data/annotation/GRCh38
```

---

## 4. How your data gets in

Everything starts from a **sample sheet**. The engine joins the sheet with one
**manifest** per module and writes a single `cohort.json`, which every page loads:

```
   cohort.csv ─────────────┐   who the samples are
                           │
   cn-manifest.csv ────────┼──► uv run genvisnx-cohort ──► cohort.json ──► every page
                           │                                (one row per sample:
   mut-manifest.tsv ───────┘   what each module did         identity + attributes
                               with each sample             + module status)
```

### 4a. The sample sheet (`.csv`, or `.tsv` / `.txt` for tabs)

One row per sample:

```csv
subject_id,sample_id,classification,tissue,timepoint,sex,purity
P001,S001,Subtype A,primary,diagnosis,XX,0.62
P001,S002,Subtype A,primary,relapse,XX,0.48
P002,S003,Subtype B,primary,diagnosis,XY,
```

| Rule | Why |
|---|---|
| `subject_id` and `sample_id` (or `subject` and `sample`) are the only **required** columns, and each sample is listed once | They identify the patient and the sample |
| **Every other column becomes a filter** on the Cohort page. Add a column, get a filter, with no code changes | The sheet is the single place that says who is in the study |
| A column is **numeric** if every non-blank value is a number (`purity` above). It gets a range slider. Anything else is a **category** with a pick list | Same idea as `fread()` guessing number columns |
| Blank, `NA`, `NaN` and `null` all mean missing. Lines starting with `#` are comments. Headers are made lower-case | So R and Python exports both work as-is |
| A `sex` column, if present, is tidied: `female` / `F` / `XX` become `XX`, and `male` / `M` / `XY` become `XY`. Anything else is unknown | It sets the chrX/chrY baseline for copy number |
| Column names can't contain `:` | That character marks module columns, such as `cn:cnvkit` |

The sheet is read with Polars, **every column as text first**, so that nothing is
silently guessed as the wrong type. Numbers are converted afterwards, on purpose. The
code is [engine/genvisnx/cohort.py](engine/genvisnx/cohort.py), whose header explains
every step and gives the R equivalent.

### 4b. Module manifests (`.csv`)

A manifest says which samples a module has data for. This gives
the **denominator**: "18% of samples have a loss" needs to know who *could* have
shown one.

```csv
sample_id,caller,file
S001,cnvkit,tumor1.call.cns
S002,cnvkit,tumor2.call.cns
```

- `file` is each sample's `call.cns` or DRAGEN `cnv.vcf.gz` (copy number), VEP-annotated VCF
  (mutations) or SV VCF (structural variants: caller `dragen` or `manta`).
- A sample with a path was profiled. A sample in the sheet with no path was not run, and
  isn't counted.
- One row per caller × sample. For mutations the caller is `vep`. Sex comes from the sample
  sheet.

### 4c. The checks (it fails loudly, before anything is drawn)

- **A manifest names a sample that isn't in the sheet:** error. That sample would have
  data but no identity, and would silently vanish from every view.
- **The sheet and the CN manifest disagree on a sample's sex:** error.
- **Missing required columns, duplicate IDs, an unknown status:** error. The message
  names the file and the problem.

### 4d. Data for each page

**Your study goes in `web/data/study/`**, which git ignores. Open
<http://localhost:8800>: once that folder has a `cohort.json`, every page shows your study instead
of the demo.
The files it looks for are listed at the top of
[web/shared/study.js](web/shared/study.js). Or point one page at one file:

| Page | Reads | Point it at your own |
|---|---|---|
| Cohort | `cohort.json` | `web/data/study/cohort.json` |
| Copy number | `manifest.json` + `recurrence/<caller>.json` (+ `calls/` and `samples/`) | `…/cn-portal/?data=path/to/manifest.json` (relative to `web/cn-portal/`). The file formats are described at the top of [web/cn-portal/js/data.js](web/cn-portal/js/data.js) |
| Mutations | A **VEP-annotated VCF** (`INFO/CSQ`; `.vcf` or `.vcf.gz`), parsed in the browser | `…/mutation/?vcf=path/to/file.vcf` (relative to `web/`), or the **Open a VCF…** button. A file you pick never leaves your computer |
| Structural variants | `sv.json`, made by `genvisnx-sv` (below); without it, a **multi-sample SV VCF** as Manta writes it: `<DEL>` / `<DUP>` / `<INV>` with `INFO/END`, translocations as BND mate pairs, read support in `FORMAT/PR` and `FORMAT/SR`. Parsed in the browser | `…/sv/?vcf=path/to/file.vcf`, or **Open a VCF…**. The format is described at the top of [web/sv/js/sv-vcf.js](web/sv/js/sv-vcf.js) |

**Mutations from whole genomes or exomes:** `uv run genvisnx-mut mut-manifest.csv -o ../web/data/study/mut`
(from `engine/`) turns your VEP-annotated VCFs into small files, which the mutation pages then use. Step
by step: [docs/branches/38-mut-prepare.md](docs/branches/38-mut-prepare.md).

**Copy number from CNVkit or DRAGEN:** `uv run genvisnx-cn cohort.csv cn-manifest.csv -o ../web/data/study/cn`
(from `engine/`) turns your `call.cns` files and DRAGEN `cnv.vcf.gz` files (caller `cnvkit` or `dragen`
in the manifest) into what the page reads. Step by step:
[docs/branches/29-cnvkit-reader.md](docs/branches/29-cnvkit-reader.md) and
[docs/branches/49-dragen-cn.md](docs/branches/49-dragen-cn.md).

**Structural variants from DRAGEN or Manta:** `uv run genvisnx-sv sv-manifest.csv -o ../web/data/study/sv.json`
(from `engine/`) reads one SV VCF per sample (the tumour's column of a tumour/normal VCF) and writes the
page's events. Step by step: [docs/branches/52-sv-dragen.md](docs/branches/52-sv-dragen.md).

**Only part of the genome?** (A gene panel, say.) `genvisnx-cn`, `genvisnx-mut` and `genvisnx-sv` take
`--chroms chr7,chr12,chr17`: the pages then draw just those, with no empty stretches. The demo uses it.

> **Not built yet:** CNVkit's bins (`.cnr`), and other callers' tables. The
> VCF → Parquet pipeline (`uv run genvisnx`) is still a learning exercise, and its steps
> are stubs (see [LEARNING.md](LEARNING.md)).

### Your own data stays local

`.gitignore` blocks everything in `data/` except the made-up test files in `data/test/`, every folder in `web/data/` except `demo/`, and
every `.vcf`, `.vcf.gz`, `.bcf`, `.parquet`, `.cns` and `.cnr` file anywhere in the repo.
Keep your files in `data/study/`, and what the pages read in `web/data/study/`.
**Never put your own data in `data/test/` or `web/data/demo/`**: those folders are committed.

`serve.py` answers only your own computer, so nobody else on your network can open the pages.

---

## 5. Repository layout

```
GenVisNX/
├── README.md            ← you are here
├── LEARNING.md          ← the roadmap, step by step
├── demo/                ← the demo cohort: the script that invents it, and what's in it
├── data/                ← INPUTS
│   ├── study/           ←   YOUR files (git-ignored): cohort.csv, manifests, caller files
│   ├── test/            ←   tiny made-up files for the tests (committed)
│   └── annotation/      ←   gene file downloads (git-ignored)
├── engine/              ← Python + Polars: sample sheet → cohort.json; CN readers; VCF pipeline
│   ├── genvisnx/        ←   the package, one file per job, each with a long header comment
│   └── tests/           ←   pytest, with tiny synthetic inputs in data/test/
├── serve.py             ← starts the web app
├── web/                 ← the app: plain HTML + ES modules + D3, no build step
│   ├── index.html       ←   Cohort page          (home/)
│   ├── cn-portal/       ←   Copy number page     (js/, tools/, test/)
│   ├── mutation/        ←   Oncoprint page       (js/, test/)
│   ├── mutation-network/ ←  Mutation network page (js/, test/)
│   ├── mutation-landscape/ ← Mutation landscape page (js/, test/)
│   ├── sv/              ←   Structural variants  (js/, test/)
│   ├── shared/          ←   sidebar, cohort filter, theme, helpers, scss/ → app.css
│   └── data/            ←   BUILT files the pages read: demo/ (committed), study/ (git-ignored)
├── api/                 ← FastAPI layer (planned, empty)
└── docs/
    ├── plans/           ← design plans for each milestone
    └── branches/        ← one review guide per feature branch
```

---

## 6. Tests

```bash
node --test web/                 # JavaScript: data logic, filters, formatting (no browser needed)
cd engine && uv run pytest       # Python: sample sheet, manifests, CN readers
```

A few engine tests (`test_vcf_*`, `test_csq`, `test_variants`, one CLI test) fail on
purpose. They check the learning-exercise functions, which are still stubs.

The demo is also test data. One engine test remakes all of it, from the callers' files to the pages',
and checks the committed copy is up to date. And Python and the browser both count copy-number
recurrence, so a JavaScript test checks they get the same answer on it.

---

## 7. Changing the look (Sass)

The colours, fonts and light / dark themes come from the same palette as
[zlskidmore.github.io](https://zlskidmore.github.io). They live in
`web/shared/scss/`, laid out like that site's `_sass/` folder:

| File | Holds |
|---|---|
| `_variables.scss` | The palette |
| `_mixins.scss` | Colour roles |
| `_theme.scss` | Light / dark |
| `_typography.scss` | Text and page titles |
| `_layout.scss` | The sidebar and page frame |
| `_components.scss` | Shared pieces |

The browser reads the compiled `web/shared/app.css`, which is committed. After editing
any `.scss` file, rebuild it from the repository root:

```bash
sass --no-source-map --silence-deprecation=import web/shared/scss/app.scss web/shared/app.css
```

---

## 8. Learning and review docs

This project is also a way to learn Python, Polars, D3 and scientific storytelling,
coming from R.

- **[LEARNING.md](LEARNING.md):** the roadmap. It includes the engine exercises.
- **[docs/branches/](docs/branches/):** one short guide per feature branch. Each one
  covers what changed, a reading order, the concepts, and questions to check your
  understanding.
- **Every source file starts with a header comment.** It says what the file does, why,
  and usually what the same thing would look like in R.

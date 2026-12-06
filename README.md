# GenVisNX

**An interactive portal for exploring a cancer genomics cohort in the browser.**
It is the next iteration of [GenVisR](https://bioconductor.org/packages/GenVisR/).

Start from a sample sheet (a CSV) and the outputs of your callers. GenVisNX gives you:

- a **Cohort** page to filter the study by any column of the sheet;
- a **Copy number** page showing where gains and losses recur across the genome;
- a **Mutations** page with an oncoprint and per-gene lollipop plots from a VEP-annotated VCF;
- a **Structural variants** page: the genome as a circle, each SV a curve between its two
  breakpoints, with read support per sample. Click a chromosome to unroll it.

The filter you build on the Cohort page follows you to every analysis page. It is
stored in the URL, so a link reproduces exactly what you were looking at.

> Everything committed in this repository is **synthetic**: 500 made-up samples with
> planted events, so the plots have a story to find. No patient data is ever committed
> (see [Your own data stays local](#your-own-data-stays-local)).

---

## Contents

1. [Quick look: the demo in two minutes](#1-quick-look-the-demo-in-two-minutes)
2. [Dependencies](#2-dependencies)
3. [First-time setup](#3-first-time-setup)
4. [How your data gets in](#4-how-your-data-gets-in)
5. [Repository layout](#5-repository-layout)
6. [Tests](#6-tests)
7. [Changing the look (Sass)](#7-changing-the-look-sass)
8. [Learning and review docs](#8-learning-and-review-docs)

---

## 1. Quick look: the demo in two minutes

The web app is plain HTML and JavaScript, with no build step. Any static file server
will do, and macOS already has one in `python3`. From the repository root:

```bash
python3 -m http.server 8000 --directory web
```

Then open <http://localhost:8000>.

**Works straight away:**
- the Cohort page;
- the Copy number recurrence plot.

**Needs one more step (see [§3](#3-first-time-setup)):**
- **Mutations page:** needs the demo VCF and the gene files.
- **Structural variants page:** needs its demo VCF (one command). The gene files add gene
  names and the cytoband ideogram, but the page works without them.
- **Copy number:** the gene track and the per-sample log2 panel need those same files.

---

## 2. Dependencies

| What | Version | Needed for | Install (macOS) |
|---|---|---|---|
| A web browser | any recent | viewing the app | (you have one) |
| Internet access | | D3, fonts and icons load from CDNs (jsDelivr, Google Fonts, cdnjs) | |
| Python 3 | any 3.x | the static server and the demo / annotation scripts. These scripts use only the standard library | comes with macOS |
| [uv](https://docs.astral.sh/uv/) | 0.9+ | the **engine**: builds `cohort.json` from your sample sheet | `brew install uv` |
| Python 3.12 + Polars + cyvcf2 | from `engine/pyproject.toml` | the engine (uv installs all of these for you) | `cd engine && uv sync` |
| Node.js | 18+ | the JavaScript tests only (`node --test`). There is nothing to `npm install` | `brew install node` |
| [Dart Sass](https://sass-lang.com/dart-sass/) | 1.80+ | only if you edit the styles in `web/shared/scss/` | `brew install sass/sass/sass` |

That is the whole list. There is no bundler, no `node_modules` and no framework:
D3 v7 is imported directly from jsDelivr by the modules that draw.

---

## 3. First-time setup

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

Then turn them into the small per-chromosome JSON files the browser reads:

```bash
python3 web/cn-portal/tools/make_annotation.py \
    --gtf data/annotation/GRCh38/gencode.v50.basic.annotation.gtf.gz \
    --cytobands data/annotation/GRCh38/cytoBand.hg38.txt.gz \
    --out web/cn-portal/data/annotation/GRCh38
```

### 3c. Rebuild the demo data

These steps make the files that are too big to commit, or that are blocked by
`.gitignore`. The first command makes the CN log2 bins for chr7 (add `--bins all` for
every chromosome, about 750 MB). The second makes the demo VEP VCF.

```bash
python3 web/cn-portal/demo/make_demo.py
python3 web/mutation/demo/make_demo.py
python3 web/sv/demo/make_demo.py
```

Then rebuild `cohort.json` from the sample sheet. Run this from `engine/`:

```bash
uv run genvisnx-cohort ../web/data/demo/cohort.csv \
    --module cn=../web/data/demo/cn-manifest.tsv \
    --module mut=../web/data/demo/mut-manifest.tsv \
    --module sv=../web/data/demo/sv-manifest.tsv \
    --name "Synthetic demo cohort" --synthetic \
    -o ../web/data/demo/cohort.json
```

Restart the server from [§1](#1-quick-look-the-demo-in-two-minutes). Every page should
now be complete.

---

## 4. How your data gets in

Everything starts from a **sample sheet**. The engine joins the sheet with one
**manifest** per module and writes a single `cohort.json`, which every page loads:

```
   cohort.csv ─────────────┐   who the samples are
                           │
   cn-manifest.tsv ────────┼──► uv run genvisnx-cohort ──► cohort.json ──► every page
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
| `subject_id` and `sample_id` are **required**, and `sample_id` must be unique | They identify the patient and the sample |
| **Every other column becomes a filter** on the Cohort page. Add a column, get a filter, with no code changes | The sheet is the single place that says who is in the study |
| A column is **numeric** if every non-blank value is a number (`purity` above). It gets a range slider. Anything else is a **category** with a pick list | Same idea as `fread()` guessing number columns |
| Blank, `NA`, `NaN` and `null` all mean missing. Lines starting with `#` are comments. Headers are made lower-case | So R and Python exports both work as-is |
| A `sex` column, if present, is tidied: `female` / `F` / `XX` become `XX`, and `male` / `M` / `XY` become `XY`. Anything else is unknown | It sets the chrX/chrY baseline for copy number |
| Column names can't contain `:` | That character marks module columns, such as `cn:cnvkit` |

The sheet is read with Polars, **every column as text first**, so that nothing is
silently guessed as the wrong type. Numbers are converted afterwards, on purpose. The
code is [engine/genvisnx/cohort.py](engine/genvisnx/cohort.py), whose header explains
every step and gives the R equivalent.

### 4b. Module manifests (tab-separated)

A manifest says which samples a module ran on and whether each one worked. This gives
the **denominator**: "18% of samples have a loss" needs to know who *could* have
shown one.

```tsv
sample_id	caller	status	sex
S001	cnvkit	profiled	XX
S002	cnvkit	failed	XY
S001	dragen	profiled	XX
```

- `status` is `profiled` or `failed`. A sample missing from the manifest was not run.
- One row per caller × sample. For mutations the caller is `vep`. `sex` is optional.

### 4c. The checks (it fails loudly, before anything is drawn)

- **A manifest names a sample that isn't in the sheet:** error. That sample would have
  data but no identity, and would silently vanish from every view.
- **The sheet and the CN manifest disagree on a sample's sex:** error.
- **Missing required columns, duplicate IDs, an unknown status:** error. The message
  names the file and the problem.

### 4d. Data for each page

| Page | Reads | Point it at your own |
|---|---|---|
| Cohort | `web/data/demo/cohort.json` | The path is fixed to the demo for now. Write your `cohort.json` there (`-o`) to use your own |
| Copy number | `manifest.json` + `recurrence/<caller>.json` (+ `calls/` and `samples/`) | `…/cn-portal/?data=path/to/manifest.json` (relative to `web/cn-portal/`). The file formats are described at the top of [web/cn-portal/js/data.js](web/cn-portal/js/data.js) |
| Mutations | A **VEP-annotated VCF** (`INFO/CSQ`; `.vcf` or `.vcf.gz`), parsed in the browser | `…/mutation/?vcf=path/to/file.vcf` (relative to `web/`), or the **Open a VCF…** button. A file you pick never leaves your computer |
| Structural variants | A **multi-sample SV VCF** as Manta writes it: `<DEL>` / `<DUP>` / `<INV>` with `INFO/END`, translocations as BND mate pairs, read support in `FORMAT/PR` and `FORMAT/SR`. Parsed in the browser | `…/sv/?vcf=path/to/file.vcf`, or **Open a VCF…**. The format is described at the top of [web/sv/js/sv-vcf.js](web/sv/js/sv-vcf.js) |

> **Not built yet:** the engine can already read a cohort's CN calls from one table
> ([cn_generic.py](engine/genvisnx/cn_generic.py)), but it can't yet write the
> recurrence JSON for the Copy number page. For now those files come from
> `web/cn-portal/demo/make_demo.py`. The VCF → Parquet pipeline (`uv run genvisnx`) is
> still a learning exercise, and its steps are stubs (see [LEARNING.md](LEARNING.md)).

### Your own data stays local

`.gitignore` blocks everything in `data/`, as well as every `.vcf`, `.vcf.gz`, `.bcf`
and `.parquet` file anywhere in the repo. Keep real files in `data/raw/`.

---

## 5. Repository layout

```
GenVisNX/
├── README.md            ← you are here
├── LEARNING.md          ← the roadmap, step by step
├── data/                ← YOUR files (git-ignored): raw VCFs, annotation downloads
├── engine/              ← Python + Polars: sample sheet → cohort.json; CN readers; VCF pipeline
│   ├── genvisnx/        ←   the package, one file per job, each with a long header comment
│   └── tests/           ←   pytest, with tiny synthetic inputs in tests/data/
├── web/                 ← the app: plain HTML + ES modules + D3, no build step
│   ├── index.html       ←   Cohort page          (home/)
│   ├── cn-portal/       ←   Copy number page     (js/, demo/, tools/, test/)
│   ├── mutation/        ←   Mutations page       (js/, demo/, test/)
│   ├── sv/              ←   Structural variants  (js/, demo/, test/)
│   ├── shared/          ←   sidebar, cohort filter, theme, helpers, scss/ → app.css
│   └── data/demo/       ←   the synthetic sample sheet, manifests and cohort.json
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

`test_cohort.py` also rebuilds the demo `cohort.json` and fails if the committed copy is
out of date, so the sheet, the manifests and the JSON can't drift apart.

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

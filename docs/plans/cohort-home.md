# Plan: cohort home page (choose a cohort once, every module uses it)

> **Status:** draft for review. No code yet.
> **Scope:** an application home screen with a left sidebar of modules (copy number
> for now) whose main job is **cohort selection**. It shows how many subjects and
> samples there are, how they are classified and which modules have data for them,
> plus a sample table whose filters carry across into every module.

---

## 0. Starting point

- `web/cn-portal/` is a finished, standalone page: plain ES modules + D3 v7, no build
  step, one state object mirrored in the URL hash (`js/state.js`).
- Its `manifest.json` knows **samples per caller** (`sample_id`, `status`, `sex`), but
  has no **subjects** and no **classification**.
- `recurrence/<caller>.json` is **precomputed in Python over every profiled sample**.
  That is the main thing a cohort filter changes (§4).
- Every call already reaches the browser (`calls/<caller>/<chrom>.json`, about 220 KB
  per caller in the demo). The browser already applies the counting rule
  (`isCounted()` in `js/data.js`, the twin of `is_counted_expr()` in the engine)
  for the samples panel.

---

## 1. Architecture

```
                        ┌──────────────────────────────┐
 cohort.tsv ──► engine ─►  cohort.json                  │   one row per sample:
 (sample sheet)   join  │  subjects, samples, classes,  │   who they are + which
 module manifests ─────►│  coverage per module × caller │   modules have data
                        └──────────────┬───────────────┘
                                       │ read by every page
             ┌─────────────────────────┼─────────────────────────┐
             ▼                         ▼                         ▼
     web/index.html            web/cn-portal/             (future modules)
     home: tiles, chart,       recurrence recomputed
     table, filter → URL       for the filtered samples
```

- **One sample sheet is the source of truth** for who is in the study. Module
  manifests still say what each module did for each sample (profiled / failed), but
  never who the sample is.
- **The cohort is a filter, not a list of IDs.** It travels in the URL, so links stay
  short and shareable and Back/Forward keep working, just like the CN view state.
- **No framework.** Pages stay plain HTML + ES modules + D3. A shared folder holds
  what every page needs.

### File layout

```
web/
  index.html                  ← NEW: home / cohort page
  home/                       ← NEW: home-page-only code
    main.js                   wiring
    tiles.js                  subject / sample counts
    class-chart.js            classification bars (click to filter)
    coverage.js               samples with data, per module × caller
    sample-table.js           the filterable table
  shared/                     ← NEW: used by every page
    nav.js                    the left sidebar (one entry per module)
    cohort.js                 load cohort.json, parse/write the filter, applyCohort()
    app.css                   sidebar + page frame
  data/demo/cohort.json       ← NEW (demo; real cohorts stay gitignored)
  cn-portal/                  existing module, gains the sidebar + cohort awareness
```

Adding a module later means adding one folder and one entry in `nav.js`.

---

## 2. The sample sheet and `cohort.json`

### 2.1 Input: `cohort.tsv` (one row per sample)

```
subject_id  sample_id  classification  tissue  timepoint  sex
P001        S001       AML             tumor   diagnosis  XX
P001        S002       AML             tumor   relapse    XX
P002        S003       ALL             tumor   diagnosis  XY
```

- `subject_id`, `sample_id` are **required**; `sample_id` must be unique.
- Every other column is an **attribute**. The page offers a filter for each one
  automatically, so new columns need no code. (Which ones you want is question Q1, §8.)
- `sex` moves here eventually. The CN manifest keeps its own copy for now so the CN
  bundle is unchanged, and the join checks that the two agree.

### 2.2 Output: `cohort.json` (columnar, like the other bundles)

```json
{
  "cohort": "Synthetic demo cohort",
  "attributes": ["classification", "tissue", "timepoint", "sex"],
  "modules": [
    { "id": "cn", "label": "Copy number", "href": "cn-portal/",
      "callers": [ { "id": "cnvkit", "label": "CNVkit" },
                   { "id": "dragen", "label": "DRAGEN" } ] }
  ],
  "samples": {
    "subject_id":     ["P001", "P001", "P002"],
    "sample_id":      ["S001", "S002", "S003"],
    "classification": ["AML",  "AML",  "ALL"],
    "tissue":         ["tumor","tumor","tumor"],
    "timepoint":      ["diagnosis","relapse","diagnosis"],
    "sex":            ["XX",   "XX",   "XY"],
    "cn:cnvkit":      ["profiled","failed","profiled"],
    "cn:dragen":      ["profiled","profiled",null]
  }
}
```

`cn:<caller>` is `profiled`, `failed` or `null` (not run). The home page computes
every number from this one table.

### 2.3 Engine step: `genvisnx-cohort cohort.tsv --module cn=manifest.tsv out/`

1. Read and check the sheet (required columns, unique `sample_id`, trimmed values).
2. For each module manifest: left-join its status onto the sheet as `<module>:<caller>`.
3. **Fail loudly** if a manifest lists a sample that is not in the sheet. A sample
   with data but no identity would be invisible to every filter.
4. Write `cohort.json`.

R analogy: `merge(sheet, dcast(manifest, sample_id ~ caller), all.x = TRUE)` with a
`stopifnot()` that the right side has no orphans.

---

## 3. The cohort filter

### 3.1 Meaning

- Within one attribute, values are combined with **OR**: `classification ∈ {AML, ALL}`.
- Across attributes, they are combined with **AND**: `… AND tissue = tumor`.
- The filter selects **samples**. Whether it should select whole subjects instead is
  question Q2 (§8).
- No filter = everyone.

### 3.2 In the URL

```
index.html#cohort=classification:AML,ALL;tissue:tumor
cn-portal/#cohort=classification:AML,ALL;tissue:tumor&caller=cnvkit&chr=chr7
```

The `cohort=` part is the same on every page. The sidebar copies it onto every module
link, so moving between modules keeps the cohort. Each page owns the rest of its hash.

### 3.3 `shared/cohort.js` (pure, tested in Node)

| Function | Does |
|---|---|
| `parseCohortFilter(hash)` | `"classification:AML,ALL;tissue:tumor"` → `{ classification: ["AML","ALL"], tissue: ["tumor"] }`; unknown attributes and values are dropped, like `hashToState` |
| `cohortFilterToHash(filter)` | the reverse, with attributes in a fixed order so links are stable |
| `applyCohort(filter, cohort)` | → `Set` of `sample_id`s that pass |
| `summarise(ids, cohort)` | → `{ subjects, samples, byAttribute, coverage }` for the tiles and chart |

---

## 4. What the filter changes in the CN module

Everything that counts samples must count **only samples in the cohort**:

| Thing | Today | With a cohort |
|---|---|---|
| Denominator N | `caller.n_profiled` from the manifest | profiled samples **in the cohort** for that caller |
| Recurrence profile | `recurrence/<caller>.json` (all samples) | **recomputed in the browser** from the calls of cohort samples |
| Samples panel | samples with a counted call in the window | the same, restricted to cohort samples |
| Log2 evidence | any sample | unchanged (a sample outside the cohort can't be listed, so can't be opened) |

### 4.1 Recomputing recurrence in JavaScript

The same sweep the engine does, over one chromosome's calls:

1. Keep calls where `isCounted(calls, i)` and `cohort.has(sample_id)`.
2. Per sample and direction, merge overlapping calls (union), so one sample is one vote.
3. Turn each merged interval into `+1` at `start` and `−1` at `end`, sort the
   boundaries, and add them up. Keep **every** boundary (CN plan §2.3).

This reuses the existing `isCounted()`, so the counting rule is not written a third
time. It runs for all chromosomes at page load or when the cohort changes: about 4,000
calls per caller in the demo takes a few milliseconds. With no filter the page can
keep using the precomputed file.

### 4.2 Proof that it's right

| Test | Check |
|---|---|
| `node --test`, full cohort | the JS sweep over **all** samples equals `recurrence/<caller>.json` **exactly**, on every chromosome |
| `node --test`, subset | for a random seeded subset, at every boundary the count equals the number of cohort samples `membership()` returns |
| Runtime guard (existing) | plot count == list length still holds, now inside the cohort |

### 4.3 On the page

A banner above the plot: **"Cohort: AML, ALL · tumor — 112 of 494 profiled samples"**,
with a link back to the home page to change it.

---

## 5. The home page

```
┌──────────┬──────────────────────────────────────────────────────────────┐
│ GenVisNX │  Cohort: AML, ALL · tumor                     [clear filter] │
│          │ ┌──────────┐ ┌──────────┐ ┌──────────────────────────────┐   │
│ ● Cohort │ │ Subjects │ │ Samples  │ │ Copy number                  │   │
│          │ │ 88 / 400 │ │112 / 500 │ │ CNVkit  110 profiled · 2 fail│   │
│ Modules  │ └──────────┘ └──────────┘ │ DRAGEN  104 profiled · 8 fail│   │
│ ○ Copy   │                           └──────────────────────────────┘   │
│   number │  classification ▇▇▇▇▇▇ AML 70   ▇▇▇ ALL 42   ░░ CLL (0)     │
│          │  tissue         ▇▇▇▇▇▇▇▇ tumor 112   ░░ normal (0)           │
│          │ ┌──────────────────────────────────────────────────────────┐ │
│          │ │ subject ▾ │ sample ▾ │ classification ▾ │ tissue ▾ │ CN  │ │
│          │ │ P001      │ S001     │ AML              │ tumor    │ ✓ ✓ │ │
│          │ │ …                                                        │ │
│          │ └──────────────────────────────────────────────────────────┘ │
└──────────┴──────────────────────────────────────────────────────────────┘
```

- **Tiles:** subjects and samples, as "in cohort / total".
- **Attribute bars:** one row per attribute. Click a bar to add or remove that value
  from the filter. Values that are filtered out stay visible but grey, so you can see
  what you excluded.
- **Coverage:** per module and caller, how many cohort samples were profiled, failed
  or not run. This answers "how many have copy-number data?"
- **Table:** one row per sample; a dropdown filter on each attribute column and a text
  search on IDs. About 500 rows is fine as a plain HTML table, so no library.
  Table filters and bar clicks edit the **same** filter in the URL.

---

## 6. Demo data

`web/cn-portal/demo/make_demo.py` already makes 500 synthetic samples. A small
extension writes a matching `cohort.tsv`: about 400 subjects (some with two samples),
a few made-up classes, and tissue/timepoint. The classes should carry **different**
copy-number patterns (e.g. one class enriched for a 7q loss) so that filtering visibly
changes the CN plot. Everything stays marked `synthetic: true`.

---

## 7. Branches (each about an hour to review)

| # | Branch | Adds | Depends on |
|---|---|---|---|
| 1 | `cohort/records` | Sample-sheet reader, join with module manifests, orphan check, `cohort.json` writer + CLI, demo sheet with class-specific CN patterns, tests | – |
| 2 | `web/app-shell` | `web/index.html`, `shared/nav.js` sidebar, `shared/app.css`, tiles only. CN portal gets the sidebar | 1 |
| 3 | `web/cohort-filter` | `shared/cohort.js` (parse, write, apply, summarise) + `node --test`; sample table with column filters writing to the URL | 2 |
| 4 | `web/cohort-summary` | Attribute bars (click to filter) and module coverage, linked to the same filter | 3 |
| 5 | `web/cn-portal-cohort` | CN reads `cohort=`, cohort-restricted N, JS recurrence sweep, samples panel restricted, banner, cross-check tests (§4.2) | 3 |

Branches 4 and 5 are independent and can be reviewed in either order. Branch 5
carries the most risk; its exact-match test against the Python file is the safety net.

**Later:** hand-picked samples (checkboxes) as a second filter type; saved, named
cohorts; comparing two cohorts side by side in a module.

---

## 8. Open questions (all answered 2026-12-05; see §9)

| # | Question | Default until answered |
|---|---|---|
| Q1 | Which classification columns matter? (diagnosis, subtype, tissue, timepoint, sex, …) | Any column in the sheet becomes a filter |
| Q2 | Can a subject have several samples, and should a filter pick **samples** or **whole subjects** (all their samples)? | Samples |
| Q3 | OR within an attribute, AND across attributes? | Yes |
| Q4 | When a subject has two samples in one CN analysis, do they get two votes in recurrence? | Yes, as today (one vote per sample). A "one sample per subject" option can come later |
| Q5 | Where does the real sample sheet come from (LIMS export, spreadsheet)? Are there numeric columns (age, purity) that need range filters? | Text columns only at first |

---

## 9. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Framework or plain pages? | Plain multi-page HTML + ES modules + D3, shared `web/shared/` folder (2026-12-05, proposed) |
| 2 | How does the cohort travel between modules? | As a filter in the URL hash (`cohort=`), not a list of IDs (2026-12-05, proposed) |
| 3 | Who computes filtered CN recurrence? | The browser, reusing `isCounted()`; must equal the engine's file exactly for the full cohort (2026-12-05, proposed) |
| 4 | Q1: columns with many values? | **Expandable cards.** Every extra column is a sample attribute and gets a card. Collapsed, a card shows only basic info; click it to expand and pick values (2026-12-05) |
| 5 | Q2: samples or subjects? | **Samples.** Each row of the sheet is a sample (2026-12-05) |
| 6 | Q3: OR within, AND across? | **Yes.** e.g. (Subtype A or B) and sex = XX (2026-12-05) |
| 7 | Q4: votes per subject in recurrence? | **One per sample, as now.** No primary/baseline sample is required (2026-12-05) |
| 8 | Q5: sheet format, numbers? | **CSV** (TSV still accepted). An extra column can be numeric (e.g. estimated purity) and then gets a **range slider** (2026-12-05) |
| 9 | Cross-module selections | **Dynamic and persistent across modules.** E.g. pick the samples with an amplification in a CN region, go back home and see who they are. Future modules (mutations) do the same. Every page shows clearly that it's a **filtered view** (2026-12-05) |
| 10 | How is a selection stored? | **As a rule**, not a list of IDs: "CNVkit gain overlapping chr8:100.0–101.0 Mb". Re-evaluated on each page from the module's data (2026-12-05) |
| 11 | Does a CN selection narrow the CN view too? | **Yes**, like any filter. The plot then shows co-occurrence: what else the selected samples share (2026-12-05) |


---

## 10. Next: richer filters and cross-module selections

### 10.1 Numeric columns and the CSV sheet (engine)

- The sheet may be `.csv` or `.tsv` (chosen by extension).
- **Type detection happens in the engine, once.** An attribute is numeric if every
  non-missing value parses as a number. `cohort.json` gains
  `"attribute_types": { "purity": "numeric", "classification": "category", … }`, and
  numeric values are written as JSON numbers.
- A numeric column with few values (stage 1–4) is still numeric and gets a slider. If
  that turns out wrong for a column, a later override can force it to `category`.

### 10.2 Expandable filter cards

```
collapsed                                   expanded (click the header)
┌ diagnosis ─────────────── ▸ ┐             ┌ diagnosis ─────────────────── ▾ ┐
│ 37 values · 4 missing       │             │ [ search values…            ]   │
│ 2 picked: AML, ALL          │             │ ✓ AML        ███████░░  70 / 81 │
└─────────────────────────────┘             │ ✓ ALL        █████░░░░  42 / 55 │
                                            │   CLL        ██░░░░░░░  19 / 20 │
┌ purity ─────────────────── ▸ ┐            │   … (sorted by count)           │
│ numeric · 0.21–0.94          │            └─────────────────────────────────┘
│ range 0.40–0.94              │
└──────────────────────────────┘            ┌ purity ───────────────────── ▾ ┐
                                            │   ▁▂▄▇█▇▅▃▂▁   histogram        │
                                            │ ○━━━━━━━━━━━━○  0.40 – 0.94     │
                                            │ 312 of 420 samples              │
                                            └─────────────────────────────────┘
```

- **Collapsed:** the name, a summary (number of values and missing, or the numeric
  range), and what's picked.
- **Expanded, category:** today's bar rows, sorted by count (largest first), with a
  search box once there are more than about 8 values.
- **Expanded, numeric:** a histogram of the whole study with the cohort on top, and a
  two-handle slider. Samples with no value are dropped once a range is set.
- The filter text gets a range form: `purity:0.4..0.94`.
- Which cards are open is a page setting, not part of the cohort.

### 10.3 One "Filtered view" banner on every page

- A shared component (`shared/cohort-banner.js`) replaces the two banners now on the
  home and CN pages.
- It lists each part of the cohort as a removable item ("classification: Subtype A or B
  ×", "CNVkit gain in chr8:100.0–101.0 Mb ×"), says how many samples are left, and has
  **Clear all**.
- Every module page shows it. On a module page it also says what that module's numbers
  are out of (N).

### 10.4 Selections from modules (rules)

- **A rule is a filter part that a module evaluates.** In the URL it lives inside
  `cohort=`, marked with `@` and the module id, so the sidebar carries it like
  everything else:
  `cohort=classification:Subtype%20B;@cn:cnvkit,gain,chr8,100000000,101000000`
- **CN rule:** samples with a *counted* call (`isCounted()`) in the given direction
  (gain, loss or either) overlapping `[start, end)`, from the given caller. Only profiled
  samples can match.
- **How rules are evaluated:**
  - `shared/selections.js` keeps a registry: module id → evaluator.
  - The CN evaluator lives in `cn-portal/js/selection.js`. Given the rule, it loads that
    chromosome's calls and returns the set of matching sample IDs.
  - The home page (or any other module) imports it only when the URL contains a rule.
  - `cohort.json`'s module entry gains the path to the module's manifest, so the
    evaluator can find its data from any page.
    *(As built in branch 9: not needed yet. The CN evaluator finds the demo data next to
    itself, and the CN page hands it the manifest it loaded. See guide 16 §3.)*
- **In the CN view:** the samples panel header gets **Use these samples**. It adds a
  rule for the visible window, the Losses/Gains/Both choice and the caller. The plot
  then narrows to those samples (decision 11).
- **Several rules combine with AND**, like fields.
- **Persistence** is the URL, as now. Remembering the last cohort between visits
  (localStorage) can come later if wanted.

### 10.5 Branches

| # | Branch | Adds | Depends on |
|---|---|---|---|
| 6 | `cohort/csv-numeric` | Engine reads CSV or TSV; numeric detection; `attribute_types` + numbers in `cohort.json`; module manifest path in `cohort.json`. Demo sheet as CSV with `purity` (numeric, from the demo's own purities) and a many-valued `site` column | – |
| 7 | `web/filter-cards` | Expandable cards: collapsed summary; expanded value search; numeric histogram + range slider; `a..b` in the filter text | 6 |
| 8 | `web/filtered-banner` | One shared "Filtered view" banner with removable parts, on every page | 7 |
| 9 | `web/cn-selection` | Rule parts in the filter text, the evaluator registry, the CN evaluator, **Use these samples** in the CN view, the home page applying CN rules | 8 |

# Plan: copy-number portal (cohort → locus → sample)

> **Status:** draft for review. No code yet.
> **Scope:** the first milestone in §5 of the brief. Load one cohort callset, show
> genome-wide recurrence, zoom to a chromosome, click a gain or loss, list exactly the
> samples behind it, and inspect one sample's log2 evidence on the same axis.

---

## 0. Starting point

The project has a Python/Polars **engine** (`engine/genvisnx/`) that writes JSON, and
**plain-HTML pages** in `web/` that load that JSON from a static server. There is no
Svelte (planned for Stage 4) and no API (planned for Stage 5).

An earlier prototype (`cn/cohort-frequency`: SEG input, log2 thresholds, 1-based
coordinates, Observable Plot) was **dropped** on 2026-12-04. That prototype
contradicted this brief. These branches start fresh from `main`. Only two things are
reused: `genome.py` (chromosome lengths and offsets) and the sweep-line idea.

---

## 1. Architecture

```
 caller files ──► engine readers ──► common records ──► recurrence + bundle ──► web/cn-portal (D3)
 (CNVkit, DRAGEN,   (one per format,    (samples, calls,    (Polars sweep,        (loads JSON,
  generic TSV)       all caller-         segments, bins)     tested)               draws, queries)
                     specific code)
```

- **Caller-specific parsing lives only in the engine readers.** The D3 code reads the
  common records and never sees a CNVkit or DRAGEN column name.
- **The engine computes recurrence.** The browser computes **membership**, meaning
  which samples are behind a given position, from the calls. These are two independent
  implementations, so they cross-check each other (§6).
- **No Web Worker in this milestone.** The heavy work happens in Python ahead of time.
  The browser only filters about 4,000 calls per chromosome when you click, which takes
  well under a millisecond. A Worker becomes useful in Stage 5, when you upload files
  in the browser; this plan leaves room for it.
- **Stack:** ES modules + D3 v7 from a CDN, with no build step, like the current page.
  Canvas draws the dense marks (thousands of bins, the genome-wide profile path) and
  SVG draws axes, overlays and sample rows.

### Bundle layout (engine output → static files)

```
web/cn-portal/data/<cohort>/
  manifest.json                 assembly, callers, chromosome layout, samples + status
  recurrence/<caller>.json      per chromosome, columnar: start[], end[], gain_n[], loss_n[]
  calls/<caller>/<chrom>.json   original calls, columnar (lazy-loaded per chromosome)
  evidence/<sample>/<chrom>.json  bins + segment means (lazy-loaded, prefetched on selection)
```

All JSON is columnar (`{start: [...], end: [...]}`), not row objects, which makes it
about 3–5× smaller and quick to scan. Real cohorts go under `data/` (gitignored). The
committed demo stays small (§5).

---

## 2. Recurrence: exact, from segment boundaries

### 2.1 Records the readers produce

All records are half-open `[start, end)` and use chromosome names normalised to `chrN`.

| Record | Columns | Notes |
|---|---|---|
| `samples` | caller, sample_id, status (`profiled` / `failed`), sex (`XX` / `XY` / null) | **The denominator.** N = profiled samples per caller. The assembly is set once per cohort (`genome=`) |
| `calls` | caller, sample_id, call_id, chrom, start, end, **direction** (`gain` / `loss` / `neutral`), event_class (e.g. `amp`, `homdel`, `cnloh`; optional), total_cn, minor_cn, log2, filter, source | The original calls, never modified. `call_id` gives provenance |
| `segments` | sample_id, chrom, start, end, log2_mean, n_bins | Signal only. Never used for recurrence |
| `bins` | sample_id, chrom, start, end, log2, weight, is_antitarget | Signal only |

Three separate fields: **direction** (what we count), **total_cn / minor_cn** (what the
caller inferred) and **log2** (what was observed). A table with only log2 can populate
`segments` but not `calls`, so it supports the signal plot and not recurrence.

### 2.2 Algorithm (Polars, per caller)

1. Keep `calls` where `direction ∈ {gain, loss}` and `filter` passes (`PASS` or
   null), i.e. `is_counted_expr()`.
2. **Union** per (caller, sample, chrom, direction). Sort by start, then start a new
   group wherever `start > running max(end)` of the earlier rows (the rleid trick from
   the current branch). The result is `event_intervals`, so one sample contributes one
   vote per position.
3. **Events:** +1 at `start`, −1 at `end`, kept separately for gain and loss.
4. Group by (chrom, pos), sum the deltas, sort, `cum_sum().over("chrom")`. The counts at
   `pos` apply over `[pos, next_pos)`.

### 2.3 Rule: every boundary stays

The brief says to "combine all deltas at each position". If sample A ends at 40 and
sample C starts at 40, the net delta is 0. Dropping that position would join two
intervals whose counts are equal but **whose samples differ**. A click on either side
would then show a sample list that is wrong for one of them.

**Rule:** any position where some call starts or ends is a boundary, even when the net
delta is 0. Then **membership is constant inside each recurrence interval**, so the
selection can be stored as (interval, direction) and the click → list path is exact.
The drawn step profile looks the same, because a zero-delta boundary is invisible.

### 2.4 The worked example becomes the first test

```
A gain [10,40)   B gain [25,50)
→ [10,25) n=1 {A}    [25,40) n=2 {A,B}    [40,50) n=1 {B}
```
Variations to add: A has two overlapping gains (still n=2 at 30); C starts at 40 (a
boundary with net delta 0); a sample with no events (it counts in the denominator only).

### 2.5 Size and performance

500 samples × 200 calls gives 100k calls, at most 200k events and about 50k distinct
boundaries per caller. In Polars that should take tens of milliseconds. **I'll measure
it** with a benchmark script on synthetic data instead of promising a number.

Drawing at genome scale gives roughly 2.5 Mb per pixel at 1,200 px wide. For each pixel
column, draw the **max** gain and **max** loss, so a 50 kb focal peak still shows. The
exact intervals are kept for tooltips and clicks.

---

## 3. The interaction

### 3.1 One state object, one source of truth

```js
state = {
  caller:   "cnvkit",
  chrom:    "chr7" | null,              // null = genome view
  domain:   [start, end],               // visible window, half-open bp
  selection:{ chrom, pos, direction,    // the question being asked
              start, end } | null,      // the recurrence interval containing pos
  sample:   "S042" | null,
}
```

- A tiny store (`set(patch)` → notify subscribers). **Panels own no state.** Each is
  `render(state, data)`.
- The state is written to the URL hash, e.g.
  `#caller=cnvkit&chr=chr7&x=98.2-159.3Mb&sel=loss@140123456&sample=S042`.
  Reloading or sharing a link restores the exact view, and Back/Forward step through it.
- A selection is stored **as a position**, not as pixels. Zooming moves the marker but
  never changes the question.

### 3.2 Genome view

- Chromosomes 1–22, X, Y, with widths proportional to length (from `genome.py` offsets).
- A step profile: gain fraction above zero, loss fraction below. `d3.area` with
  `curveStepAfter`, broken at chromosome edges (one path per chromosome, so steps never
  bridge chromosomes).
- Tooltips use positive percentages and counts, e.g. "18% loss · 90/500 samples
  reported a loss".
- **The y-scale is fixed per caller:** 0 to the cohort-wide maximum, rounded up. It is
  the same in every view, so zooming never inflates a small peak.
- A caller selector appears only when more than one caller is loaded. Each caller has
  its own N and profile.
- Clicking a chromosome sets `chrom` and `domain = [0, length)`.

### 3.3 Chromosome view: three panels, one x-axis

```
┌ overview strip ─ whole chromosome, brush = visible window ────────────┐
├ ① recurrence ── step profile in window; click = select ───────────────┤
├ ② contributing samples ── one row per sample, call extents ───────────┤
├ ③ selected sample ── bins (points) + segment means (lines) ───────────┤
└ shared x-axis (Mb) ───────────────── dashed line at selection.pos ─────┘
```

**Click and brush do different things:**

| Gesture | Where | Meaning |
|---|---|---|
| **Click** | panel ① | Ask *who has a gain/loss at exactly this base?* Above zero is gain, below is loss. Sets `selection` |
| **Brush** | overview strip | Change the visible window. Never changes `selection` |
| Wheel / pinch | any panel | Zoom around the cursor (`d3.zoom`, limited to the chromosome) |
| Drag | panels ①–③ | Pan |
| Click a row | panel ② | Set `sample` |
| ↑ / ↓ | anywhere | Next/previous contributing sample; window and selection stay the same |
| Esc | anywhere | Clear the selection |

A click is a pointer-down then pointer-up with less than 3 px of movement, so it can't
be confused with a pan. Brushing lives only on the overview strip, so a brush can never
be read as "samples with a loss anywhere in this window".

**Panel ② (contributing samples):**
- The rows are exactly `membership(selection)` (§4). The header says
  "**90/500 samples reported a loss** at chr7:140,123,456".
- Each row draws that sample's calls **in the selected direction** across the window:
  the original calls, with their unioned extent behind them. The call covering the
  selected position is emphasised. Filtered calls are drawn faint.
- Rows are sorted by the start of the covering call, then by its length. A shared focal
  deletion shows up as a column of short bars; broad losses with different breakpoints
  show up as a staircase.
- About 8 px per row. Past about 60 rows the panel scrolls inside itself, so the other
  panels don't move.

**Panel ③ (sample evidence):**
- Bins drawn as points on canvas, with antitarget bins lighter. Segment means drawn as
  horizontal lines. A faint band behind them shows the called interval and its class.
- **The y-axis is fixed** (e.g. log2 −2.5…+2.5, with out-of-range bins shown as edge
  triangles). Switching samples never rescales it, so you can compare them by eye.
- With calls only and no bins, the panel shows the called intervals with their
  annotations (total CN, minor CN, filter) as labelled bars. That covers the "calls
  only" case.
- When a selection is made, the evidence for the first ~5 contributing samples on that
  chromosome is prefetched, so ↑ / ↓ responds instantly.

---

## 4. Membership: the click → sample list path

```js
// samples with a call in `direction` covering `pos` (half-open)
membership(calls, chrom, pos, direction) =
  distinct sample_id where chrom = chrom and direction = direction
                       and filter passes and start <= pos < end
```

This scans the **original calls** with the same filter as the engine. Union isn't needed
here, because "distinct sample_id" does the same job. The function is about 15 lines in
`web/cn-portal/lib/membership.js` and has no DOM code, so it can be tested in Node.

---

## 5. The smallest end-to-end input

**CNVkit per-sample `.call.cns` + `.cnr`, plus a manifest TSV.**

- `.call.cns` provides the calls (`cn` → direction against the baseline) **and**
  segment means (its `log2` column), so `.cns` isn't needed for the milestone.
- `.cnr` provides the bins for panel ③.
- `manifest.tsv` (`sample_id, caller, status, sex, call_path, bins_path`) provides the
  denominator, including samples with no events and failed samples.

**CNVkit mapping (to confirm against your files):**
`direction = gain if cn > baseline, loss if cn < baseline, else neutral`.
`baseline = 2` on autosomes. On chrX it is 2 for XX and 1 for XY, and on chrY it is 1
for XY. Female samples have no chrY rows. Without sex, X and Y are left out of
recurrence, and the page says so. This is CNVkit's own integer call checked against
ploidy. It is not a log2 threshold of ours.

**Demo data:** a CNVkit-shaped generator that writes
`.call.cns`, `.cnr` and a manifest to `data/demo_cnvkit/` (gitignored). It would cover
500 samples, with planted events including a recurrent 7q focal loss with varied
breakpoints, plus some samples with no events and two failed ones. One command builds
the bundle. To get a demo you can open without setup, commit a **reduced** bundle:
60 samples, with evidence for only chr7 and chr8, under about 3 MB.

---

## 6. Proving the numerator always matches the sample list

| Layer | Check |
|---|---|
| Engine unit tests | §2.4 golden cases, union, net-zero boundaries, zero-event samples, failed samples left out of N |
| Engine property test | Random cohorts (seeded): the sweep counts equal a brute-force count at every boundary |
| Cross-language test | `node --test` (no install needed) loads the demo bundle. For **every** recurrence interval it checks that `membership(start).length == n` and `membership(end − 1).length == n`, for gain and loss |
| Runtime guard | On every click the page compares the profile's `n` with the list length. If they differ, it shows a red banner and logs both. It should never fire |
| Browser walkthrough | Genome → chr7 → click the 7q loss → check "N/500" equals the number of rows → ↑/↓ through samples → reload the URL and get the same view |

---

## 7. Branches (each about an hour to review)

| # | Branch | Adds | Depends on |
|---|---|---|---|
| 1 | `cn/records` | `samples`/`calls`/`segments`/`bins` schemas, half-open convention, generic TSV reader (sample, chrom, start, end, direction or total CN), manifest reader | – |
| 2 | `cn/exact-recurrence` | Union + sweep with every boundary kept, golden + property tests, benchmark script | 1 |
| 3 | `cn/cnvkit-reader` | `.call.cns`/`.cnr` → records, sex baseline, CNVkit-shaped demo generator | 1 |
| 4 | `cn/portal-bundle` | Bundle writer + CLI (`genvisnx-cnbundle manifest.tsv out/`), reduced committed demo | 2, 3 |
| 5 | `web/cn-portal-genome` | D3 page shell, state store + URL hash, genome step profile, tooltips, caller selector | 4 |
| 6 | `web/cn-portal-linked` | Chromosome view: overview brush, zoom/pan, panels ①–③, membership, keyboard, runtime guard, `node --test` | 5 |
| later | `cn/dragen-reader`, `cn/baf`, `cn/caller-compare`, Worker + upload (Stage 5) | | |

Branches 2 and 3 are independent and can be reviewed in either order.

**Order changed (2026-12-04):** you asked to see the views first and adjust them, using
test data. The web branches now come first: `web/cn-portal-genome` (done, using the
synthetic cohort from `web/cn-portal/demo/make_demo.py`) and then `web/cn-portal-linked`.
The engine branches (2–4) follow and replace the demo files with tested output in the
same JSON shape, so the page shouldn't need to change. `web/cn-portal-linked` was then split in two: `web/cn-portal-select`
(click → exact sample list, done) and `web/cn-portal-sample` (log2 evidence, done).
The evidence files are per caller × chromosome × sample. The demo makes them for chr7
only by default (`--bins` for more), into a gitignored folder, because they are large.
Whether the engine bundle uses the same per-file layout, or something smaller (binary,
or bins re-summarised for display), is open until we see real CNVkit `.cnr` sizes.

**Zoom moved to a chromosome track (2026-12-05, `web/cn-portal-overview`):** you asked
for click-and-drag zooming on a sub-plot instead of on the recurrence plot. Clicking the
plot still selects a gain/loss. The new track shows a cytoband ideogram (UCSC) that
morphs into genes (GENCODE v50 basic GTF, converted by `web/cn-portal/tools/make_annotation.py`,
which also reads GFF3) as you zoom in. Scroll-zoom and drag-pan were removed.

**Samples follow the window (2026-12-05, `web/cn-portal-window`):** click-to-select was
removed. The samples panel now lists every sample with a counted call in the visible
window (losses, gains or both) and updates as you zoom. The exact per-position check
(plot count == list length) is kept in the tests, using one-base-pair windows.

---

## 8. Assumptions that need representative files

Ideally I'd see 2–3 real files of each kind, or just their headers plus a few rows
with values changed.

**CNVkit**
- [ ] Coordinates in `.cnr`/`.cns` are 0-based half-open (BED-style). I'm fairly sure, but want to confirm.
- [ ] `.call.cns` columns: is `cn` present? Are `cn1`/`cn2`/`baf` present (they need `--vcf` at call time)?
- [ ] How `call` was run: `-m threshold` or `clonal`, `--purity`, `--center`; whether `-y` / `--male-reference` was used (changes the chrX log2 baseline in bins)
- [ ] Are neutral segments kept in `.call.cns`? (Assumed yes.)
- [ ] Where sample IDs come from: the filename or something else
- [ ] Antitarget bins in `.cnr` (`gene == "Antitarget"`): draw them, or hide them?

**DRAGEN** (not in the milestone, but it affects the record design)
- [ ] CNV VCF: whether POS is a padding base for `<DEL>`/`<DUP>` (event = `[POS, END)` in 0-based), and that `END` is inclusive
- [ ] FILTER values present (`cnvQual`, `cnvLength`, …); whether REF / neutral records are emitted
- [ ] FORMAT fields: `CN`, `SM` (linear copy ratio?), `BC`; which DRAGEN version
- [ ] `.seg.called.merged` `Segment_Mean`: linear ratio or log2? (The brief already flags this)

**Cohort**
- [ ] Is sex known per sample (needed for chrX/chrY baselines)?
- [ ] Are all samples on one assembly? (Readers will reject a call past a chromosome's end)

---

## 9. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Keep or drop `cn/cohort-frequency`? | **Dropped**; start fresh (2026-12-04) |
| 2 | Log2-only input? | Signal only, never counted as gains/losses. The generic reader refuses it for calls |
| 3 | Filtered calls? | **Not counted** (2026-12-04). Kept in `calls` and drawn faint in the drill-down. Rule: `is_counted_expr()` in `cn_records.py` |
| 4 | Unknown sex? | **Not counted** (2026-12-04). Direction is null on chrX/chrY, so `is_counted_expr()` leaves them out |
| 5 | Retire the Plot page? | Moot; it was never merged |

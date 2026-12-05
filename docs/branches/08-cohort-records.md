# Branch review: `cohort/records`

> **What it adds:** the **sample sheet**, the one place that says who is in the study:
> subject, sample, class, tissue and so on. A new engine command joins it with each
> module's manifest into `cohort.json`. That one table will feed the home page's
> counts, charts and filters. The demo cohort now has subjects and three classes, and
> each class carries **different** copy-number events, so filtering will visibly change
> the CN plot later.
>
> There is no page yet; that's the next branch (`web/app-shell`).
>
> The full plan this belongs to: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> (branch 1 of 5). It's committed on this branch too.

---

## 1. Try it (5 minutes)

```bash
git switch cohort/records
cd engine
uv sync                                     # picks up the new genvisnx-cohort command
uv run pytest tests/test_cohort.py -v       # 20 tests, all should pass
```

Build the demo `cohort.json` yourself and check that git sees no change:

```bash
uv run genvisnx-cohort ../web/data/demo/cohort.tsv --module cn=../web/data/demo/cn-manifest.tsv --name "Synthetic demo cohort" --synthetic -o ../web/data/demo/cohort.json
```
```bash
git status ../web/data/demo
```

Then poke at it like a data.table:

```bash
uv run python
```
```python
import polars as pl
from genvisnx.cohort import build_cohort

cohort = build_cohort("../web/data/demo/cohort.tsv",
                      {"cn": "../web/data/demo/cn-manifest.tsv"})
print(cohort)

# Samples per class, and how many CNVkit profiled
#   R: cohort[, .(n = .N, cnvkit = sum(`cn:cnvkit` == "profiled", na.rm = TRUE)), by = classification]
print(cohort.group_by("classification").agg(
    pl.len().alias("n"),
    (pl.col("cn:cnvkit") == "profiled").sum().alias("cnvkit"),
))

# Subjects with more than one sample
print(cohort.group_by("subject_id").len().filter(pl.col("len") > 1))
```

Open `../web/data/demo/cohort.json` in your editor too: one column per line, so a git
diff of it stays readable.

---

## 2. Read the code in this order

1. **[`engine/tests/data/cohort/sheet.tsv`](../../engine/tests/data/cohort/sheet.tsv)**:
   seven rows, each hiding one case (trailing space, empty cell, "male" spelled out, G with
   no CN data).
2. **[`engine/genvisnx/cohort.py`](../../engine/genvisnx/cohort.py)**: read the header
   block first, then the four sections:
   - §1 `read_sample_sheet`: tidy and check.
   - §2 `join_cn_module`: the long → wide join, plus the two loud checks.
   - §3 `cohort_to_json` / `write_cohort_json`.
   - §4 the command line.
3. **[`engine/tests/test_cohort.py`](../../engine/tests/test_cohort.py)**: each test is
   one rule. §4 is the test that keeps the committed demo up to date.
4. **[`web/cn-portal/demo/make_demo.py`](../../web/cn-portal/demo/make_demo.py)**: only
   the changed parts:
   - `CLASSES` and the per-class fractions in `PLANTED` / `FOCAL`.
   - `make_cohort()` (section 0).
   - `write_cohort_inputs()`.
   - The median in `write_sample_evidence()` step 3.
5. **[`web/data/demo/README.md`](../../web/data/demo/README.md)**: how the three demo
   files relate.

You can skim the regenerated `web/cn-portal/data/demo/calls/` and `recurrence/` files:
they are just new random draws.

---

## 3. Concepts worth understanding

**Identity lives in one place.** Before this branch, the CN manifest was the only list
of samples, and it only knew what CN did. Now the sheet says who a sample *is*, and each
module says what it *did*. A second module (say, mutations) adds its own manifest and
never repeats the class or tissue.

**Long → wide.** The manifest is long: one row per caller × sample. The home page wants
one row per sample with a column per caller. This is `dcast()` in data.table. Here it is
written as a loop of left joins, one per caller, so each step is easy to read. Polars
also has `pivot()`, which does it in one call (exercise 2).

**Anti-join to find orphans.** `manifest.join(sheet, on="sample_id", how="anti")` keeps
the manifest rows with **no** match in the sheet. In data.table that is
`manifest[!sheet, on = "sample_id"]`. Each orphan is a sample with data but no
identity: no filter could select it, so it would vanish from every view without
warning. That's why the engine stops with an error instead.

**null means "not run", which is not the same as "failed".**
- `failed`: the caller tried, and the sample is in neither the numerator nor the denominator.
- `null`: the caller never saw the sample.

The home page will show the two separately ("2 failed · 6 not run").

**Attributes are open-ended.** Every column except the two IDs becomes a filter. Adding
`stage` or `site` to the sheet needs no code change. `:` is reserved for module columns
(`cn:cnvkit`), so the two kinds can never be confused.

**The class-specific demo, and why its draws didn't shift.** `make_truth()` still draws
the same random numbers in the same order for every sample. Only the threshold each
number is compared against now depends on the sample's class. The cohort (subjects,
classes) has its **own** random generator, so changing it later won't change the calls.
Planted rates by class:

| Event | Subtype A | Subtype B | Subtype C |
|---|---|---|---|
| 8q gain | **70%** | 20% | 15% |
| 17p loss | **55%** | 20% | 15% |
| whole chr7 gain | 10% | **50%** | 10% |
| whole chr10 loss | 5% | **35%** | 5% |
| 9p21 loss | 10% | 25% | **30%** |
| 1q, 13q, 7q focal, 12q15 | same in all | | |

**Median, not mean, for segment levels.** With the new draws, sample S113 has one
outlier bin (+2.3) inside a 7-bin focal loss. The mean of its bins came out at 0.001,
which hid the loss, and the existing evidence test caught it. Real callers don't react
to a single wild bin, so the demo now uses the median. This changes only the gitignored
evidence files.

---

## 4. Check your understanding

1. A sample is in the CN manifest but not the sheet. What happens, and why not just keep it?
2. What's the difference between `cn:cnvkit = "failed"` and `cn:cnvkit = null`? Which
   one counts in the denominator?
3. Why does `read_sample_sheet` keep every column as text, even one like `stage` with
   values 1–4?
4. The sheet says a sample's sex is `NA` and the manifest says `XX`. Is that an error?
   Should it be?
5. Why does `make_cohort()` use `random.Random(f"{SEED}/cohort")` instead of the main
   `rng`?

---

## 5. Small exercises (optional)

1. Add an `age_group` column to `tests/data/cohort/sheet.tsv` and confirm, without
   touching any Python, that it shows up in `attributes`. Then fix the one test that
   names the attributes exactly.
2. Rewrite the loop in `join_cn_module` §3 using
   `manifest.pivot(on="caller", index="sample_id", values="status")`. Do the tests still
   pass? Which version reads better to you?
3. In the Python console, compute the 8q gain rate per class from
   `web/cn-portal/data/demo/calls/cnvkit/chr8.json` (PASS calls covering 100 Mb). Do you
   get about 59% / 14% / 15%?

---

## 6. Known limitations → later branches

- **No page yet.** `web/app-shell` adds the home page and sidebar that load `cohort.json`.
- **The CN page still ignores the cohort.** That's `web/cn-portal-cohort`.
- **Paired samples are independent in the demo.** A relapse sample shares its subject's
  class and sex, but its copy-number events are drawn fresh.
- **Open questions** (which attributes; filtering by sample or by subject) are still in
  §8 of the plan. The defaults are used until you answer.

---

## 7. Merge it

After `web/cn-portal-window`:

```bash
git switch main
```
```bash
git merge --no-ff cohort/records
```

# Branch review: `cohort/csv-numeric`

> **What it changes:** the sample sheet can be a **CSV** (or still a TSV), and the
> engine now tells **numbers** from **categories**:
> - A column whose values are all numbers (blanks allowed), such as an estimated
>   `purity`, becomes a number column.
> - `cohort.json` gains `"attribute_types"`, and numbers are written as JSON numbers
>   (`0.62`, not `"0.62"`).
>
> The demo sheet is now `web/data/demo/cohort.csv`, with two new columns:
> - **purity:** a number, blank for 19 samples;
> - **site:** a category with 12 values.
>
> On the home page, **site** gets a card and **purity** shows in the table. Purity
> doesn't get a filter yet: its range slider comes in branch 7 (`web/filter-cards`).
>
> Built on `web/cohort-summary`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> §10.1 (branch 6).

---

## 1. Look at it (5 minutes)

```bash
git switch cohort/csv-numeric
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000/ (hard-reload with Cmd-Shift-R if it looks unchanged).

- **The Samples tile** says "described by 6 attributes: …, purity, site".
- **A site card** appears under "Sample attributes", with Site 01 to Site 12. Click
  **Site 03**: 41 samples from 36 subjects. Open Copy number, and its banner says
  41 of 494 CNVkit-profiled samples.
- **The table** has a purity column with values like 0.87. It has no purity card, on
  purpose (see §3).
- Put `purity:0.46` in the address yourself, e.g. `#cohort=purity:0.46;site:Site%2003`.
  Only the site filter applies. Like any unknown field, purity is ignored for now.

Look at the files:

```bash
head -4 web/data/demo/cohort.csv
```
```bash
head -6 web/data/demo/cohort.json
```

Run the tests:

```bash
cd engine && uv run pytest tests/test_cohort.py    # 26 tests (6 new)
```
```bash
node --test web/shared/test/       # 26 tests (3 new)
```
```bash
node --test web/cn-portal/test/    # 37 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`engine/genvisnx/cohort.py`](../../engine/genvisnx/cohort.py)**:
   - The header's "THE SAMPLE SHEET" section: the rules in plain words.
   - §1, `read_table_as_text`: the extension picks the separator.
   - §1, `make_numeric_columns_numbers`: the one real idea in this branch (see §3).
   - §1, `attribute_types`: read off the column types.
   - §1, `read_sample_sheet` step 5: where the conversion happens.
   - `cohort_to_json`: the new `"attribute_types"` key.
2. **[`engine/tests/test_cohort.py`](../../engine/tests/test_cohort.py) §1b**:
   `MIXED_CSV` has one column of each kind. The comment table says what each should
   become.
3. **[`web/cn-portal/demo/make_demo.py`](../../web/cn-portal/demo/make_demo.py)**:
   `purity_cell`, `site_of`, `write_cohort_inputs`.
4. **[`web/shared/cohort.js`](../../web/shared/cohort.js) §7a**: `attributeType`, and
   the one-line filter in `filterFields`.
5. **[`web/shared/test/cohort.test.mjs`](../../web/shared/test/cohort.test.mjs) §6**.

---

## 3. Concepts worth understanding

**"Is this column numeric?" means "does converting it lose anything?"** The engine
converts the column with `cast(pl.Float64, strict=False)`, which turns anything that
isn't a number into null. Then it counts nulls before and after:
- **Same count:** every value survived, so the column is numeric.
- **More nulls after:** something like `"high"` didn't convert, so the column stays
  text.

In R it's the familiar check:

```r
x <- sheet$grade
all(!is.na(suppressWarnings(as.numeric(x[!is.na(x)]))))
```

Two edge cases count as *not* numeric:
- **An all-blank column:** nothing in it is a number.
- **`inf`:** it parses as a number, but you can't put infinity on a slider.

**Decide the type once, in the engine.** The browser could guess types itself, but then
every page would need the same guessing code, and they could disagree. The engine
decides once and writes `attribute_types`. Pages just read it. It's the same reason the
data-status columns come from the engine rather than being worked out in the browser.

**Whole numbers stay whole.** A `stage` column of 1, 2, 3 becomes `Int64`, so
`cohort.json` holds `1`, not `1.0`. Purity becomes `Float64`.

**`sex` is never numeric.** By step 5 it has already been tidied to XX / XY / null, so
it's skipped explicitly. That keeps a sheet with a `sex` column of 1 and 2 from
surprising anyone.

**Adding columns without changing the CN data.** `make_demo.py` draws every "random"
choice from seeded generators. If `purity` and `site` had drawn from the cohort's
generator, every draw after them would shift, and the CN calls would change too. Each
gets its own seed instead, `Random(f"{SEED}/site/{subject_id}")`. So the regenerated CN
files are **byte-identical** to before: `git status` shows no change under
`web/cn-portal/data/`. Site is seeded by **subject**, so a subject's two samples come
from the same hospital.

**Why purity has no card yet.** The home page's cards list every distinct value as a
checkbox. For purity, that would mean about 50 near-identical rows (0.35, 0.36, …).
Until branch 7 adds the range slider, `filterFields` leaves numeric attributes out. As a
result, `textToFilter` also ignores a `purity:` in the URL, because it only accepts
fields that `filterFields` lists. One rule covers both.

**An older `cohort.json` still works.** `attributeType` treats a missing
`attribute_types` as "category", which is what every column was before this branch.

---

## 4. Check your understanding

1. A column has values `1`, `2`, `NA`, `3`. Numeric or category? What about `1`, `2`,
   `n/a`, `3`? (Hint: look at the `null_values` list in `read_table_as_text`.)
2. Why compare null counts *before and after* the cast, rather than checking whether
   the cast produced any nulls?
3. What would change in `web/cn-portal/data/` if `purity_cell` had used the cohort's
   `rng` instead of its own `Random(...)`?
4. Branch 7 will make purity filterable. Which function in `cohort.js` has to stop
   skipping it, and which other functions (`fieldValues`, `rowPasses`) will then need
   a numeric case?
5. Why is `attribute_types` a separate key rather than being inferred in the browser
   from `typeof cohort.samples.purity[0]`? (Hint: what if row 0 is null?)

---

## 5. Small exercises (optional)

1. Make a copy of `web/data/demo/cohort.csv` and add a `stage` column with values 1–4.
   Run `genvisnx-cohort` on it, and check `attribute_types` says numeric. Then change
   one value to `IIb`, and check it says category.
2. Right-align the purity column in the sample table (`home/sample-table.js`), as
   numbers usually are. How would you find out which columns are numeric there?
3. In R, read `cohort.json` with `jsonlite::fromJSON` and check `class(x$samples$purity)`.

---

## 6. Known limitations → later

- **No purity filter yet.** The range slider is branch 7 (`web/filter-cards`).
- **No quoted CSV fields in the demo.** Polars reads quoted values (`"Site, North"`)
  fine, but no demo value needs them.
- **The module manifest path isn't recorded in `cohort.json`.** The CN page still
  finds its own data. Planned for branch 9, when a CN selection needs to point back to
  the calls.
- **Numbers formatted as text in the sheet** (`"62%"`, `"0,62"` with a decimal comma)
  stay categories. Clean them before the engine, or add a rule later.

---

## 7. Merge it

After `web/cohort-summary`:

```bash
git switch main
```
```bash
git merge --no-ff cohort/csv-numeric
```

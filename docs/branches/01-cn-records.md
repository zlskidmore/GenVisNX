# Branch review: `cn/records`

> **What it adds:** the common copy-number records that every caller's files are turned
> into, plus the first two readers: a **sample manifest** (the denominator) and a
> **generic calls table** (for cohorts you've already assembled in R or Python).
> There are no plots yet. This is the foundation the recurrence and portal branches build on.
>
> The full plan this belongs to: [docs/plans/cn-portal.md](../plans/cn-portal.md) (branch 1 of 6).

---

## 1. Try it (5 minutes)

```bash
git switch cn/records
cd engine
uv run pytest tests/test_cn_records.py -v      # 27 tests, all should pass
```

Then poke at it the way you'd poke at a data.table in the R console:

```bash
uv run python
```
```python
from genvisnx.cn_manifest import read_manifest
from genvisnx.cn_generic import read_generic_calls

samples = read_manifest("tests/data/cn/manifest.tsv")
calls = read_generic_calls("tests/data/cn/calls_events.tsv", samples,
                           coordinates="one_based_closed", caller="generic")
print(samples)
print(calls)
```

**On your own table:** write a `manifest.tsv` (see the top of `cn_manifest.py`), put both
files in `data/raw/` (gitignored), and call the same two functions.

---

## 2. Read the code in this order

| # | File | What to look for |
|---|------|------------------|
| 1 | `engine/genvisnx/schema.py` (bottom) | ⭐ The four record types, and the **half-open coordinates** diagram |
| 2 | `engine/tests/data/cn/*.tsv` | The three tiny inputs. Read them; they're short |
| 3 | `engine/genvisnx/cn_manifest.py` | Why the denominator needs its own file |
| 4 | `engine/genvisnx/cn_records.py` | Shared steps: coordinates, chromosome names, **direction**, validation |
| 5 | `engine/genvisnx/genome.py` (bottom) | `expected_copies_expr`: normal copy number by chromosome and sex |
| 6 | `engine/genvisnx/cn_generic.py` | How the steps chain together into one reader |
| 7 | `engine/tests/test_cn_records.py` | Each test is one rule, stated as code |

---

## 3. Concepts worth understanding

**Zero-based, half-open `[start, end)`.** Internally, every interval starts counting at 0,
and `end` is the first base *after* the interval. Lengths are `end − start`, and touching
intervals share a number. A 1-based table converts by `start − 1` and nothing else. The
reader makes you **say** which convention a file uses, because the numbers alone can't
tell you.

**Direction comes from the caller, never from us.** A call is gain/loss/neutral because
the caller *labelled* it that way ("Amplification" → gain), or because its *integer copy
number* differs from normal for that chromosome and sex. We never draw a line through log2
values. A log2-only table is refused for calls, with an explanation.

**The denominator is explicit.** A sample with no events has no rows in a calls file, but
it still counts in "90 of 500". A failed sample doesn't. Only a manifest can say which is
which.

**One counting rule.** `is_counted_expr()` says a call counts only if it passed its filters
(`PASS` or empty) **and** is a gain or loss. Filtered calls, neutral calls, and chrX/chrY calls
in samples of unknown sex stay in the table for inspection but are never counted. Both the
recurrence counts and the drill-down sample list will use this one expression, so they can't
disagree.

**Keep originals, merge later.** Overlapping calls in one sample are kept as separate rows
(each with its `call_id` back to the file). The next branch merges them *for counting*, so
the drill-down can still show what the caller actually reported.

**Polars ideas used**

| Polars | data.table / R |
|---|---|
| `pl.when(...).then(...).otherwise(...)` | `fcase()` / `fifelse()` |
| `.replace_strict(mapping)` | `mapping[x]` (named-vector lookup) |
| `join(..., how="anti")` | `A[!B, on = ...]` |
| `join(..., how="semi")` | `A[B, on = ..., nomatch = 0]` (keep matches, add no columns) |
| `with_row_index("call_id")` | `DT[, call_id := .I - 1]` |
| `infer_schema=False` | `fread(colClasses = "character")` |

---

## 4. Check your understanding

1. A 1-based closed interval `[1, 1]` is one base. What is it in half-open form, and what's its length?
2. Why doesn't `read_generic_calls` have a default for `coordinates`?
3. Sample D has no rows in any calls file. Why is it in the manifest, and what would change in the plot if it weren't?
4. A male sample has `total_cn = 1` on chrX. What's its direction? A female sample?
5. Why is the `filter` column kept rather than applied in the reader?
6. `validate_calls` collects every problem before raising. Why is that nicer than stopping at the first?

---

## 5. Small exercises (optional)

- **Easy:** add `"gainloh"` to `DIRECTION_LABELS` (should it be gain or neutral?) and a test row for it.
- **Easy:** make `validate_calls` also reject a call whose `minor_cn` is bigger than its `total_cn`.
- **Medium:** write a test that a `caller` column inside the file overrides the `caller=` argument.
- **Stretch:** add a `--check` command (`genvisnx-cncheck manifest.tsv calls.tsv`) that runs the reader and prints a per-sample count of gains and losses.

---

## 6. Known limitations → later branches

| Limitation | Branch |
|---|---|
| Nothing is counted yet (no recurrence) | `cn/exact-recurrence` |
| No CNVkit / DRAGEN readers; `CN_SEGMENTS` and `CN_BINS` are declared but nothing fills them | `cn/cnvkit-reader`, `cn/dragen-reader` |
| No plots | `web/cn-portal-genome` |

---

## 7. Merge it

```bash
git switch main
git merge --no-ff cn/records
git branch -d cn/records
```

If something looks wrong, tell Claude and the fix goes on this branch before you merge.

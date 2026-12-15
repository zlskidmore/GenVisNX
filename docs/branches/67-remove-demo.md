# Branch review: `demo/remove`

> **What it changes:** the demo cohort is gone: its data, its built files and the scripts that made
> them. The next demo will be made fresh, from a public study or as a general cancer cohort. Built on
> `web/readability-pass` (with `fix/example-ids` merged in).

## 1. Try it

```bash
python3 serve.py
```

Each page says what's missing and which command makes it, e.g. "This study has no mutations yet. Make
them with genvisnx-mut (README.md, §4)."

```bash
node --test web/
cd engine && uv run pytest       # the learning-exercise stubs still fail, as before
```

## 2. What went, what stayed

| | |
|---|---|
| **Gone** | `data/demo/`, `web/data/demo/`, and every `make_demo.py` / `make_genome_demo.py` |
| **Moved** | `data/demo/unit/` → `data/test/`: the tiny hand-made files the tests need |
| **New** | `data/test/recurrence/`: 1,200 uniformly random copy-number calls, with Python's count of them |

## 3. Read in this order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/study.js` | One default study, and `noDataText()` |
| 2 | `data/test/recurrence/make_random_calls.py` | Where the random calls come from |
| 3 | `web/cn-portal/test/random-cohort.mjs` | The made-up cohort around them |
| 4 | `web/cn-portal/test/cohort-view.test.mjs` | The browser's count must equal Python's, row for row |

**Tests that went:** the ones that checked the old demo's planted events. Tests of the app's own rules
now run on the random calls, or on a cohort of a few samples written out in the test.

## 4. Known limits

- The older guides in `docs/branches/` still describe the old demo: its sample names, events and commands.
  They're a record of what each branch did, so their demo steps no longer work.
- Nothing shows what a full page looks like until the next branch adds a new demo
  ([68](68-general-cohort.md), which also replaces the random calls).

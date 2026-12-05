# web/data/demo: the synthetic cohort for the home page

**Nothing here is real data.** All three files describe the same 500 made-up samples
the copy-number demo uses.

| File | Made by | What it is |
|---|---|---|
| `cohort.tsv` | `web/cn-portal/demo/make_demo.py` | The sample sheet: subject, class, tissue, timepoint, sex |
| `cn-manifest.tsv` | `web/cn-portal/demo/make_demo.py` | Which samples each CN caller profiled or failed |
| `cohort.json` | the engine: `genvisnx-cohort` | The two above joined; what the home page loads |

## Rebuild

From the repository root:

```bash
python3 web/cn-portal/demo/make_demo.py
```

Then from `engine/`:

```bash
uv run genvisnx-cohort ../web/data/demo/cohort.tsv --module cn=../web/data/demo/cn-manifest.tsv --name "Synthetic demo cohort" --synthetic -o ../web/data/demo/cohort.json
```

`engine/tests/test_cohort.py` rebuilds `cohort.json` from the two TSVs and fails if the
committed copy is out of date, so the three files can't drift apart.

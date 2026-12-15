# web/ · the app

Plain HTML + ES modules + D3 v7 (from jsDelivr), with no build step. Serve this folder
with any static server:

```bash
python3 serve.py
```

| Folder | Page |
|---|---|
| `index.html` + `home/` | Cohort: overview, filters, sample table |
| `cn-portal/` | Copy number: recurrence plot, chromosome track, samples, log2 evidence |
| `mutation/` | Oncoprint: oncoprint and lollipop plots from a VEP VCF |
| `mutation-network/` | Mutation network: which genes are mutated in the same samples (shares `mutation/js/`) |
| `shared/` | Sidebar, cohort filter, theme switch, helpers, and `scss/` → `app.css` |
| `data/` | What the pages read, built from the inputs in the top-level `data/`: your `study/` (git-ignored) |

See the [main README](../README.md) for setup, data formats and tests.

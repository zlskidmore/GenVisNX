# web/ · the app

Plain HTML + ES modules + D3 v7 (from jsDelivr), with no build step. Serve this folder
with any static server:

```bash
python3 -m http.server 8000 --directory web
```

| Folder | Page |
|---|---|
| `index.html` + `home/` | Cohort: overview, filters, sample table |
| `cn-portal/` | Copy number: recurrence plot, chromosome track, samples, log2 evidence |
| `mutation/` | Mutations: oncoprint and lollipop plots from a VEP VCF |
| `shared/` | Sidebar, cohort filter, theme switch, helpers, and `scss/` → `app.css` |
| `data/demo/` | The synthetic sample sheet, manifests and `cohort.json` |

See the [main README](../README.md) for setup, data formats and tests.

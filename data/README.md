# data/: what goes IN

| Folder | What it holds | In git? |
|---|---|---|
| `study/` | **Your real data:** `cohort.csv`, `cn-manifest.csv`, caller files | **No, never** |
| `test/` | Tiny made-up files for the tests | Yes: never put real data here |
| `demo/` | The demo's made-up input files: `demo/make_cohort.py` writes them | No (remade in seconds) |
| `annotation/` | Gene and cytoband downloads | No |

The engine turns these into the files the pages read, which go in `web/data/` (the web
server can only see `web/`).

Don't paste real variant rows into ChatGPT or other tools.
Share the header, or rows from `test/tiny.vcf`, instead.

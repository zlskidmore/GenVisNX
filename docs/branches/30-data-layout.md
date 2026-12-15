# Branch review: `chore/data-layout`

> **What it changes:** where data lives. `data/` holds inputs, `web/data/` holds what's
> built from them. Files move; nothing behaves differently. Built on `cn/cnvkit-reader`.

```
data/                  INPUTS                      web/data/       BUILT (the pages read these)
├── study/    yours, never committed      ──►      ├── study/      never committed
├── demo/     toy data, committed         ──►      └── demo/       committed
│   └── unit/   tiny unit-test files
└── annotation/  gene downloads
```

## 1. What moved

| Was | Now |
|---|---|
| `engine/tests/data/` | `data/test/` |
| `web/cn-portal/tools/test_data/` | `data/test/annotation/` |
| `web/data/demo/` cohort.csv and manifests | `data/demo/` |
| `web/cn-portal/data/demo/` | `web/data/demo/cn/` |

## 2. Check it

```bash
git switch chore/data-layout
node --test web/                 # 168 pass
cd engine && uv run pytest       # the same stub failures as before, nothing new
```

The demo scripts, run again, write exactly the same files (`git status` stays clean).

## 3. Reading order

1. `data/README.md`: the map.
2. `.gitignore`: `data/*` blocks everything, `!data/demo/` lets the toy data back in. VCF
   and CNVkit files stay blocked even there, except in `unit/`.
3. `engine/tests/conftest.py`: the one place the tests' folders are named.

## 4. Known limitations

- **Merge before switching back to `main`.** `main` doesn't yet ignore `web/data/study/`,
  so on `main` your built study shows up as files git could commit.
- The gene files the pages read are still in `web/cn-portal/data/annotation/`.

## 5. Merge

```bash
git switch main
git merge --no-ff web/local-study
git merge --no-ff cn/cnvkit-reader
git merge --no-ff chore/data-layout
```

# GenVisNX

A genomic visualization portal, and the next iteration of GenVisR.
Upload VCFs, explore cohorts, patients and genes, and tell stories with the data.

> **New here (or coming back after a break)?** Open [LEARNING.md](LEARNING.md). It's the map.

## Layout

```
GenVisNX/
├── LEARNING.md        ← roadmap + how to work through each step
├── data/              ← YOUR VCFs go here (never committed to git)
├── engine/            ← Python + Polars: VCF → Parquet → summaries   (Stage 1, now)
│   ├── genvisnx/      ← the package you're building, one file per step
│   ├── scratch/       ← playground scripts, safe to break
│   └── tests/         ← the "answer checker" for each step
├── api/               ← FastAPI layer                                (Stage 5, later)
└── web/               ← SvelteKit + D3 + Observable Plot             (Stages 2–4, later)
```

## Stack

| Layer      | Tool                                   |
|------------|----------------------------------------|
| VCF parse  | cyvcf2                                 |
| Transform  | Polars                                 |
| Storage    | Parquet (+ DuckDB for SQL, optional)   |
| API        | FastAPI                                |
| Web        | SvelteKit, Observable Plot, D3         |
| Env        | Python 3.12 managed by uv              |

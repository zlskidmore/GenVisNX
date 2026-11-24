# data/

Put your real VCFs here. Everything in this folder except this README is ignored by git.

Suggested layout:

```
data/
├── raw/          ← your original .vcf / .vcf.gz files (treat as read-only)
└── processed/    ← Parquet files the engine writes
```

Don't paste real variant rows into ChatGPT or other tools.
Share the header, or rows from `engine/tests/data/tiny.vcf`, instead.

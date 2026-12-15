"""Tests for step 1.9. Run with:  uv run pytest -k step_1_9 -v"""

import polars as pl

from genvisnx.cli import run


def test_step_1_9_run_writes_parquet(tiny_vcf, tmp_path):
    # tmp_path is a fresh temporary folder pytest gives every test
    result = run(tiny_vcf, str(tmp_path))

    for name in ["sites.parquet", "calls.parquet", "variants.parquet"]:
        assert (tmp_path / name).exists(), f"{name} was not written"

    assert result == tmp_path / "variants.parquet"
    assert pl.read_parquet(result).height == 12

"""Tests for steps 1.3 and 1.4.

    uv run pytest -k step_1_3 -v
    uv run pytest -k step_1_4 -v
"""

import polars as pl
from conftest import assert_schema

from genvisnx.schema import CALLS_SCHEMA, SITES_SCHEMA
from genvisnx.vcf_extract import extract_calls, extract_sites


# ── Step 1.3 ─────────────────────────────────────────────────────
def test_step_1_3_sites_schema(tiny_vcf):
    assert_schema(extract_sites(tiny_vcf), SITES_SCHEMA)


def test_step_1_3_multiallelic_is_split(tiny_vcf):
    sites = extract_sites(tiny_vcf)
    # 5 records, but chr17:7675088 has 2 alts → 6 rows
    assert sites.height == 6
    alts = sites.filter(pl.col("pos") == 7675088)["alt"].to_list()
    assert alts == ["T", "A"]


def test_step_1_3_filter_pass(tiny_vcf):
    sites = extract_sites(tiny_vcf)
    lowqual = sites.filter(pl.col("pos") == 28100000)["filter"].item()
    assert lowqual == "LowQual"
    others = sites.filter(pl.col("pos") != 28100000)["filter"].unique().to_list()
    assert others == ["PASS"], "PASS records should say 'PASS', not None"


def test_step_1_3_csq_raw_kept(tiny_vcf):
    sites = extract_sites(tiny_vcf)
    flt3 = sites.filter(pl.col("pos") == 28018505)["csq_raw"].item()
    assert flt3.startswith("A|missense_variant|MODERATE|FLT3")


# ── Step 1.4 ─────────────────────────────────────────────────────
def test_step_1_4_calls_schema(tiny_vcf):
    assert_schema(extract_calls(tiny_vcf), CALLS_SCHEMA)


def test_step_1_4_one_row_per_allele_per_sample(tiny_vcf):
    # 6 alt alleles × 2 samples
    assert extract_calls(tiny_vcf).height == 12


def test_step_1_4_multiallelic_counts(tiny_vcf):
    calls = extract_calls(tiny_vcf)
    row = calls.filter(
        (pl.col("pos") == 7675088) & (pl.col("alt") == "A") & (pl.col("sample_id") == "TUMOR")
    )
    assert row["ref_count"].item() == 100
    assert row["alt_count"].item() == 10, "alt 'A' is the 2nd alt → AD column index 2"


def test_step_1_4_missing_is_null(tiny_vcf):
    calls = extract_calls(tiny_vcf)
    row = calls.filter((pl.col("pos") == 7676000) & (pl.col("sample_id") == "NORMAL"))
    assert row["ref_count"].item() is None, "missing AD should become null, not a negative number"
    assert row["alt_count"].item() is None

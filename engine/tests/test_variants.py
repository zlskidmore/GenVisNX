"""Tests for step 1.8. Run with:  uv run pytest -k step_1_8 -v"""

import polars as pl
import pytest
from conftest import CSQ_FIELDS, assert_schema

from genvisnx.csq import explode_csq, pick_transcript
from genvisnx.schema import VARIANTS_SCHEMA
from genvisnx.variants import build_variants
from genvisnx.vcf_extract import extract_calls, extract_sites


@pytest.fixture
def variants(tiny_vcf):
    annotated = pick_transcript(explode_csq(extract_sites(tiny_vcf), CSQ_FIELDS))
    return build_variants(annotated, extract_calls(tiny_vcf))


def _row(df, pos, sample, alt=None):
    cond = (pl.col("pos") == pos) & (pl.col("sample_id") == sample)
    if alt is not None:
        cond = cond & (pl.col("alt") == alt)
    return df.filter(cond)


def test_step_1_8_schema(variants):
    assert_schema(variants, VARIANTS_SCHEMA)


def test_step_1_8_row_count(variants):
    assert variants.height == 12


def test_step_1_8_flt3(variants):
    r = _row(variants, 28018505, "TUMOR")
    assert r["gene"].item() == "FLT3"
    assert r["hgvsp"].item() == "p.Asp835Tyr"
    assert r["protein_pos"].item() == 835
    assert r["depth"].item() == 412
    assert r["vaf"].item() == pytest.approx(160 / 412)


def test_step_1_8_multiallelic_vaf(variants):
    r = _row(variants, 7675088, "TUMOR", alt="A")
    assert r["depth"].item() == 110   # ref 100 + this alt 10
    assert r["vaf"].item() == pytest.approx(10 / 110)


def test_step_1_8_missing_sample(variants):
    r = _row(variants, 7676000, "NORMAL")
    assert r["vaf"].item() is None


def test_step_1_8_no_protein_change(variants):
    r = _row(variants, 28100000, "TUMOR")
    assert r["hgvsp"].item() is None
    assert r["protein_pos"].item() is None

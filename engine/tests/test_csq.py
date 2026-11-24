"""Tests for steps 1.5 – 1.7.

    uv run pytest -k step_1_5 -v
    uv run pytest -k step_1_6 -v     (needs step 1.3 done)
    uv run pytest -k step_1_7 -v     (needs steps 1.3, 1.5, 1.6 done)
"""

import polars as pl
import pytest
from conftest import CSQ_FIELDS

from genvisnx.csq import explode_csq, pick_transcript, to_vep_allele
from genvisnx.schema import SITES_SCHEMA
from genvisnx.vcf_extract import extract_sites


# ── Step 1.5 ─────────────────────────────────────────────────────
@pytest.mark.parametrize(
    ("ref", "alt", "expected"),
    [
        ("C", "A", "A"),       # SNV
        ("A", "AT", "T"),      # insertion
        ("A", "ATTG", "TTG"),  # longer insertion
        ("CAG", "C", "-"),     # deletion
        ("AC", "GT", "GT"),    # MNV, same length
        ("CA", "G", "G"),      # complex: no shared first base
    ],
)
def test_step_1_5_to_vep_allele(ref, alt, expected):
    assert to_vep_allele(ref, alt) == expected


# ── Step 1.6 ─────────────────────────────────────────────────────
def test_step_1_6_columns(tiny_vcf):
    out = explode_csq(extract_sites(tiny_vcf), CSQ_FIELDS)
    expected = [c for c in SITES_SCHEMA if c != "csq_raw"] + CSQ_FIELDS
    assert out.columns == expected


def test_step_1_6_one_row_per_entry(tiny_vcf):
    out = explode_csq(extract_sites(tiny_vcf), CSQ_FIELDS)
    # entries: TET2 1 + FLT3 2 + intron 1 + (TP53 multiallelic 2 entries × 2 alt rows) + ins 1
    assert out.height == 9


def test_step_1_6_empty_is_null(tiny_vcf):
    out = explode_csq(extract_sites(tiny_vcf), CSQ_FIELDS)
    intron = out.filter(pl.col("pos") == 28100000)
    assert intron["HGVSp"].item() is None, 'empty CSQ fields ("") should become null'


# ── Step 1.7 ─────────────────────────────────────────────────────
@pytest.fixture
def picked(tiny_vcf):
    return pick_transcript(explode_csq(extract_sites(tiny_vcf), CSQ_FIELDS))


def test_step_1_7_one_row_per_site(picked):
    assert picked.height == 6
    assert "vep_allele" not in picked.columns, "drop helper columns before returning"


def test_step_1_7_prefers_canonical(picked):
    flt3 = picked.filter(pl.col("pos") == 28018505)
    assert flt3["Feature"].item() == "ENST00000241453"


def test_step_1_7_multiallelic_matches_allele(picked):
    tp53 = picked.filter(pl.col("pos") == 7675088).sort("alt")
    assert tp53["alt"].to_list() == ["A", "T"]
    assert tp53["HGVSp"].to_list() == ["p.Arg175Leu", "p.Arg175His"]


def test_step_1_7_indels_keep_annotation(picked):
    deletion = picked.filter(pl.col("pos") == 105236720)
    insertion = picked.filter(pl.col("pos") == 7676000)
    assert deletion["SYMBOL"].item() == "TET2", "deletion lost its CSQ: check to_vep_allele"
    assert insertion["SYMBOL"].item() == "TP53", "insertion lost its CSQ: check to_vep_allele"

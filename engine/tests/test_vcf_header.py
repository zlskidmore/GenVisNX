"""Tests for step 1.2. Run with:  uv run pytest -k step_1_2 -v"""

from conftest import CSQ_FIELDS

from genvisnx.vcf_header import get_csq_fields, get_samples


def test_step_1_2_samples(tiny_vcf):
    assert get_samples(tiny_vcf) == ["TUMOR", "NORMAL"]


def test_step_1_2_csq_fields(tiny_vcf):
    assert get_csq_fields(tiny_vcf) == CSQ_FIELDS

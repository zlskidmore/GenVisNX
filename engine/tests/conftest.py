"""Shared test setup. pytest loads this file automatically.

You don't need to edit anything in tests/. These files are the "answer checker".
Reading them is a good way to learn, though: each test shows exactly
what a function is expected to return.
"""

from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]          # the GenVisNX folder

# ── Where test data lives ─────────────────────────────────────────
UNIT_DATA = REPO / "data" / "test"                  # tiny made-up files, one folder per test topic

TINY_VCF = str(UNIT_DATA / "tiny.vcf")

CSQ_FIELDS = [
    "Allele", "Consequence", "IMPACT", "SYMBOL", "Gene",
    "Feature", "BIOTYPE", "CANONICAL", "HGVSp", "Protein_position",
]


@pytest.fixture
def tiny_vcf() -> str:
    """Path to the synthetic 5-record test VCF."""
    return TINY_VCF


def assert_schema(df, schema: dict) -> None:
    """Check column names, order and types, with a readable error."""
    assert list(df.columns) == list(schema), (
        f"\nColumns differ.\n  got:      {list(df.columns)}\n  expected: {list(schema)}"
    )
    for name, dtype in schema.items():
        assert df.schema[name] == dtype, (
            f"\nColumn '{name}' has type {df.schema[name]}, expected {dtype}"
        )

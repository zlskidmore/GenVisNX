"""
═══════════════════════════════════════════════════════════════════
 test_cohort.py · The sample sheet and cohort.json
═══════════════════════════════════════════════════════════════════

 Run:   uv run pytest tests/test_cohort.py -v

 The test files are tiny and synthetic:
   tests/data/cohort/sheet.tsv   7 samples (A–G) from 6 subjects
   tests/data/cn/manifest.tsv    the CN manifest (A–F, caller "generic")
                                 E failed; G was never run
═══════════════════════════════════════════════════════════════════
"""

import json
from pathlib import Path

import polars as pl
import pytest

from genvisnx.cn_manifest import read_manifest
from genvisnx.cohort import (
    attribute_columns,
    build_cohort,
    cohort_to_json,
    join_cn_module,
    main,
    read_sample_sheet,
    write_cohort_json,
)

DATA = Path(__file__).parent / "data"
SHEET = DATA / "cohort" / "sheet.tsv"
CN_MANIFEST = DATA / "cn" / "manifest.tsv"

# The committed demo (made by web/cn-portal/demo/make_demo.py + this CLI)
DEMO = Path(__file__).parents[2] / "web" / "data" / "demo"


def write_tsv(tmp_path: Path, name: str, text: str) -> Path:
    """Write a small TSV for a one-off test case."""
    path = tmp_path / name
    path.write_text(text)
    return path


# ═════════════════════════════════════════════════════════════════
#  1. Reading the sample sheet
# ═════════════════════════════════════════════════════════════════
def test_sheet_columns_ids_first_then_attributes():
    sheet = read_sample_sheet(SHEET)
    # headers are lower-cased ("Classification" → "classification")
    assert sheet.columns == ["subject_id", "sample_id", "classification", "tissue", "sex"]
    assert attribute_columns(sheet) == ["classification", "tissue", "sex"]


def test_sheet_values_trimmed_and_blanks_are_null():
    sheet = read_sample_sheet(SHEET)
    row = dict(zip(sheet["sample_id"], sheet["classification"]))
    assert row["B"] == "Subtype A"                     # trailing space removed
    tissue = dict(zip(sheet["sample_id"], sheet["tissue"]))
    assert tissue["E"] is None                         # empty cell → null


def test_sheet_sex_spellings_tidied():
    sheet = read_sample_sheet(SHEET)
    sex = dict(zip(sheet["sample_id"], sheet["sex"]))
    assert sex == {"A": "XX", "B": "XY", "C": "XX", "D": "XY", "E": "XX", "F": None, "G": "XY"}


def test_sheet_without_sample_id_is_refused(tmp_path):
    path = write_tsv(tmp_path, "s.tsv", "subject_id\tclass\nP1\tX\n")
    with pytest.raises(ValueError, match="missing column"):
        read_sample_sheet(path)


def test_sheet_blank_id_is_refused(tmp_path):
    path = write_tsv(tmp_path, "s.tsv", "subject_id\tsample_id\nP1\tS1\n\tS2\n")
    with pytest.raises(ValueError, match="no subject_id"):
        read_sample_sheet(path)


def test_sheet_duplicate_sample_is_refused(tmp_path):
    # the same sample under two subjects is also caught by this
    path = write_tsv(tmp_path, "s.tsv", "subject_id\tsample_id\nP1\tS1\nP2\tS1\n")
    with pytest.raises(ValueError, match="more than once"):
        read_sample_sheet(path)


def test_sheet_colon_in_column_name_is_refused(tmp_path):
    path = write_tsv(tmp_path, "s.tsv", "subject_id\tsample_id\tcn:cnvkit\nP1\tS1\tprofiled\n")
    with pytest.raises(ValueError, match="reserved"):
        read_sample_sheet(path)


# ═════════════════════════════════════════════════════════════════
#  2. Joining the CN manifest
# ═════════════════════════════════════════════════════════════════
def test_cn_status_per_sample():
    cohort = build_cohort(SHEET, {"cn": CN_MANIFEST})
    status = dict(zip(cohort["sample_id"], cohort["cn:generic"]))
    assert status == {
        "A": "profiled", "B": "profiled", "C": "profiled", "D": "profiled",
        "E": "failed",       # in the manifest, profiling failed
        "F": "profiled",
        "G": None,           # not in the manifest: never run
    }


def test_join_keeps_sheet_order_and_every_sample():
    cohort = build_cohort(SHEET, {"cn": CN_MANIFEST})
    assert cohort["sample_id"].to_list() == list("ABCDEFG")


def test_one_column_per_caller_in_alphabetical_order():
    sheet = read_sample_sheet(SHEET)
    manifest = pl.DataFrame({
        "caller":    ["dragen", "cnvkit", "cnvkit"],
        "sample_id": ["A",      "A",      "B"],
        "status":    ["failed", "profiled", "profiled"],
        "sex":       [None, None, None],
    })
    cohort = join_cn_module(sheet, manifest)
    assert cohort.columns[-2:] == ["cn:cnvkit", "cn:dragen"]
    assert cohort.filter(pl.col("sample_id") == "B")["cn:dragen"].to_list() == [None]


def test_manifest_sample_missing_from_sheet_is_refused(tmp_path):
    sheet = write_tsv(tmp_path, "s.tsv", "subject_id\tsample_id\nP1\tA\n")
    with pytest.raises(ValueError, match="not in the sample sheet"):
        build_cohort(sheet, {"cn": CN_MANIFEST})


def test_sex_disagreement_is_refused(tmp_path):
    # the CN manifest says A is female; this sheet says male
    sheet = write_tsv(tmp_path, "s.tsv",
                      "subject_id\tsample_id\tsex\n" +
                      "".join(f"P{s}\t{s}\t{'XY' if s == 'A' else ''}\n" for s in "ABCDEF"))
    with pytest.raises(ValueError, match="sex differs"):
        build_cohort(sheet, {"cn": CN_MANIFEST})


def test_unknown_sex_on_either_side_is_not_a_clash():
    # F is NA in both files; G only in the sheet. Neither should raise.
    build_cohort(SHEET, {"cn": CN_MANIFEST})


def test_unknown_module_is_refused():
    with pytest.raises(ValueError, match="unknown module"):
        build_cohort(SHEET, {"rna": CN_MANIFEST})


# ═════════════════════════════════════════════════════════════════
#  3. cohort.json
# ═════════════════════════════════════════════════════════════════
def test_json_shape():
    cohort = build_cohort(SHEET, {"cn": CN_MANIFEST})
    data = cohort_to_json(cohort, attribute_columns(cohort), "Test", synthetic=True)

    assert data["cohort"] == "Test"
    assert data["synthetic"] is True
    assert data["attributes"] == ["classification", "tissue", "sex"]   # no "cn:…" here
    assert data["modules"] == [{
        "id": "cn", "label": "Copy number", "href": "cn-portal/",
        "callers": [{"id": "generic", "label": "Generic table"}],
    }]
    # columnar: every column has one value per sample
    lengths = {col: len(values) for col, values in data["samples"].items()}
    assert set(lengths.values()) == {7}


def test_no_module_means_no_module_entry():
    cohort = build_cohort(SHEET, {})
    data = cohort_to_json(cohort, attribute_columns(cohort), "Test")
    assert data["modules"] == []


def test_written_file_round_trips(tmp_path):
    cohort = build_cohort(SHEET, {"cn": CN_MANIFEST})
    data = cohort_to_json(cohort, attribute_columns(cohort), "Test")
    path = write_cohort_json(data, tmp_path / "out" / "cohort.json")
    assert json.loads(path.read_text()) == data         # nulls survive as null


def test_cli(tmp_path, capsys):
    out = tmp_path / "cohort.json"
    main([str(SHEET), "--module", f"cn={CN_MANIFEST}", "--name", "CLI test", "-o", str(out)])
    data = json.loads(out.read_text())
    assert data["cohort"] == "CLI test"
    assert data["synthetic"] is False
    assert "7 samples from 6 subjects" in capsys.readouterr().out


# ═════════════════════════════════════════════════════════════════
#  4. The committed demo is exactly what the engine makes
# ═════════════════════════════════════════════════════════════════
#
#   make_demo.py writes the two input TSVs; the CLI turns them into
#   cohort.json. If someone regenerates one but not the other, this
#   test fails and says how to fix it.
# ─────────────────────────────────────────────────────────────────
def test_demo_cohort_json_is_up_to_date(tmp_path):
    rebuilt = tmp_path / "cohort.json"
    main([
        str(DEMO / "cohort.tsv"),
        "--module", f"cn={DEMO / 'cn-manifest.tsv'}",
        "--name", "Synthetic demo cohort",
        "--synthetic",
        "-o", str(rebuilt),
    ])
    committed = json.loads((DEMO / "cohort.json").read_text())
    assert json.loads(rebuilt.read_text()) == committed, (
        "web/data/demo/cohort.json is out of date. Rebuild it with the command "
        "in web/data/demo/README.md"
    )


def test_demo_cn_counts_match_the_cn_portal_manifest():
    """The cohort's CN columns agree with the numbers the CN page shows."""
    committed = json.loads((DEMO / "cohort.json").read_text())
    cn_page = json.loads((DEMO.parents[1] / "cn-portal" / "data" / "demo" / "manifest.json").read_text())
    for caller in cn_page["callers"]:
        statuses = committed["samples"][f"cn:{caller['id']}"]
        assert statuses.count("profiled") == caller["n_profiled"]
        assert statuses.count("failed") == caller["n_failed"]

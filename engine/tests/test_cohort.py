"""
═══════════════════════════════════════════════════════════════════
 test_cohort.py · The sample sheet and cohort.json
═══════════════════════════════════════════════════════════════════

 Run:   uv run pytest tests/test_cohort.py -v

 The test files are tiny and synthetic:
   tests/data/cohort/sheet.tsv   7 samples (A–G) from 6 subjects
   tests/data/cn/manifest.tsv    the CN manifest (A–F, caller "generic")
                                 E failed; G was never run
   tests/data/mut/manifest.tsv   the mutation manifest (A–D, caller "vep")
                                 C failed; E, F, G were never sequenced
═══════════════════════════════════════════════════════════════════
"""

import json
from pathlib import Path

import polars as pl
import pytest

from genvisnx.cn_manifest import read_manifest
from genvisnx.cohort import (
    attribute_columns,
    attribute_types,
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
MUT_MANIFEST = DATA / "mut" / "manifest.tsv"

# The committed demo (made by web/cn-portal/demo/make_demo.py + this CLI)
DEMO = Path(__file__).parents[2] / "web" / "data" / "demo"


def write_tsv(tmp_path: Path, name: str, text: str) -> Path:
    """Write a small sheet (TSV, or CSV if the name ends .csv) for one test."""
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
#  1b. CSV sheets and numeric attributes (cohort/csv-numeric)
# ═════════════════════════════════════════════════════════════════
#
#   One small sheet, written as CSV, with every kind of column:
#
#     purity   decimals, one blank           → numeric (Float64)
#     stage    whole numbers                 → numeric (Int64)
#     grade    numbers but one "high"        → category (text)
#     site     names                         → category
# ─────────────────────────────────────────────────────────────────
MIXED_CSV = (
    "# a comment line, ignored as in TSVs\n"
    "subject_id,sample_id,purity,stage,grade,site\n"
    "P1,S1,0.62,1,2,Site 01\n"
    "P1,S2,,2,3,Site 01\n"
    "P2,S3, 0.48 ,3,high,Site 02\n"
)


def test_csv_sheet_is_read_like_a_tsv(tmp_path):
    sheet = read_sample_sheet(write_tsv(tmp_path, "s.csv", MIXED_CSV))
    assert sheet.columns == ["subject_id", "sample_id", "purity", "stage", "grade", "site"]
    assert sheet["sample_id"].to_list() == ["S1", "S2", "S3"]
    assert sheet["site"].to_list() == ["Site 01", "Site 01", "Site 02"]


def test_numeric_columns_become_numbers(tmp_path):
    sheet = read_sample_sheet(write_tsv(tmp_path, "s.csv", MIXED_CSV))
    assert sheet.schema["purity"] == pl.Float64
    assert sheet["purity"].to_list() == [0.62, None, 0.48]     # blank stays missing
    assert sheet.schema["stage"] == pl.Int64                   # whole numbers stay whole
    assert sheet["stage"].to_list() == [1, 2, 3]


def test_one_word_keeps_a_column_as_text(tmp_path):
    sheet = read_sample_sheet(write_tsv(tmp_path, "s.csv", MIXED_CSV))
    assert sheet.schema["grade"] == pl.String
    assert sheet["grade"].to_list() == ["2", "3", "high"]


def test_attribute_types(tmp_path):
    sheet = read_sample_sheet(write_tsv(tmp_path, "s.csv", MIXED_CSV))
    assert attribute_types(sheet) == {
        "purity": "numeric", "stage": "numeric", "grade": "category", "site": "category",
    }


def test_empty_or_infinite_columns_stay_categories(tmp_path):
    #   an all-blank column has nothing to be numeric about, and "inf"
    #   parses as a number but can't be drawn on a slider
    path = write_tsv(tmp_path, "s.tsv",
                     "subject_id\tsample_id\tnotes\tratio\nP1\tS1\t\t1\nP2\tS2\t\tinf\n")
    sheet = read_sample_sheet(path)
    assert attribute_types(sheet) == {"notes": "category", "ratio": "category"}


def test_numbers_are_json_numbers(tmp_path):
    sheet = read_sample_sheet(write_tsv(tmp_path, "s.csv", MIXED_CSV))
    data = cohort_to_json(sheet, attribute_columns(sheet), "Test", synthetic=True)
    assert data["attribute_types"]["purity"] == "numeric"
    assert data["samples"]["purity"] == [0.62, None, 0.48]
    assert data["samples"]["grade"] == ["2", "3", "high"]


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


# ─────────────────────────────────────────────────────────────────
#  2b. The mutation module: same manifest format, its own prefix
# ─────────────────────────────────────────────────────────────────
def test_mut_status_per_sample():
    cohort = build_cohort(SHEET, {"mut": MUT_MANIFEST})
    status = dict(zip(cohort["sample_id"], cohort["mut:vep"]))
    assert status == {
        "A": "profiled", "B": "profiled", "C": "failed", "D": "profiled",
        "E": None, "F": None, "G": None,                # never sequenced
    }


def test_two_modules_side_by_side():
    cohort = build_cohort(SHEET, {"cn": CN_MANIFEST, "mut": MUT_MANIFEST})
    assert cohort.columns[-2:] == ["cn:generic", "mut:vep"]
    assert cohort["sample_id"].to_list() == list("ABCDEFG")   # still one row per sample


def test_modules_listed_in_app_order():
    # MODULES order (cn, then mut), whatever order the arguments came in
    cohort = build_cohort(SHEET, {"mut": MUT_MANIFEST, "cn": CN_MANIFEST})
    data = cohort_to_json(cohort, attribute_columns(cohort), "Test")
    assert [m["id"] for m in data["modules"]] == ["cn", "mut"]
    assert data["modules"][1] == {
        "id": "mut", "label": "Mutations", "href": "mutation/",
        "callers": [{"id": "vep", "label": "VEP VCF"}],
    }


def test_sv_module_is_known_and_last():
    # the structural-variant page reuses the mutation manifest format
    cohort = build_cohort(SHEET, {"sv": MUT_MANIFEST, "cn": CN_MANIFEST})
    data = cohort_to_json(cohort, attribute_columns(cohort), "Test")
    assert [m["id"] for m in data["modules"]] == ["cn", "sv"]
    assert data["modules"][1]["href"] == "sv/"


def test_mut_columns_are_not_attributes():
    cohort = build_cohort(SHEET, {"mut": MUT_MANIFEST})
    assert "mut:vep" not in attribute_columns(cohort)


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
    assert data["attribute_types"] == {
        "classification": "category", "tissue": "category", "sex": "category",
    }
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
        str(DEMO / "cohort.csv"),
        "--module", f"cn={DEMO / 'cn-manifest.tsv'}",
        "--module", f"mut={DEMO / 'mut-manifest.tsv'}",
        "--module", f"sv={DEMO / 'sv-manifest.tsv'}",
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

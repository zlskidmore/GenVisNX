"""
═══════════════════════════════════════════════════════════════════
 Tests · CNVkit call.cns → the Copy number page (branch cn/cnvkit-reader)
═══════════════════════════════════════════════════════════════════

 Run them:   cd engine && uv run pytest tests/test_cn_cnvkit.py -v

 The made-up cohort in data/test/cnvkit/:
   A (XX)  chr1 loss in two touching pieces (cn 1, then cn 0), chr7 gain
   B (XY)  chr1 loss, chr7 gain; a chrM row to drop; a file with another name
   C (?)   nothing on the autosomes; chrX cn 1, but sex unknown
   D       in the manifest with no file;  E  not in the manifest
═══════════════════════════════════════════════════════════════════
"""

import json

import polars as pl
import pytest

from conftest import UNIT_DATA, assert_schema
from genvisnx.cn_bundle import main
from genvisnx.cn_cnvkit import find_files, read_cnvkit_calls
from genvisnx.cn_recurrence import recurrence
from genvisnx.cohort import build_cohort
from genvisnx.genome import CHROM_ORDER
from genvisnx.schema import CN_CALLS_SCHEMA

DATA = UNIT_DATA / "cnvkit"
SHEET = DATA / "cohort.csv"
MANIFEST = DATA / "manifest.csv"


@pytest.fixture
def calls() -> pl.DataFrame:
    # we EXPECT the warning about B's chrM row
    with pytest.warns(UserWarning, match="chrM"):
        return read_cnvkit_calls(SHEET, MANIFEST)


def directions(calls, sample, chrom):
    return calls.filter((pl.col("sample_id") == sample) & (pl.col("chrom") == chrom))["direction"].to_list()


# ─────────────────────────────────────────────────────────────────
#  1. Reading
# ─────────────────────────────────────────────────────────────────
def test_schema(calls):
    assert_schema(calls, CN_CALLS_SCHEMA)


def test_coordinates_are_used_as_they_are(calls):
    first = calls.row(0, named=True)
    assert (first["start"], first["end"]) == (10000, 350000)


def test_direction_comes_from_cn(calls):
    assert directions(calls, "A", "chr1") == ["neutral", "loss", "loss"]
    assert directions(calls, "A", "chr7") == ["gain"]


def test_chrx_depends_on_sex(calls):
    assert directions(calls, "A", "chrX") == ["neutral"]   # XX, cn 2
    assert directions(calls, "B", "chrX") == ["neutral"]   # XY, cn 1
    assert directions(calls, "C", "chrX") == [None]        # unknown: can't say


def test_file_column():
    files = find_files(MANIFEST)
    assert files["A"].name == "A.call.cns"
    assert files["B"].name == "b_renamed.call.cns"
    assert "D" not in files                                # no file: not counted


# ─────────────────────────────────────────────────────────────────
#  2. Mistakes fail loudly
# ─────────────────────────────────────────────────────────────────
def one_sample(tmp_path, cns_text):
    """The SMALLEST inputs allowed: only the required columns."""
    (tmp_path / "c.csv").write_text("subject,sample\nP1,S1\n")
    (tmp_path / "m.csv").write_text("sample_id,caller,file\nS1,cnvkit,S1.call.cns\n")
    if cns_text:
        (tmp_path / "S1.call.cns").write_text(cns_text)
    return tmp_path / "c.csv", tmp_path / "m.csv"


def test_missing_file(tmp_path):
    with pytest.raises(ValueError, match="S1.call.cns"):
        read_cnvkit_calls(*one_sample(tmp_path, None))


def test_plain_cns_has_no_calls(tmp_path):
    with pytest.raises(ValueError, match="cnvkit.py call"):
        read_cnvkit_calls(*one_sample(tmp_path, "chromosome\tstart\tend\tlog2\nchr1\t0\t10\t0.1\n"))


def test_wrong_genome_build(tmp_path):
    text = "chromosome\tstart\tend\tlog2\tcn\nchr1\t0\t249000000\t0.1\t2\n"
    with pytest.raises(ValueError, match="genome build"):
        read_cnvkit_calls(*one_sample(tmp_path, text))


def test_only_the_required_columns(tmp_path):
    text = "chromosome\tstart\tend\tlog2\tcn\nchr1\t0\t10\t-1\t1\nchrX\t0\t10\t-1\t1\n"
    calls = read_cnvkit_calls(*one_sample(tmp_path, text))
    assert calls["direction"].to_list() == ["loss", None]    # no sex: chrX can't be judged


def test_no_file_column(tmp_path):
    sheet, manifest = one_sample(tmp_path, None)
    manifest.write_text("sample_id,caller\nS1,cnvkit\n")
    with pytest.raises(ValueError, match="'file'"):
        read_cnvkit_calls(sheet, manifest)


def test_status_is_not_a_column(tmp_path):
    sheet, manifest = one_sample(tmp_path, None)
    manifest.write_text("sample_id,caller,file,status\nS1,cnvkit,S1.call.cns,failed\n")
    with pytest.raises(ValueError, match="remove the `status` column"):
        read_cnvkit_calls(sheet, manifest)


def test_cohort_status_comes_from_the_files():
    """genvisnx-cohort reads the same manifest: no file → null, "not run"."""
    cohort = build_cohort(SHEET, {"cn": MANIFEST})
    assert dict(zip(cohort["sample_id"], cohort["cn:cnvkit"])) == {
        "A": "profiled", "B": "profiled", "C": "profiled", "D": None, "E": None,
    }


def test_sample_not_in_the_sheet(tmp_path):
    sheet, manifest = one_sample(tmp_path, None)
    sheet.write_text("subject,sample\nP1,SOMEONE_ELSE\n")
    with pytest.raises(ValueError, match="not in the sample sheet"):
        read_cnvkit_calls(sheet, manifest)


# ─────────────────────────────────────────────────────────────────
#  3. Counting
# ─────────────────────────────────────────────────────────────────
def test_recurrence_by_hand(calls):
    #   A loss  [350000 ─────────────── 500000)   two touching calls, one vote
    #   B loss       [400000 ── 480000)
    assert recurrence(calls)["chr1"] == {
        "start": [350000, 400000, 480000],
        "end":   [400000, 480000, 500000],
        "gain":  [0, 0, 0],
        "loss":  [1, 2, 1],
        "loh":   [0, 0, 0],                     # no minor copy number here
    }
    assert "chrX" not in recurrence(calls)


# ─────────────────────────────────────────────────────────────────
#  4. The whole command
# ─────────────────────────────────────────────────────────────────
@pytest.mark.filterwarnings("ignore:CNVkit")
def test_command_writes_what_the_page_reads(tmp_path, capsys):
    main([str(SHEET), str(MANIFEST), "--name", "Test", "-o", str(tmp_path)])

    caller = json.loads((tmp_path / "manifest.json").read_text())["callers"][0]
    assert (caller["n_profiled"], caller["n_failed"]) == (3, 0)

    # every chromosome has a calls file, with no neutral rows
    for chrom in CHROM_ORDER:
        rows = json.loads((tmp_path / "calls" / "cnvkit" / f"{chrom}.json").read_text())
        assert set(rows["direction"]) <= {"gain", "loss"}

    # one sample's segments include the neutral ones
    evidence = json.loads((tmp_path / "samples" / "cnvkit" / "chr1" / "A.json").read_text())
    assert evidence["segments"]["log2"] == [-0.01, -0.35, -1.2]

    printed = capsys.readouterr().out
    assert "3 of 5 samples" in printed
    assert "1 sample(s) have no sex" in printed

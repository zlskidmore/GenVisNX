"""
═══════════════════════════════════════════════════════════════════
 Tests · DRAGEN cnv.vcf.gz → the Copy number page (branch cn/dragen)
═══════════════════════════════════════════════════════════════════

 Run them:   cd engine && uv run pytest tests/test_cn_dragen.py -v

 The made-up cohort in data/test/dragen/ (positions count from 1;
 rows with ALT <DEL>/<DUP>/<CNV> have POS on the padding base before):
   A (XX, purity 0.3)
       chr1  1–1,000,000          REF   CN 2           normal
       chr1  1,000,001–3,000,000  LOSS  CN 1  SM 0.85  a loss
       chr1  3,000,001–3,005,000  GAIN  CN 3           filtered (cnvLength)
       chr7  1,000,001–5,000,000  GAIN  CN 4           a gain
       chrX  1–2,000,000          REF   CN 2           normal for XX
   B (XY, no purity: as from a germline run)
       chr2  CN 2, MCN 0   copy-neutral LOH: direction "loh"
       chrX  CN 1, MCN 0   normal for XY (one copy: nothing to lose, so not loh)
       chr7  CN 1          filtered (cnvQual), and no SM
   D   in the manifest with no file
═══════════════════════════════════════════════════════════════════
"""

import gzip
import json
import math
import shutil

import polars as pl
import pytest

from conftest import UNIT_DATA, assert_schema
from genvisnx.cn_bundle import callers_in, write_bundle
from genvisnx.cn_dragen import read_dragen_calls, read_dragen_vcf
from genvisnx.schema import CN_CALLS_SCHEMA

DATA = UNIT_DATA / "dragen"
SHEET = DATA / "cohort.csv"
MANIFEST = DATA / "manifest.csv"


@pytest.fixture
def read():
    # we EXPECT the note about B's chr7 row, which has no SM
    with pytest.warns(UserWarning, match="no segment mean"):
        return read_dragen_calls(SHEET, MANIFEST)


def rows(calls, sample, chrom):
    return calls.filter((pl.col("sample_id") == sample) & (pl.col("chrom") == chrom)).sort("start")


# ─────────────────────────────────────────────────────────────────
#  1. Reading
# ─────────────────────────────────────────────────────────────────
def test_schema(read):
    calls, _ = read
    assert_schema(calls, CN_CALLS_SCHEMA)
    assert set(calls["sample_id"]) == {"A", "B"}               # D has no file


def test_pos_and_the_padding_base(read):
    #   REF row:    POS 1         … END 1,000,000   →   [0, 1,000,000)
    #   <DEL> row:  POS 1,000,000 (padding) … END 3,000,000
    #               → first base 1,000,001      →   [1,000,000, 3,000,000)
    #   so the segments touch, as DRAGEN's do
    calls, _ = read
    chr1 = rows(calls, "A", "chr1")
    assert chr1["start"].to_list() == [0, 1_000_000, 3_000_000]
    assert chr1["end"].to_list() == [1_000_000, 3_000_000, 3_005_000]


def test_direction_comes_from_cn(read):
    calls, _ = read
    assert rows(calls, "A", "chr1")["direction"].to_list() == ["neutral", "loss", "gain"]
    assert rows(calls, "A", "chr7")["direction"].to_list() == ["gain"]


def test_chrx_depends_on_sex(read):
    calls, _ = read
    assert rows(calls, "A", "chrX")["direction"].to_list() == ["neutral"]     # XX, CN 2
    assert rows(calls, "B", "chrX")["direction"].to_list() == ["neutral"]     # XY, CN 1


def test_filters_and_minor_copy_number(read):
    calls, _ = read
    assert rows(calls, "A", "chr1")["filter"].to_list() == ["PASS", "PASS", "cnvLength"]
    loh = rows(calls, "B", "chr2")                       # CN 2, MCN 0: copy-neutral LOH
    assert loh["direction"].to_list() == ["loh"] and loh["minor_cn"].to_list() == [0]
    assert loh["event_class"].to_list() == ["cnloh"]


def test_level_is_log2_of_the_segment_mean(read):
    calls, _ = read
    assert math.isclose(rows(calls, "A", "chr1")["log2"][1], math.log2(0.85))
    assert rows(calls, "B", "chr7")["log2"].to_list() == [None]             # SM "."


def test_purity(read):
    _, purity = read
    assert purity == {"A": 0.3, "B": None}


def test_gzipped(tmp_path):
    path = tmp_path / "A.cnv.vcf.gz"
    with gzip.open(path, "wt") as out:
        out.write((DATA / "A.cnv.vcf").read_text())
    calls, purity = read_dragen_vcf(path, "A")
    assert calls.height == 5 and purity == 0.3


# ─────────────────────────────────────────────────────────────────
#  2. Mistakes fail loudly
# ─────────────────────────────────────────────────────────────────
def edited(tmp_path, change):
    path = tmp_path / "x.cnv.vcf"
    path.write_text(change((DATA / "A.cnv.vcf").read_text()))
    return path


def test_id_must_agree_with_pos(tmp_path):
    #   a <DEL> row with no padding base (POS = the first base) would
    #   shift that call by one: refuse rather than guess
    path = edited(tmp_path, lambda t: t.replace("chr1\t1000000\tDRAGEN:LOSS", "chr1\t1000001\tDRAGEN:LOSS"))
    with pytest.raises(ValueError, match="positions"):
        read_dragen_vcf(path, "A")


def test_not_dragen(tmp_path):
    path = edited(tmp_path, lambda t: t.replace("##source=DRAGEN_CNV\n", ""))
    with pytest.raises(ValueError, match="DRAGEN_CNV"):
        read_dragen_vcf(path, "A")


def test_na_is_missing(tmp_path):
    #   DRAGEN writes NA for a value it couldn't estimate: missing, not an error
    path = edited(tmp_path, lambda t: t.replace("./.:1:0:0.850000:10", "./.:NA:NA:NA:10"))
    calls, _ = read_dragen_vcf(path, "A")
    assert calls.filter(pl.col("start") == 1_000_000).select("total_cn", "minor_cn", "log2").row(0) == (None, None, None)


def test_not_a_number_says_where(tmp_path):
    path = edited(tmp_path, lambda t: t.replace("./.:1:0:0.850000:10", "./.:one:0:0.850000:10"))
    with pytest.raises(ValueError, match=r"line \d+, CN: 'one'"):
        read_dragen_vcf(path, "A")


def test_two_sample_columns(tmp_path):
    path = edited(tmp_path, lambda t: t.replace("\tTUMOUR\n", "\tTUMOUR\tNORMAL\n"))
    with pytest.raises(ValueError, match="2 sample columns"):
        read_dragen_vcf(path, "A")


# ─────────────────────────────────────────────────────────────────
#  3. The bundle: one manifest, several callers
# ─────────────────────────────────────────────────────────────────
def test_bundle_writes_dragen_with_purity(tmp_path):
    with pytest.warns(UserWarning, match="no segment mean"):        # B's chr7 row
        manifest = write_bundle(SHEET, MANIFEST, tmp_path, "Test")
    (entry,) = manifest["callers"]
    assert entry["id"] == "dragen" and entry["label"] == "DRAGEN"
    #   n_calls is every gain and loss written, filtered ones too (as for
    #   CNVkit): A's loss, two gains (one filtered), B's filtered loss.
    #   The page leaves the filtered ones out when it counts.
    assert entry["n_profiled"] == 2 and entry["n_calls"] == 4
    sample = json.loads((tmp_path / "samples" / "dragen" / "chr1" / "A.json").read_text())
    assert sample["purity"] == 0.3


def test_both_callers_in_one_manifest(tmp_path):
    #   CNVkit's made-up files next to DRAGEN's, one manifest for both
    for f in (UNIT_DATA / "cnvkit").glob("*.cns"):
        shutil.copy(f, tmp_path)
    for f in DATA.glob("*.vcf"):
        shutil.copy(f, tmp_path)
    (tmp_path / "cohort.csv").write_text("subject,sample,sex\nP1,A,XX\nP2,B,XY\n")
    (tmp_path / "m.csv").write_text(
        "sample_id,caller,file\nA,cnvkit,A.call.cns\nA,dragen,A.cnv.vcf\nB,dragen,B.cnv.vcf\n")
    assert callers_in(tmp_path / "m.csv") == ["cnvkit", "dragen"]
    with pytest.warns(UserWarning, match="no segment mean"):        # B's chr7 row
        manifest = write_bundle(tmp_path / "cohort.csv", tmp_path / "m.csv", tmp_path / "out", "Test")
    assert [c["id"] for c in manifest["callers"]] == ["cnvkit", "dragen"]


def test_unknown_caller(tmp_path):
    (tmp_path / "m.csv").write_text("sample_id,caller,file\nA,purple,A.txt\n")
    with pytest.raises(ValueError, match="purple"):
        callers_in(tmp_path / "m.csv")

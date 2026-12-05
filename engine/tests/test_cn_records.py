"""
═══════════════════════════════════════════════════════════════════
 Tests · copy-number records (branch cn/records)
═══════════════════════════════════════════════════════════════════

 Run them:   cd engine && uv run pytest tests/test_cn_records.py -v

 Fixtures (all synthetic) in tests/data/cn/:
   manifest.tsv        6 samples: A–D, F profiled (F has unknown sex), E failed
   calls_events.tsv    1-based, R-style headers, text event labels
   calls_total_cn.tsv  0-based, integer copy numbers only

 The worked example from the plan lives in calls_events.tsv:

     A gain  1-based [11, 40]  →  0-based [10, 40)
     B gain  1-based [26, 50]  →  0-based [25, 50)
═══════════════════════════════════════════════════════════════════
"""

from pathlib import Path

import polars as pl
import pytest

from conftest import assert_schema
from genvisnx.cn_generic import read_generic_calls
from genvisnx.cn_manifest import read_manifest
from genvisnx.cn_records import count_profiled, is_counted_expr, to_half_open
from genvisnx.genome import genome_layout, normalize_chrom
from genvisnx.schema import CN_CALLS_SCHEMA, CN_SAMPLES_SCHEMA

CN_DATA = Path(__file__).parent / "data" / "cn"


# ─────────────────────────────────────────────────────────────────
#  Shared fixtures
# ─────────────────────────────────────────────────────────────────
@pytest.fixture
def samples() -> pl.DataFrame:
    return read_manifest(CN_DATA / "manifest.tsv")


@pytest.fixture
def event_calls(samples) -> pl.DataFrame:
    # pytest.warns: we EXPECT a warning about the chrUn row being dropped
    with pytest.warns(UserWarning, match="chrUn"):
        return read_generic_calls(
            CN_DATA / "calls_events.tsv", samples,
            coordinates="one_based_closed", caller="generic",
        )


@pytest.fixture
def cn_calls(samples) -> pl.DataFrame:
    return read_generic_calls(
        CN_DATA / "calls_total_cn.tsv", samples,
        coordinates="zero_based_half_open", caller="generic",
    )


def write_tsv(tmp_path: Path, text: str) -> Path:
    """Write a small throwaway TSV for one test. `|` stands for a tab."""
    path = tmp_path / "calls.tsv"
    path.write_text(text.replace("|", "\t"))
    return path


# ═════════════════════════════════════════════════════════════════
#  genome.py
# ═════════════════════════════════════════════════════════════════
def test_normalize_chrom_spellings():
    assert normalize_chrom("1") == "chr1"
    assert normalize_chrom("CHR7") == "chr7"
    assert normalize_chrom("x") == "chrX"
    assert normalize_chrom("23") == "chrX"


def test_genome_layout_offsets():
    layout = genome_layout("GRCh38")
    assert layout["chrom"][0] == "chr1" and layout["offset"][0] == 0
    # chr2 starts where chr1 ends
    assert layout["offset"][1] == layout["length"][0]


# ═════════════════════════════════════════════════════════════════
#  Manifest: the denominator
# ═════════════════════════════════════════════════════════════════
def test_manifest_schema_and_sex_spellings(samples):
    assert_schema(samples, CN_SAMPLES_SCHEMA)
    sex = dict(zip(samples["sample_id"], samples["sex"]))
    assert sex == {"A": "XX", "B": "XY", "C": "XX", "D": "XY", "E": "XX", "F": None}


def test_denominator_counts_event_free_but_not_failed(samples):
    # A, B, C, D, F are profiled. D has no events and still counts. E failed.
    assert count_profiled(samples, "generic") == 5


def test_manifest_rejects_duplicate_samples(tmp_path):
    path = write_tsv(tmp_path, "sample_id|caller|status\nA|generic|profiled\nA|generic|profiled\n")
    with pytest.raises(ValueError, match="listed twice"):
        read_manifest(path)


def test_manifest_rejects_unknown_status(tmp_path):
    path = write_tsv(tmp_path, "sample_id|caller|status\nA|generic|done\n")
    with pytest.raises(ValueError, match="status"):
        read_manifest(path)


# ═════════════════════════════════════════════════════════════════
#  Coordinates
# ═════════════════════════════════════════════════════════════════
def test_to_half_open_moves_only_start():
    df = pl.DataFrame({"start": [11], "end": [40]})
    out = to_half_open(df, "one_based_closed")
    assert out.row(0) == (10, 40)                    # same 30 bases
    assert to_half_open(df, "zero_based_half_open").row(0) == (11, 40)


def test_to_half_open_rejects_typos():
    with pytest.raises(ValueError, match="coordinates"):
        to_half_open(pl.DataFrame({"start": [1], "end": [2]}), "1-based")


def test_worked_example_coordinates(event_calls):
    gains = (
        event_calls
        .filter((pl.col("chrom") == "chr1") & (pl.col("direction") == "gain"))
        .sort("call_id")
        .select("sample_id", "start", "end")
        .rows()
    )
    assert gains == [("A", 10, 40), ("B", 25, 50), ("A", 29, 35)]


# ═════════════════════════════════════════════════════════════════
#  Reading an event-label table
# ═════════════════════════════════════════════════════════════════
def test_event_calls_schema(event_calls):
    assert_schema(event_calls, CN_CALLS_SCHEMA)


def test_overlapping_calls_are_kept(event_calls):
    # A has two overlapping gains. Both rows stay; merging happens at counting time.
    a_gains = event_calls.filter((pl.col("sample_id") == "A") & (pl.col("direction") == "gain"))
    assert a_gains.height == 2


def test_labels_map_to_direction_and_keep_their_wording(event_calls):
    pairs = set(zip(event_calls["event_class"], event_calls["direction"]))
    assert ("amplification", "gain") in pairs
    assert ("deep_deletion", "loss") in pairs
    assert ("cn_loh", "neutral") in pairs


def test_filter_column_is_kept_not_applied(event_calls):
    # Filtering is decided when counting. The reader keeps every call.
    assert set(event_calls["filter"]) == {"PASS", "lowQual"}


def test_unknown_contigs_are_dropped(event_calls):
    assert set(event_calls["chrom"]) <= {"chr1", "chr7", "chrX"}
    # call_id still points at the original row (row 5 was the chrUn one)
    assert 5 not in event_calls["call_id"].to_list()


def test_unknown_label_is_an_error(tmp_path, samples):
    path = write_tsv(tmp_path, "sample|chrom|start|end|event\nA|1|1|10|dupl\n")
    with pytest.raises(ValueError, match="dupl"):
        read_generic_calls(path, samples, "one_based_closed", caller="generic")


# ═════════════════════════════════════════════════════════════════
#  Reading an integer copy-number table
# ═════════════════════════════════════════════════════════════════
def test_direction_from_total_cn_uses_sex(cn_calls):
    got = {
        (row["sample_id"], row["chrom"]): row["direction"]
        for row in cn_calls.iter_rows(named=True)
    }
    assert got[("A", "chrX")] == "loss"      # XX: 1 copy < 2
    assert got[("B", "chrX")] == "neutral"   # XY: 1 copy = 1
    assert got[("F", "chrX")] is None        # sex unknown → can't say
    assert got[("C", "chr2")] == "gain"      # 3 > 2
    assert got[("D", "chr2")] == "neutral"   # 2 = 2
    assert got[("B", "chrY")] == "loss"      # XY: 0 copies < 1


def test_total_cn_calls_schema(cn_calls):
    assert_schema(cn_calls, CN_CALLS_SCHEMA)
    assert cn_calls["event_class"].null_count() == cn_calls.height


def test_log2_only_table_is_refused(tmp_path, samples):
    path = write_tsv(tmp_path, "sample|chrom|start|end|log2\nA|1|1|10|-0.8\n")
    with pytest.raises(ValueError, match="only log2"):
        read_generic_calls(path, samples, "one_based_closed", caller="generic")


def test_missing_caller_is_an_error(tmp_path, samples):
    path = write_tsv(tmp_path, "sample|chrom|start|end|event\nA|1|1|10|gain\n")
    with pytest.raises(ValueError, match="caller"):
        read_generic_calls(path, samples, "one_based_closed")


# ═════════════════════════════════════════════════════════════════
#  The counting rule (decided 2026-12-04)
#    filtered calls → not counted;  unknown sex on chrX/Y → not counted
# ═════════════════════════════════════════════════════════════════
def counted_ids(calls: pl.DataFrame) -> set[tuple[str, str, str]]:
    """(sample, chrom, direction) for every call that counts."""
    kept = calls.filter(is_counted_expr())
    return set(zip(kept["sample_id"], kept["chrom"], kept["direction"]))


def test_filtered_calls_are_not_counted(event_calls):
    # C has a PASS deep deletion and a lowQual loss on chr7: only the PASS one counts
    c_losses = event_calls.filter(
        (pl.col("sample_id") == "C") & is_counted_expr()
    )
    assert c_losses["filter"].to_list() == ["PASS"]


def test_neutral_calls_are_not_counted(event_calls):
    # B's CN-LOH on chrX is neutral, so it never counts
    assert ("B", "chrX", "neutral") not in counted_ids(event_calls)


def test_unknown_sex_on_chrX_is_not_counted(cn_calls):
    counted = counted_ids(cn_calls)
    assert ("A", "chrX", "loss") in counted      # sex known (XX): counts
    assert not any(s == "F" for s, _, _ in counted)   # sex unknown: never counts


def test_missing_filter_means_passed(cn_calls):
    # calls_total_cn.tsv has no filter column, so every call is "not filtered"
    assert ("C", "chr2", "gain") in counted_ids(cn_calls)


# ═════════════════════════════════════════════════════════════════
#  Validation
# ═════════════════════════════════════════════════════════════════
@pytest.mark.parametrize(
    "row, message",
    [
        ("A|1|50|10|gain",          "end ≤ start"),        # backwards interval
        ("A|1|1|300000000|gain",    "genome build"),       # longer than chr1
        ("Z|1|1|10|gain",           "not in the manifest"),
        ("E|1|1|10|gain",           "failed"),             # failed sample has calls
    ],
)
def test_validation_catches(tmp_path, samples, row, message):
    path = write_tsv(tmp_path, f"sample|chrom|start|end|event\n{row}\n")
    with pytest.raises(ValueError, match=message):
        read_generic_calls(path, samples, "one_based_closed", caller="generic")

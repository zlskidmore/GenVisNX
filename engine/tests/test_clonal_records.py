"""
Tests for clonal_records.py · run from engine/:  uv run pytest tests/test_clonal_records.py

The made-up subjects, data/test/clonal/ (the same files your pipeline writes):

  S1  one founder:  (((2)1)0)root;     two samples, S1_base and S1_day90
        chr2:25234373:C:T    clone 0   → clonal
        chr4:105243567:C:T   clone 0   → clonal
        chr4:105269680:G:A   clone 1   → subclonal
        chr21:34792223:G:A   clone 2   → subclonal
        chr17:7674220:C:T    clone -1  → outlier
      has pyclone.clusters.tsv

  S2  two founders (a forest):  ((1)0,2)root;     one sample, S2_base
        clone 0, clone 2     → co-founder
        clone 1              → subclonal
      no pyclone.clusters.tsv (it's optional)
"""

import shutil
from pathlib import Path

import pytest

from genvisnx import clonal_records as cr

UNIT = Path(__file__).resolve().parents[2] / "data" / "test" / "clonal"


# ─────────────────────────────────────────────────────────────────
#  1. Reading Newick
# ─────────────────────────────────────────────────────────────────
def test_a_chain():
    assert cr.parse_newick("(((2)1)0)root;") == {"2": "1", "1": "0", "0": "root"}


def test_siblings():
    assert cr.parse_newick("((1)0,2)root;") == {"1": "0", "0": "root", "2": "root"}


def test_spaces_newlines_and_branch_lengths_are_ignored():
    assert cr.parse_newick(" ((1:0.2)0:0.5, 2)root ;\n") == {"1": "0", "0": "root", "2": "root"}


@pytest.mark.parametrize("bad", [
    "(((2)1)0)root",        # no ";"
    "((2)1)0)root;",        # ")" with no "("
    "(((2)1)0root;",        # "(" never closed
    "((2)1,2)root;",        # 2 named twice
    "((2),1)root;",         # a node with no name
    "(1)root,(2)other;",    # two top nodes
])
def test_broken_trees_stop_with_a_message(bad):
    with pytest.raises(ValueError):
        cr.parse_newick(bad)


def test_the_top_must_be_root():
    with pytest.raises(ValueError, match="'root'"):
        cr.check_tree(cr.parse_newick("((2)1)0;"), "tree.nwk")


# ─────────────────────────────────────────────────────────────────
#  2. The one rule
# ─────────────────────────────────────────────────────────────────
def test_one_founder_is_clonal():
    parent = cr.parse_newick("(((2)1)0)root;")
    assert [cr.clonal_status(c, parent) for c in ["0", "1", "2", "-1"]] == [
        "clonal", "subclonal", "subclonal", "outlier",
    ]


def test_several_founders_are_co_founders():
    parent = cr.parse_newick("((1)0,2)root;")
    assert cr.founders(parent) == ["0", "2"]
    assert [cr.clonal_status(c, parent) for c in ["0", "1", "2"]] == [
        "co-founder", "subclonal", "co-founder",
    ]


def test_a_clone_not_in_the_tree_is_an_error():
    with pytest.raises(ValueError, match="isn't in the tree"):
        cr.clonal_status("7", cr.parse_newick("(0)root;"))


def test_earliest_status():
    assert cr.earliest_status(["subclonal", "clonal"]) == "clonal"
    assert cr.earliest_status(["outlier", "co-founder", "subclonal"]) == "co-founder"
    assert cr.earliest_status(["outlier"]) == "outlier"


# ─────────────────────────────────────────────────────────────────
#  3. A whole folder
# ─────────────────────────────────────────────────────────────────
def status_by_mutation(subject):
    rows = subject.mutations.select("mutation_id", "status").unique().rows()
    return dict(rows)


def test_s1():
    s1 = cr.read_subject(UNIT / "S1", "S1")
    assert s1.samples == ["S1_base", "S1_day90"]
    assert s1.founders == ["0"]
    assert status_by_mutation(s1) == {
        "chr2:25234373:C:T": "clonal",
        "chr4:105243567:C:T": "clonal",
        "chr4:105269680:G:A": "subclonal",
        "chr21:34792223:G:A": "subclonal",
        "chr17:7674220:C:T": "outlier",
    }
    assert s1.mutations.height == 5 * 2                   # mutation × sample


def test_s1_keeps_pyclones_error_bar_and_certainty():
    s1 = cr.read_subject(UNIT / "S1", "S1")
    assert {"pyclone_ccf_std", "pyclone_prob"} <= set(s1.mutations.columns)
    assert s1.mutations["pyclone_prob"].null_count() == 0


def test_s1_prevalence_is_nested():
    """A child clone is never bigger than its parent: that's what makes a fish plot drawable."""
    s1 = cr.read_subject(UNIT / "S1", "S1")
    for sample in s1.samples:
        ccf = dict(s1.prevalence.filter(sample_id=sample).select("clone_id", "ccf").rows())
        for child, up in s1.parent.items():
            assert ccf[child] <= ccf[up]


def test_s2_two_founders_and_no_pyclone_file():
    s2 = cr.read_subject(UNIT / "S2", "S2")
    assert s2.founders == ["0", "2"]
    assert set(status_by_mutation(s2).values()) == {"co-founder", "subclonal"}
    assert "pyclone_prob" not in s2.mutations.columns


def test_complete():
    assert cr.is_complete(UNIT / "S1")
    assert not cr.is_complete(UNIT)


# ─────────────────────────────────────────────────────────────────
#  4. Files that disagree stop with a message
# ─────────────────────────────────────────────────────────────────
@pytest.fixture
def s1_copy(tmp_path):
    folder = tmp_path / "S1"
    shutil.copytree(UNIT / "S1", folder)
    return folder


def test_a_mutation_in_two_clones(s1_copy):
    path = s1_copy / cr.MUTATIONS_FILE
    lines = path.read_text().splitlines()
    lines[2] = lines[2].replace("\t0\t2\t", "\t1\t2\t", 1)   # chr2 mutation: clone 1 in day 90
    path.write_text("\n".join(lines) + "\n")
    with pytest.raises(ValueError, match="different clones"):
        cr.read_subject(s1_copy, "S1")


def test_a_clone_missing_from_the_tree(s1_copy):
    (s1_copy / cr.TREE_FILE).write_text("((1)0)root;\n")      # no clone 2
    with pytest.raises(ValueError, match=r"\['2'\] aren't in"):
        cr.read_subject(s1_copy, "S1")


def test_a_missing_column(s1_copy):
    path = s1_copy / cr.PREVALENCE_FILE
    path.write_text(path.read_text().replace("clonal_prev", "clonal_prevalence"))
    with pytest.raises(ValueError, match="missing column"):
        cr.read_subject(s1_copy, "S1")

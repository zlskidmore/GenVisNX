"""The demo cohort (demo/make_cohort.py): are the committed files what the script makes?

This is also the one test that runs EVERY genvisnx-* tool, from caller
files to the pages' data, on a whole cohort.
"""

import csv
import gzip
import json
import shutil
import sys

import pytest

from conftest import REPO

sys.path.insert(0, str(REPO / "demo"))
import make_cohort  # noqa: E402  (demo/ isn't a package, so its folder goes on the path first)

BUILT = REPO / "web" / "data" / "demo"


@pytest.fixture(scope="module")
def remade(tmp_path_factory):
    """The whole demo, made again in a temporary folder: (inputs, built)."""
    folder = tmp_path_factory.mktemp("demo")
    inputs, built = folder / "inputs", folder / "demo"
    shutil.copytree(BUILT / "annotation", built / "annotation")      # the genes aren't made here
    make_cohort.make_inputs(inputs)
    make_cohort.build_quietly(inputs, built)
    return inputs, built


def content(path):
    """A file's bytes; a .gz one unzipped (the same text can be zipped in different ways)."""
    return gzip.decompress(path.read_bytes()) if path.suffix == ".gz" else path.read_bytes()


def files_in(folder):
    return {str(p.relative_to(folder)): p for p in folder.rglob("*") if p.is_file() and p.name != ".DS_Store"}


def test_the_committed_demo_is_up_to_date(remade):
    """If this fails: cd engine && uv run python ../demo/make_cohort.py, and commit web/data/demo/."""
    _, built = remade
    committed, new = files_in(BUILT), files_in(built)
    assert set(committed) == set(new)
    assert [name for name in new if content(new[name]) != content(committed[name])] == []


def test_every_module_says_it_is_made_up():
    for name in ["cohort.json", "cn/manifest.json", "clonal/manifest.json"]:
        assert json.loads((BUILT / name).read_text())["synthetic"] is True


def test_three_solid_cancers_and_generic_labels(remade):
    inputs, _ = remade
    with open(inputs / "cohort.csv") as f:
        rows = list(csv.DictReader(f))
    assert {r["cancer_type"] for r in rows} == {"CRC", "NSCLC", "Melanoma"}
    assert all(r["subject_id"].startswith("SUBJ-") and r["sample_id"].startswith("SAMP-") for r in rows)
    assert len({r["sample_id"] for r in rows}) == len(rows) == 60


def test_the_demo_only_has_its_seven_chromosomes():
    chroms = make_cohort.CHROMS
    for name in ["cn/manifest.json", "mut/manifest.json"]:
        manifest = json.loads((BUILT / name).read_text())
        assert [c["chrom"] for c in manifest["chromosomes"]] == chroms
        assert manifest["chromosomes"][0]["offset"] == 0            # laid end to end, no gaps
    sv = json.loads((BUILT / "sv.json").read_text())
    assert sv["chromosomes"] == chroms
    assert {end["chrom"] for e in sv["events"] for end in (e["a"], e["b"])} <= set(chroms)

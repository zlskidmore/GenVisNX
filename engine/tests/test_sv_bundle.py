"""
Tests for sv_bundle.py (genvisnx-sv) · run from engine/:  uv run pytest tests/test_sv_bundle.py

The made-up cohort, data/test/sv/ (DRAGEN-style, PR:SR, no GT):

  A  tumour/normal VCF, the NORMAL column first ("A_normal", then "A")
       chr1:1000-5000 DEL         tumour has reads        → A's
       chr1:9000-12000 DEL        only the NORMAL has reads → not A's
       chr7 DUP:TANDEM            → type DUP
       chr8 INS                   → left out (one breakpoint)
       chr9–chr22 BND pair        → one event, not two
       chr12 BND pair, filtered   → left out, counted once
       chrUn contig DEL           → left out (off the genome)
  B  tumour only (one column), the SAME record IDs as A:
       the same chr1 DEL, and the same translocation (from the chr22 side)
       → merged with A's: one event each, two carriers
       chr3 INV                   → B's
  C  no file → not a sample of the module
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from genvisnx import sv_bundle

UNIT = Path(__file__).resolve().parents[2] / "data" / "test" / "sv"
SV_VCF_JS = Path(__file__).resolve().parents[2] / "web" / "sv" / "js" / "sv-vcf.js"


@pytest.fixture(scope="module")
def built():
    return sv_bundle.build(UNIT / "manifest.csv")


def by_type(built, sv_type):
    return [e for e in built["events"] if e["type"] == sv_type]


# ─────────────────────────────────────────────────────────────────
#  1. Who counts
# ─────────────────────────────────────────────────────────────────
def test_samples_are_the_rows_with_a_file(built):
    assert built["samples"] == ["A", "B"]                    # C has no file


def test_only_the_tumour_column_is_read(built):
    # chr1:9000 has reads in A's NORMAL only: reading both columns
    # would have made A a carrier
    starts = [e["a"]["pos"] for e in by_type(built, "DEL")]
    assert starts == [1000]


def test_what_is_left_out(built):
    assert built["skipped"] == {"filtered": 1, "insertions": 1, "offGenome": 1, "unknownType": 0}


def test_dup_tandem_is_a_dup(built):
    (dup,) = by_type(built, "DUP")
    assert (dup["a"]["pos"], dup["b"]["pos"], dup["join"]) == (50000, 80000, "5to3")


# ─────────────────────────────────────────────────────────────────
#  2. Across samples
# ─────────────────────────────────────────────────────────────────
def test_same_sv_in_two_samples_is_one_event(built):
    (deletion,) = by_type(built, "DEL")
    assert [c["sample"] for c in deletion["carriers"]] == ["A", "B"]
    assert deletion["carriers"][1]["pr"] == [10, 5]           # B's own reads


def test_translocation_merges_whichever_side_was_kept(built):
    (bnd,) = by_type(built, "BND")                           # A kept chr9's side, B chr22's
    assert [c["sample"] for c in bnd["carriers"]] == ["A", "B"]
    assert (bnd["a"]["chrom"], bnd["b"]["chrom"]) == ("chr9", "chr22")


def test_keys_say_whose_record_it_is(built):
    # The same ID is in both files; keys must still be unique
    keys = [e["key"] for e in built["events"]]
    assert len(keys) == len(set(keys))
    assert "B/DRAGEN:INV:8:0:1:0:0:0" in keys


# ─────────────────────────────────────────────────────────────────
#  3. The manifest
# ─────────────────────────────────────────────────────────────────
def test_unknown_caller_is_an_error(tmp_path):
    (tmp_path / "m.csv").write_text("sample_id,caller,file\nA,gridss,A.vcf\n")
    with pytest.raises(ValueError, match="gridss"):
        sv_bundle.build(tmp_path / "m.csv")


def test_tumour_normal_vcf_without_the_sample_name_is_an_error(tmp_path):
    shutil.copy(UNIT / "A.sv.vcf", tmp_path / "A.sv.vcf")
    (tmp_path / "m.csv").write_text("sample_id,caller,file\nNOT_A,dragen,A.sv.vcf\n")
    with pytest.raises(ValueError, match="which column is NOT_A"):
        sv_bundle.build(tmp_path / "m.csv")


def test_the_command_writes_json(tmp_path, capsys):
    out = tmp_path / "sv.json"
    sv_bundle.main([str(UNIT / "manifest.csv"), "-o", str(out)])
    data = json.loads(out.read_text())
    assert data["format"] == 1 and len(data["events"]) == 4
    assert "2 samples (2 with an SV), 6 calls → 4 events" in capsys.readouterr().out


# ─────────────────────────────────────────────────────────────────
#  4. Python and the page agree
# ─────────────────────────────────────────────────────────────────
#  The page reads a VCF with parseSvVcf (sv-vcf.js). On a one-column
#  file, sv_bundle must give the very same events (keys aside: ours say
#  whose record it is). Needs node; skipped without it.
# ─────────────────────────────────────────────────────────────────
@pytest.mark.skipif(shutil.which("node") is None, reason="node isn't installed")
def test_same_events_as_the_page():
    script = (
        f"import {{ parseSvVcf }} from {json.dumps(SV_VCF_JS.as_uri())};"
        "import { readFileSync } from 'node:fs';"
        f"const parsed = parseSvVcf(readFileSync({json.dumps(str(UNIT / 'B.sv.vcf'))}, 'utf8'));"
        "console.log(JSON.stringify(parsed));"
    )
    result = subprocess.run(["node", "--input-type=module", "-e", script],
                            capture_output=True, text=True, check=True)
    page = json.loads(result.stdout)

    with open(UNIT / "B.sv.vcf") as handle:
        lines = iter(handle)
        sv_bundle.read_columns(lines, UNIT / "B.sv.vcf")
        skipped = {"filtered": 0, "insertions": 0, "offGenome": 0, "unknownType": 0}
        ours = sv_bundle.read_events(lines, "B", 9, skipped)

    for event in ours:
        event["key"] = event["key"].removeprefix("B/")
    assert ours == page["events"]
    assert skipped == page["skipped"]

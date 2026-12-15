"""
Tests for clonal_bundle.py (genvisnx-clonal) · run from engine/:  uv run pytest tests/test_clonal_bundle.py

The made-up cohort, data/test/clonal/ (see test_clonal_records.py for S1 and S2's trees):

  cohort.csv     S1 (S1_base, S1_day90), S2, S3, S4
  manifest.csv   S1 → S1/   S2 → S2/   S3 → blank (no clonal data)   S4 → S4/ (no .complete)

  The mutation bundle is made here, in a temporary folder (make_mut_bundle):
    chr2:25234373:C:T    DNMT3A   (S1 clonal; S2 co-founder)
    chr4:105243567:C:T   TET2     (S1 clonal)
    chr4:105269680:G:A   TET2     (S1 subclonal; S2 subclonal)
    chr21:34792223:G:A   RUNX1    (S1 subclonal)
    chr17:7674220:C:T    TP53     (S1 outlier)
    chr20:32434638:A:G   not in the bundle → S2's one mutation with no gene
"""

import gzip
import json
import struct
import shutil
from pathlib import Path

import pytest

from genvisnx import clonal_bundle as cb

UNIT = Path(__file__).resolve().parents[2] / "data" / "test" / "clonal"

CSQ_FIELDS = ["Allele", "Consequence", "IMPACT", "SYMBOL", "Gene",
              "Feature", "BIOTYPE", "CANONICAL", "HGVSp", "Protein_position"]

# (chrom, pos, ref, alt, gene, consequence, protein change)
CODING = [
    ("chr2", 25234373, "C", "T", "DNMT3A", "missense_variant", "p.R882H"),
    ("chr4", 105243567, "C", "T", "TET2", "stop_gained", "p.Q810*"),
    ("chr4", 105269680, "G", "A", "TET2", "missense_variant", "p.R1452W"),
    ("chr21", 34792223, "G", "A", "RUNX1", "missense_variant", "p.R201Q"),
    ("chr17", 7674220, "C", "T", "TP53", "missense_variant", "p.R248Q"),
]


def make_mut_bundle(folder: Path) -> Path:
    """The two files of genvisnx-mut's output that genvisnx-clonal reads."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "manifest.json").write_text(json.dumps({"csqFields": CSQ_FIELDS}))
    lines = ["chrom\tpos\tref\talt\tsample\tvaf\tcsq"]
    for sample in [0, 1]:                                   # the same site in two samples: one gene
        for chrom, pos, ref, alt, gene, consequence, hgvsp in CODING:
            csq = "|".join([alt, consequence, "MODERATE", gene, "ENSG0", "ENST0",
                            "protein_coding", "YES", hgvsp, "1"])
            lines.append(f"{chrom}\t{pos}\t{ref}\t{alt}\t{sample}\t0.4\t{csq}")
    (folder / "coding.tsv.gz").write_bytes(gzip.compress(("\n".join(lines) + "\n").encode()))
    return folder


@pytest.fixture(scope="module")
def mut_dir(tmp_path_factory):
    return make_mut_bundle(tmp_path_factory.mktemp("mut"))


@pytest.fixture(scope="module")
def built(mut_dir):
    return cb.build(UNIT / "cohort.csv", UNIT / "manifest.csv", mut_dir)


def rows_of(built, subject):
    return {r["mutation_id"]: r for r in built["mutations"] if r["subject"] == subject}


# ─────────────────────────────────────────────────────────────────
#  1. Who's in it
# ─────────────────────────────────────────────────────────────────
def test_subjects_are_the_finished_folders(built):
    assert built["manifest"]["subjects"] == {"S1": ["S1_base", "S1_day90"], "S2": ["S2_base"]}


def test_unfinished_and_blank_are_left_out(built):
    assert built["manifest"]["skipped"]["unfinished"] == ["S4"]       # no .complete
    # S3 had no folder at all: not a subject of the module, not "unfinished"


def test_samples_for_cohort_json(built):
    assert built["samples"] == [("S1_base", "phyclone"), ("S1_day90", "phyclone"), ("S2_base", "phyclone")]


def test_several_founders_are_listed(built):
    assert built["manifest"]["several_founders"] == ["S2"]


# ─────────────────────────────────────────────────────────────────
#  2. Genes and statuses
# ─────────────────────────────────────────────────────────────────
def test_s1_rows(built):
    rows = rows_of(built, "S1")
    assert {m: (r["gene"], r["status"]) for m, r in rows.items()} == {
        "chr2:25234373:C:T": ("DNMT3A", "clonal"),
        "chr4:105243567:C:T": ("TET2", "clonal"),
        "chr4:105269680:G:A": ("TET2", "subclonal"),
        "chr21:34792223:G:A": ("RUNX1", "subclonal"),
        "chr17:7674220:C:T": ("TP53", "outlier"),
    }


def test_a_row_has_its_ccf_in_every_sample(built):
    row = rows_of(built, "S1")["chr4:105269680:G:A"]
    assert row["ccf"] == {"S1_base": 0.7, "S1_day90": 0.60}
    assert row["consequence"] == "missense_variant"
    assert row["hgvsp"] == "p.R1452W"
    assert row["clone"] == "1"
    assert row["pyclone_prob"] == 0.97


def test_no_gene_is_counted_not_shown(built):
    assert set(rows_of(built, "S2")) == {"chr2:25234373:C:T", "chr4:105269680:G:A"}
    assert built["manifest"]["skipped"]["no_gene"] == 1


def test_s2_founder_is_a_co_founder(built):
    assert rows_of(built, "S2")["chr2:25234373:C:T"]["status"] == "co-founder"


# ─────────────────────────────────────────────────────────────────
#  3. Trees (for the fish plots)
# ─────────────────────────────────────────────────────────────────
def test_tree_entry(built):
    tree = built["trees"]["S1"]
    assert tree["parent"] == {"2": "1", "1": "0", "0": "root"}
    assert tree["founders"] == ["0"]
    assert tree["ccf"]["S1_day90"] == {"root": 1.0, "0": 0.98, "1": 0.6, "2": 0.05}
    assert tree["clonal_prev"]["S1_base"]["0"] == 0.25


# ─────────────────────────────────────────────────────────────────
#  4. Mistakes stop with a message
# ─────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("bad", ["chr2-25234373-C-T", "chr2:pos:C:T", "TET2"])
def test_mutation_id_must_be_chrom_pos_ref_alt(bad):
    with pytest.raises(ValueError, match="chrom:pos:ref:alt"):
        cb.parse_mutation_id(bad)


def test_mutation_id_chromosome_spelling():
    assert cb.parse_mutation_id("2:25234373:c:t") == ("chr2", 25234373, "C", "T")


def test_no_mutation_bundle(tmp_path):
    with pytest.raises(ValueError, match="genvisnx-mut first"):
        cb.read_gene_lookup(tmp_path)


@pytest.fixture
def copy(tmp_path):
    """A copy of the unit folder to break."""
    folder = tmp_path / "clonal"
    shutil.copytree(UNIT, folder)
    return folder


def test_a_subject_not_in_the_sheet(copy, mut_dir):
    (copy / "manifest.csv").write_text("subject_id,dir\nS1,S1\nS9,S2\n")
    with pytest.raises(ValueError, match=r"not in the sample sheet: \['S9'\]"):
        cb.build(copy / "cohort.csv", copy / "manifest.csv", mut_dir)


def test_a_sample_under_the_wrong_subject(copy, mut_dir):
    (copy / "manifest.csv").write_text("subject_id,dir\nS3,S2\n")     # S2's run listed as S3's
    with pytest.raises(ValueError, match="S2_base belongs to S2"):
        cb.build(copy / "cohort.csv", copy / "manifest.csv", mut_dir)


def test_a_missing_folder(copy, mut_dir):
    (copy / "manifest.csv").write_text("subject_id,dir\nS1,nowhere\n")
    with pytest.raises(ValueError, match="doesn't exist"):
        cb.build(copy / "cohort.csv", copy / "manifest.csv", mut_dir)


# ─────────────────────────────────────────────────────────────────
#  5. The command writes four files
# ─────────────────────────────────────────────────────────────────
def test_the_command(tmp_path, mut_dir, capsys):
    out = tmp_path / "out"
    cb.main([str(UNIT / "cohort.csv"), str(UNIT / "manifest.csv"), "--mut", str(mut_dir), "-o", str(out)])
    assert sorted(p.name for p in out.iterdir()) == ["ccf", "manifest.json", "mutations.json", "samples.csv", "trees.json"]
    assert sorted(p.name for p in (out / "ccf").iterdir()) == ["S1.bin", "S1.json"]
    assert json.loads((out / "manifest.json").read_text())["format"] == 1
    assert (out / "samples.csv").read_text().splitlines()[0] == "sample_id,caller"
    assert "2 subjects, 3 samples" in capsys.readouterr().out



# ─────────────────────────────────────────────────────────────────
#  Every mutation's CCF, per subject (the scatter's files)
# ─────────────────────────────────────────────────────────────────
def read_back(index: dict, data: bytes) -> dict:
    """{(mutation_id, sample): ccf or None}: the 2-byte numbers turned back into CCFs."""
    n = len(index["mutation_id"])
    units = struct.unpack(f"<{len(data) // 2}H", data)
    assert index["format"] == 2 and len(units) == n * len(index["samples"])
    return {
        (m, sample): (None if units[i * n + k] == cb.NO_CCF else units[i * n + k] / cb.CCF_STEPS)
        for i, sample in enumerate(index["samples"])
        for k, m in enumerate(index["mutation_id"])
    }


def test_only_subjects_with_an_input_get_a_scatter(built):
    assert list(built["ccf"]) == ["S1"]
    assert built["manifest"]["ccf"]["files"] == {"S1": "ccf/S1"}
    assert built["manifest"]["ccf"]["no_input"] == ["S2"]


def test_manifest_says_what_each_ccf_is_a_share_of(built):
    # S1's input has no tumour_content column: purity taken as 1, so its CCFs
    # are shares of all cells; S2 has no input file, so it isn't listed
    assert built["manifest"]["ccf"]["purity"] == {"S1": "assumed 1"}


def test_ccf_files_have_every_mutation_phyclone_placed(built):
    name, index, data = built["ccf"]["S1"]
    assert name == "S1"
    assert index["samples"] == ["S1_base", "S1_day90"]
    assert len(index["mutation_id"]) == 5                    # the outlier too
    assert index["clone"][index["mutation_id"].index("chr17:7674220:C:T")] == "-1"
    assert len(data) == 5 * 2 * 2                             # two bytes per mutation per sample
    assert index["purity"] == "assumed 1"                    # no tumour_content column


def test_each_mutation_gets_its_own_ccf_from_its_reads(built):
    _, index, data = built["ccf"]["S1"]
    back = read_back(index, data)
    # clone 0's two mutations: PhyClone says 0.95 for both; their reads differ
    assert back[("chr2:25234373:C:T", "S1_base")] == 1.0     # 50/100 reads × 2 copies
    assert back[("chr4:105243567:C:T", "S1_base")] == 0.9    # 45/100 × 2
    assert back[("chr21:34792223:G:A", "S1_day90")] == 0.06  # 3/100 × 2
    assert back[("chr17:7674220:C:T", "S1_base")] == 0.9     # 90/100 × 2 copies, on both (m = 2)
    assert back[("chr17:7674220:C:T", "S1_day90")] is None   # no row in the input


def test_input_rows_phyclone_did_not_report_are_counted(built):
    assert built["manifest"]["ccf"]["not_in_tree"] == 1     # chrX:1000:A:G
    assert built["manifest"]["ccf"]["no_reads"] == 1


def test_ccf_genes_line_up(built):
    _, index, _ = built["ccf"]["S1"]
    assert dict(zip(index["mutation_id"], index["gene"]))["chr2:25234373:C:T"] == "DNMT3A"


@pytest.mark.parametrize("args, expected", [
    ((50, 50, 1, 1, 2), 1.0),             # heterozygous, every cell
    ((80, 20, 1, 1, 2), 0.4),             # 20% VAF on 2 copies → 40% of cells
    ((10, 90, 2, 0, 2), 0.9),             # CN-LOH: on both copies (m = 2)
    ((40, 60, 1, 0, 2), 0.6),             # one copy left (a deletion of the other)
    ((80, 20, 1, 1, 2, 0.5), 0.8),        # purity 0.5: 20% VAF → 80% of cancer cells
    ((0, 0, 1, 1, 2), None),              # no reads
    ((50, 50, 0, 0, 2), None),            # no tumour copies
    ((0, 100, 1, 1, 2), 1.0),             # capped at 1
])
def test_mutation_ccf(args, expected):
    result = cb.mutation_ccf(*args)
    assert result == expected if expected is None else abs(result - expected) < 1e-9


def test_input_needs_its_columns(tmp_path):
    bad = tmp_path / "in.tsv"
    bad.write_text("mutation_id\tsample_id\tref_counts\nm\ts\t1\n")
    with pytest.raises(ValueError, match="alt_counts"):
        cb.read_pyclone_input(bad)


def test_a_missing_input_file(copy, mut_dir):
    (copy / "manifest.csv").write_text("subject_id,dir,input\nS1,S1,nowhere.tsv\n")
    with pytest.raises(ValueError, match="input file doesn't exist"):
        cb.build(copy / "cohort.csv", copy / "manifest.csv", mut_dir)


def test_ccf_unit_values():
    # 0.01% steps: 0.00004 rounds to 0, 0.84371 to 8437; above 1 is kept at 1
    assert [cb.ccf_units(v) for v in [0, 0.00004, 0.84371, 1, 1.2, None]] == [0, 0, 8437, 10_000, 10_000, 65_535]


def test_safe_names():
    taken: set[str] = set()
    assert cb.safe_name("SUBJ-0001", taken) == "SUBJ-0001"
    assert cb.safe_name("a/b c", taken) == "a_b_c"
    assert cb.safe_name("a b/c", taken) == "a_b_c-2"          # cleans to the same: numbered
    assert cb.safe_name("subj-0001", taken) == "subj-0001-2"  # same but for case
    assert cb.safe_name("../x", taken) == "_x"

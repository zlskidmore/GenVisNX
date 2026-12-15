"""
═══════════════════════════════════════════════════════════════════
 Tests · VCFs → the mutation pages' files (branch mut/prepare)
═══════════════════════════════════════════════════════════════════
 Every VCF here is made up, and small enough to count by eye.
"""

import gzip
import json
import re
from array import array
from pathlib import Path

import pytest

from genvisnx.mut_bundle import (
    SEVERITY, allele_fraction, carried_alleles, choose_column, main, pick_entry,
    vep_alleles, write_bundle,
)

ROOT = Path(__file__).resolve().parents[2]


# ─────────────────────────────────────────────────────────────────
#  Helpers: write a tiny VCF, and read back what was made from it
# ─────────────────────────────────────────────────────────────────
def vcf(path, columns, rows, extra=()):
    """rows: (chrom, pos, ref, alt, filter, csq, format, *samples)"""
    lines = ["##fileformat=VCFv4.2", *extra,
             '##INFO=<ID=CSQ,Number=.,Description="VEP. Format: Allele|Consequence|SYMBOL|CANONICAL">',
             "\t".join(["#CHROM", "POS", "ID", "REF", "ALT", "QUAL", "FILTER", "INFO", "FORMAT", *columns])]
    for chrom, pos, ref, alt, flt, csq, fmt, *cells in rows:
        lines.append("\t".join([chrom, str(pos), ".", ref, alt, ".", flt, f"DP=9;CSQ={csq}", fmt, *cells]))
    text = "\n".join(lines) + "\n"
    if path.suffix == ".gz":
        # two gzip blocks in a row, as bgzip writes them
        path.write_bytes(gzip.compress(text[:200].encode()) + gzip.compress(text[200:].encode()))
    else:
        path.write_text(text)


def manifest(folder, rows, columns="sample_id,caller,file"):
    path = folder / "mut-manifest.csv"
    path.write_text("\n".join([columns, *rows]) + "\n")
    return path


def mutations_in(out):
    """landscape.bin as [(chrom, position, consequence, sample)]."""
    info = json.loads((out / "manifest.json").read_text())
    n = info["nMutations"]
    with open(out / "landscape.bin", "rb") as f:
        columns = [array("I"), array("H"), array("H")]
        for column in columns:
            column.fromfile(f, n)
        assert f.read() == b""
    chrom = [c["chrom"] for c in info["chromosomes"] for _ in range(c["count"])]
    return [(chrom[i], p, info["consequences"][k], info["samples"][s])
            for i, (p, k, s) in enumerate(zip(*columns))]


# ─────────────────────────────────────────────────────────────────
#  The rules, one at a time
# ─────────────────────────────────────────────────────────────────
def test_severity_list_matches_the_pages():
    js = (ROOT / "web/mutation/js/consequence.js").read_text()
    table = re.search(r"TERM_TO_CLASS = \{(.*?)\}", js, re.S).group(1)
    classes = dict(re.findall(r'(\w+):\s+"(\w+)"', table))
    order = re.findall(r'"(\w+)"', re.search(r"SEVERITY = \[(.*?)\]", js).group(1))
    assert SEVERITY == {term: order.index(cls) for term, cls in classes.items()}


def test_vep_alleles():
    assert vep_alleles("C", ["T"]) == ["T"]
    assert vep_alleles("CAG", ["C"]) == ["-"]
    assert vep_alleles("C", ["T", "CT"]) == ["T", "CT"]       # the SNV stops the trimming


def test_pick_entry_isnt_fooled_by_the_gene_next_door():
    upstream = {"Consequence": "upstream_gene_variant", "SYMBOL": "NEXT", "CANONICAL": "YES"}
    missense = {"Consequence": "missense_variant", "SYMBOL": "MINE", "CANONICAL": "YES"}
    minor = {"Consequence": "stop_gained", "SYMBOL": "MINE", "CANONICAL": ""}
    assert pick_entry([upstream, minor, missense]) is missense
    assert pick_entry([{**upstream, "PICK": "1"}, missense])["SYMBOL"] == "NEXT"
    assert pick_entry([]) is None


def test_genotypes_and_allele_fractions():
    assert carried_alleles("0/1", 1) == [1]
    assert carried_alleles("1|2", 2) == [1, 2]
    assert carried_alleles("0/0", 1) == carried_alleles("./.", 1) == []
    assert carried_alleles(None, 2) == [1, 2]                 # Strelka: no genotype
    assert allele_fraction("30,10", 1) == "0.25"
    assert allele_fraction(None, 1) == allele_fraction("0,0", 1) == ""


def test_choose_column_never_guesses():
    pair = {"columns": ["blood", "tum"], "tumor": None}
    path = Path("x.vcf")
    assert choose_column(pair, "S1", "tum", path) == 10
    assert choose_column({**pair, "tumor": "tum"}, "S1", None, path) == 10
    assert choose_column({"columns": ["NORMAL", "TUMOR"], "tumor": None}, "S1", None, path) == 10
    assert choose_column({"columns": ["any"], "tumor": None}, "S1", None, path) == 9
    with pytest.raises(ValueError, match="which column is S1"):
        choose_column(pair, "S1", None, path)
    with pytest.raises(ValueError, match="which column is S1"):    # a typo isn't papered over
        choose_column(pair, "S1", "tumm", path)


# ─────────────────────────────────────────────────────────────────
#  The whole thing
# ─────────────────────────────────────────────────────────────────
@pytest.fixture
def built(tmp_path):
    """S1: its own bgzipped tumour/normal VCF. S2 and S3 share one VCF."""
    vcf(tmp_path / "S1.vcf.gz", ["NORMAL", "TUMOR"], [
        ("chr2", 500, "C", "T", "PASS", "T|intergenic_variant||", "GT:AD", "0/0:9,0", "0/1:30,10"),
        ("chr1", 2_500_000, "C", "T", "PASS", "T|missense_variant|AAA|YES", "GT:AD", "0/0:9,0", "0/1:5,5"),
        ("chr1", 900, "C", "T", "weak", "T|missense_variant|AAA|YES", "GT:AD", "0/0:9,0", "0/1:5,5"),
        ("chr1", 950, "C", "T", "PASS", "T|intron_variant|AAA|YES", "GT:AD", "0/1:5,5", "0/0:9,0"),
        ("chrUn_1", 5, "C", "T", "PASS", "T|intergenic_variant||", "GT:AD", "0/0:9,0", "0/1:5,5"),
    ])
    vcf(tmp_path / "both.vcf", ["S2", "S3"], [
        ("1", 100, "C", "T,A", "PASS", "T|intron_variant|AAA|YES,A|stop_gained|AAA|YES", "GT", "0/1", "0/2"),
    ])
    path = manifest(tmp_path, ["S1,vep,S1.vcf.gz", "S2,vep,both.vcf", "S3,vep,both.vcf", "S4,vep,"])
    out = tmp_path / "out"
    write_bundle(path, out)
    return out


def test_every_mutation_is_in_the_landscape_in_order(built):
    assert mutations_in(built) == [
        ("chr1", 99, "intron_variant", "S2"),
        ("chr1", 99, "stop_gained", "S3"),
        ("chr1", 2_499_999, "missense_variant", "S1"),
        ("chr2", 499, "intergenic_variant", "S1"),
    ]


def test_manifest_counts_what_was_left_out(built):
    info = json.loads((built / "manifest.json").read_text())
    assert info["samples"] == ["S1", "S2", "S3"]              # S4 has no file
    assert info["skipped"] == {"filtered": 1, "notCoding": 2, "noAnnotation": 0, "otherContig": 1,
                               "notCarried": 1}
    assert info["tiles"] == {"chr1": [0, 2]}                  # the intergenic one isn't near a gene


def test_coding_table_and_gene_pieces(built):
    rows = gzip.open(built / "coding.tsv.gz", "rt").read().splitlines()
    assert rows[1:] == [
        "chr1\t100\tC\tA\t2\t\tA|stop_gained|AAA|YES",
        "chr1\t2500000\tC\tT\t0\t0.5\tT|missense_variant|AAA|YES",
    ]
    piece = gzip.open(built / "variants/chr1/0.tsv.gz", "rt").read().splitlines()
    assert len(piece) == 3                                    # header + S2's intron + S3's stop
    assert json.loads((built / "genes.json").read_text()) == {"AAA": "chr1"}


# ─────────────────────────────────────────────────────────────────
#  Mistakes are caught
# ─────────────────────────────────────────────────────────────────
def test_wrong_genome_build_is_an_error(tmp_path):
    vcf(tmp_path / "a.vcf", ["S1"], [], extra=["##contig=<ID=1,length=249250621>"])     # GRCh37
    with pytest.raises(ValueError, match="another genome build"):
        write_bundle(manifest(tmp_path, ["S1,vep,a.vcf"]), tmp_path / "out")


def test_missing_vcf_and_missing_annotation(tmp_path):
    with pytest.raises(ValueError, match="not found"):
        write_bundle(manifest(tmp_path, ["S1,vep,gone.vcf"]), tmp_path / "out")
    (tmp_path / "a.vcf").write_text("##fileformat=VCFv4.2\n#CHROM\tPOS\n")
    with pytest.raises(ValueError, match="Annotate it with VEP"):
        write_bundle(manifest(tmp_path, ["S1,vep,a.vcf"]), tmp_path / "out")


def test_an_empty_sample_is_pointed_out(tmp_path, capsys):
    vcf(tmp_path / "a.vcf", ["S1"], [])
    vcf(tmp_path / "b.vcf", ["S2"], [("chr1", 5, "C", "T", "PASS", "T|intron_variant|AAA|YES", "GT", "0/1")])
    main([str(manifest(tmp_path, ["S1,vep,a.vcf", "S2,vep,b.vcf"])), "-o", str(tmp_path / "out")])
    assert "no mutations at all in 1 sample(s): S1" in capsys.readouterr().out


# ─────────────────────────────────────────────────────────────────
#  A broken VCF is an error, never "0 mutations"
# ─────────────────────────────────────────────────────────────────
ROW = ("chr1", 5, "C", "T", "PASS", "T|missense_variant|AAA|YES", "GT:AD", "0/0:9,0", "0/1:5,5")


@pytest.mark.parametrize("n_columns", [5, 8, 9, 10, 12])         # the header has 11
def test_a_row_that_doesnt_match_the_header_is_an_error(tmp_path, n_columns):
    vcf(tmp_path / "a.vcf", ["NORMAL", "TUMOR"], [ROW])
    *header, row = (tmp_path / "a.vcf").read_text().splitlines()
    cells = [*row.split("\t"), "extra"][:n_columns]
    (tmp_path / "a.vcf").write_text("\n".join([*header, "\t".join(cells)]) + "\n")
    with pytest.raises(ValueError, match=f"a.vcf: a row has {n_columns} columns, but the header has 11"):
        write_bundle(manifest(tmp_path, ["S1,vep,a.vcf"]), tmp_path / "out")


def test_no_mutations_anywhere_is_an_error_and_keeps_the_old_files(tmp_path):
    vcf(tmp_path / "a.vcf", ["NORMAL", "TUMOR"], [ROW])
    path, out = manifest(tmp_path, ["S1,vep,a.vcf"]), tmp_path / "out"
    write_bundle(path, out)
    vcf(tmp_path / "a.vcf", ["NORMAL", "TUMOR"], [])
    with pytest.raises(ValueError, match="no mutations in any VCF"):
        write_bundle(path, out)
    assert len(mutations_in(out)) == 1


# ─────────────────────────────────────────────────────────────────
#  A valid VCF with no sample columns, in the header or the rows
# ─────────────────────────────────────────────────────────────────
def cut_columns(path, n):
    """Keep the first n columns of the #CHROM line and of every row."""
    path.write_text("".join(
        line if line.startswith("##") else "\t".join(line.rstrip("\n").split("\t")[:n]) + "\n"
        for line in path.read_text().splitlines(keepends=True)))


@pytest.mark.parametrize("n_columns", [8, 9])                     # up to INFO, or up to FORMAT
def test_a_vcf_without_sample_columns(tmp_path, capsys, n_columns):
    two_alts = ("chr1", 9, "C", "T,A", "PASS", "T|intron_variant|AAA|YES,A|stop_gained|AAA|YES", "GT", "0/0", "0/1")
    vcf(tmp_path / "a.vcf", ["NORMAL", "TUMOR"], [ROW, two_alts])
    cut_columns(tmp_path / "a.vcf", n_columns)
    out = tmp_path / "out"
    main([str(manifest(tmp_path, ["S1,vep,a.vcf"])), "-o", str(out)])
    assert mutations_in(out) == [
        ("chr1", 4, "missense_variant", "S1"),
        ("chr1", 8, "stop_gained", "S1"),                         # both ALTs: no genotype to choose
        ("chr1", 8, "intron_variant", "S1"),
    ]
    first = gzip.open(out / "coding.tsv.gz", "rt").read().splitlines()[1]
    assert first == "chr1\t5\tC\tT\t0\t\tT|missense_variant|AAA|YES"     # no allele fraction
    assert "1 VCF(s) have no sample columns" in capsys.readouterr().out


def test_sharing_a_vcf_without_sample_columns_is_an_error(tmp_path):
    vcf(tmp_path / "a.vcf", ["S1", "S2"], [ROW])
    cut_columns(tmp_path / "a.vcf", 8)
    with pytest.raises(ValueError, match="2 samples share this VCF"):
        write_bundle(manifest(tmp_path, ["S1,vep,a.vcf", "S2,vep,a.vcf"]), tmp_path / "out")

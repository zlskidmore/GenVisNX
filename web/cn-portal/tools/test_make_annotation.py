"""
Tests for make_annotation.py · run from the repo root (plain python3):

    python3 web/cn-portal/tools/test_make_annotation.py

The two fixtures describe the SAME genes, once as GTF and once as GFF3,
so both readers must give identical output.

  G1 ALPHA  protein_coding  1-based 101–500, two transcripts; T1b is canonical
            and codes from 201 to the stop codon at 398–400
  G2 BETA   lncRNA          1-based 1001–1300, minus strand
  G3 GAMMA  pseudogene      left out by the default types
  G4 ALT    on an alt contig → left out (main chromosomes only)
"""

import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import make_annotation as ma                    # noqa: E402  (path set just above)

DATA = HERE.parents[2] / "data" / "test" / "annotation"


def run(gtf, extra=()):
    """Run the tool into a temporary folder; return (chr7 genes, cytobands or None)."""
    with tempfile.TemporaryDirectory() as tmp:
        ma.main(["--gtf", str(gtf), "--out", tmp, *extra])
        genes = json.loads((Path(tmp) / "genes" / "chr7.json").read_text())
        bands_path = Path(tmp) / "cytobands.json"
        bands = json.loads(bands_path.read_text()) if bands_path.exists() else None
        return genes, bands


class TestAnnotation(unittest.TestCase):

    def test_gtf_genes_and_coordinates(self):
        genes, _ = run(DATA / "mini.gtf")
        self.assertEqual(genes["name"], ["ALPHA", "BETA"])          # pseudogene + alt contig dropped
        # one-based closed 101–500 → zero-based half-open [100, 500)
        self.assertEqual(genes["start"], [100, 1000])
        self.assertEqual(genes["end"], [500, 1300])
        self.assertEqual(genes["strand"], ["+", "-"])

    def test_canonical_transcript_is_chosen(self):
        genes, _ = run(DATA / "mini.gtf")
        # T1b (canonical) exons 151–250, 301–450 → [150,250) [300,450), flattened
        self.assertEqual(genes["exons"][0], [150, 250, 300, 450])

    def test_cds_includes_the_stop_codon(self):
        genes, _ = run(DATA / "mini.gtf")
        # CDS 201–250 and 301–397, stop codon 398–400 → [200, 400)
        self.assertEqual(genes["cds"], [[200, 400], None])          # BETA is an lncRNA: no CDS
        self.assertEqual(genes["transcript"], ["T1b", "T2"])

    def test_gff3_gives_the_same_answer(self):
        self.assertEqual(ma.detect_format(DATA / "mini.gff3"), "gff3")
        self.assertEqual(ma.detect_format(DATA / "mini.gtf"), "gtf")
        self.assertEqual(run(DATA / "mini.gff3")[0], run(DATA / "mini.gtf")[0])

    def test_all_types(self):
        genes, _ = run(DATA / "mini.gtf", ["--types", "all"])
        self.assertEqual(genes["name"], ["ALPHA", "BETA", "GAMMA"])
        self.assertEqual(genes["exons"][2], [2000, 2100])            # no exons → one block

    def test_cytobands_stay_half_open(self):
        _, bands = run(DATA / "mini.gtf", ["--cytobands", str(DATA / "mini_cytoband.txt")])
        self.assertEqual(sorted(bands), ["chr1", "chr7"])            # unplaced contig dropped
        self.assertEqual(bands["chr7"]["start"], [0, 1000])         # unchanged: UCSC is 0-based
        self.assertEqual(bands["chr7"]["stain"], ["gneg", "gpos25"])
        self.assertNotIn("color", bands["chr7"])                     # UCSC's file has none

    def test_cytobands_csv_with_colours(self):
        # R's write.csv of UCSC's file plus a colour: columns V1–V6 in any
        # order, quoted empty names, rows out of order
        _, bands = run(DATA / "mini.gtf", ["--cytobands", str(DATA / "mini_cytoband_colours.csv")])
        self.assertEqual(sorted(bands), ["chr1", "chr7"])            # unplaced contig dropped
        self.assertEqual(bands["chr7"]["start"], [0, 1000])         # sorted, still 0-based
        self.assertEqual(bands["chr7"]["name"], ["p22.3", "p22.2"])
        self.assertEqual(bands["chr7"]["stain"], ["gneg", "gpos25"])
        self.assertEqual(bands["chr7"]["color"], ["#FFFFFF", "#C0C0C0"])
        self.assertEqual(bands["chr1"]["color"], ["#660033"])

    def test_attribute_parsers(self):
        gtf = ma.parse_gtf_attributes('gene_id "A"; tag "basic"; tag "Ensembl_canonical";')
        self.assertEqual(gtf["tag"], ["basic", "Ensembl_canonical"])
        gff = ma.parse_gff3_attributes("ID=A;Note=a%3Bb;tag=basic,Ensembl_canonical")
        self.assertEqual(gff["Note"], ["a;b"])                       # %3B unescaped
        self.assertEqual(gff["tag"], ["basic", "Ensembl_canonical"])


if __name__ == "__main__":
    unittest.main()

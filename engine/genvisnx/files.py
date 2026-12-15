"""
═══════════════════════════════════════════════════════════════════
 files.py · Opening and writing files, the same way in every tool
═══════════════════════════════════════════════════════════════════

 Small helpers the genvisnx-* tools used to write for themselves
 (docs/redundancy-report.md, E1 and E5).

 open_text    a .vcf or .vcf.gz, read as text either way
 write_json   compact JSON (no spaces), its folder made if needed

 R ANALOGY
   open_text   ≈ readLines(gzfile(path)): gzfile reads plain files too
   write_json  ≈ jsonlite::write_json(x, path, auto_unbox = TRUE)
═══════════════════════════════════════════════════════════════════
"""

import gzip
import json
from pathlib import Path


def open_text(path: Path):
    """Open .vcf or .vcf.gz (gzip or bgzip) as text.

    Use it like open():   with open_text(path) as lines: ...
    """
    return gzip.open(path, "rt") if path.suffix == ".gz" else open(path)


def write_json(path: Path, data, *, ensure_ascii: bool = True, end: str = "") -> None:
    """Write `data` as compact JSON, making the folder first.

    ensure_ascii   True writes "é" as "\\u00e9" (json's default); the
                   clonal files pass False and keep the letter itself
    end            text after the JSON: "" (CN, mutations, SVs) or
                   "\\n" (clonal), so each tool's files stay as they were
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=ensure_ascii)   # no spaces: smaller
    path.write_text(text + end)

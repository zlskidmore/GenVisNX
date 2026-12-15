"""
═══════════════════════════════════════════════════════════════════
 cn_dragen.py · Read DRAGEN's copy-number VCFs (one per sample)
═══════════════════════════════════════════════════════════════════

 THE FILE  (<prefix>.cnv.vcf.gz, written by `dragen --enable-cnv true`)

   ##source=DRAGEN_CNV
   ##EstimatedTumorPurity=0.250000           (tumour/normal runs only)
   #CHROM POS      ID                               ALT    … INFO           FORMAT  TUMOUR
   chr1   800001   DRAGEN:REF:chr1:800001-13000000  .      … END=13000000;… …       0/0:2:1:…
   chr1   1500000  DRAGEN:LOSS:chr1:1500001-1550000 <DEL>  … END=1550000;…  …       0/1:1:0:…
          ▲                           ▲       ▲                  ▲
          see below                   first   last base          last base
                                      base

   EVERY segment is a row, the normal ones too (ID "DRAGEN:REF:…",
   ALT "."), so a sample's whole genome is covered, like CNVkit's call.cns.

 WHAT WE USE
   POS, ALT, END    where. It depends on the kind of row, as the VCF rules
                    say:
                      ALT "."            (a normal segment)  POS is its FIRST base
                      ALT <DEL>, <DUP>…  (a symbolic allele) POS is the base
                                         BEFORE it, a "padding" base; the
                                         segment starts at POS + 1
                    END is the last base either way. So, in our zero-based,
                    half-open coordinates:
                        first = POS (or POS + 1 if ALT is <…>)
                        start = first - 1        end = END
                    The ID always holds the true first and last bases, and
                    we check every row agrees: if a DRAGEN version ever
                    writes POS another way, this fails loudly rather than
                    shifting segments by one base.
   FORMAT/CN        the integer copy number: gain or loss against the
                    normal copy number (2, or by sex on chrX/chrY). THE CALL.
                    On a tumour/normal run it's the TUMOUR's copy number,
                    corrected for purity.
   FORMAT/MCN       minor copy number (the allele-specific calls): MCN 0
                    with CN 2 is copy-neutral loss of heterozygosity.
                    Kept, but not drawn yet.
   FORMAT/SM        segment mean: read depth against the normal baseline
                    (1.0 = normal). Drawn as log2(SM) in the one-sample
                    panel. NOT corrected for purity, so a one-copy loss
                    in a 25%-pure tumour is only log2(0.875) ≈ -0.19.
                    NEVER used to decide gain or loss.
   FILTER           PASS, or why DRAGEN didn't trust it (cnvQual,
                    cnvLength, binCount, segmentMean). Filtered calls are
                    drawn outlined and NOT counted, as for any caller.
   ##EstimatedTumorPurity   shown beside the one-sample panel

 ONE SAMPLE PER FILE
   A tumour/normal VCF has one sample column: the tumour. A file with
   several columns is an error, not a guess at which is whose.

 WHICH FILE IS WHICH SAMPLE: the manifest, as for CNVkit

     sample_id,caller,file
     S001,dragen,run1/S001.cnv.vcf.gz

 R ANALOGY
   For each file: read.table(comment.char = "#"), split INFO and the
   FORMAT/sample pair into columns, then rbindlist(…, idcol = "sample_id").
═══════════════════════════════════════════════════════════════════
"""

import math
import re
import warnings
from pathlib import Path

import polars as pl

from genvisnx.cn_cnvkit import find_files, read_samples
from genvisnx.cn_records import direction_from_total_cn, normalize_chroms, validate_calls
from genvisnx.files import open_text
from genvisnx.progress import progress
from genvisnx.schema import CN_CALLS_SCHEMA

CALLER = "dragen"

# "DRAGEN:LOSS:chr7:140000001-141500000" → type, chrom, first base, last base
ID_PATTERN = re.compile(r"^DRAGEN:([A-Za-z]+):(.+):(\d+)-(\d+)$")


# ═════════════════════════════════════════════════════════════════
#  1. Small helpers
# ═════════════════════════════════════════════════════════════════
#  How a VCF can say "no value": "." is the standard; DRAGEN also
#  writes NA (e.g. a segment it couldn't estimate)
MISSING = {"", ".", "NA", "NaN", "nan"}


def number(text: str | None, kind=float, where: str = ""):
    """A VCF value as a number, or None if missing.

    where   "<file>, line 63, CN": said in the error if it isn't a number
    """
    if text is None or text in MISSING:
        return None
    try:
        return kind(float(text)) if kind is int else kind(text)
    except ValueError:
        raise ValueError(f"{where}: {text!r} isn't a number") from None


def info_fields(text: str) -> dict[str, str]:
    """"END=13000000;REFLEN=12200000;HET" → {"END": "13000000", …, "HET": ""}"""
    if text in ("", "."):
        return {}
    pairs = (part.split("=", 1) for part in text.split(";"))
    return {pair[0]: (pair[1] if len(pair) == 2 else "") for pair in pairs}


# ═════════════════════════════════════════════════════════════════
#  2. One VCF → its segments, and the tumour purity DRAGEN estimated
# ═════════════════════════════════════════════════════════════════
def read_dragen_vcf(path: Path, sample_id: str) -> tuple[pl.DataFrame, float | None]:
    """One sample's segments (normal ones included) and its purity, or None.

    Types converted, nothing judged yet: the direction comes later, from
    the copy number, the same way as every caller (cn_records.py).
    """
    rows: list[dict] = []
    purity = None
    is_dragen = False

    with open_text(path) as lines:
        for line_number, line in enumerate(lines, start=1):
            line = line.rstrip("\n")

            # ── a. The header: is it DRAGEN's CNV VCF? Its purity? ───
            if line.startswith("##"):
                if line.startswith("##source=DRAGEN_CNV"):
                    is_dragen = True
                elif line.startswith("##EstimatedTumorPurity="):
                    purity = number(line.split("=", 1)[1], float, f"{path}, line {line_number}, purity")
                continue
            if line.startswith("#CHROM"):
                if not is_dragen:
                    raise ValueError(f"{path}: not a DRAGEN copy-number VCF (no ##source=DRAGEN_CNV line). "
                                     "Use the <prefix>.cnv.vcf.gz file.")
                n_samples = len(line.split("\t")) - 9
                if n_samples != 1:
                    raise ValueError(f"{path}: {n_samples} sample columns; expected 1 (the tumour), "
                                     "so we can't tell whose calls are whose")
                continue
            if not line:
                continue

            # ── b. One segment ───────────────────────────────────────
            cols = line.split("\t")
            if len(cols) != 10:
                raise ValueError(f"{path}, line {line_number}: {len(cols)} columns; expected 10")
            chrom, pos, seg_id, _ref, alt, _qual, filt, info, keys, values = cols
            info = info_fields(info)
            fmt = dict(zip(keys.split(":"), values.split(":")))
            if "END" not in info:
                raise ValueError(f"{path}, line {line_number}: no END in INFO")
            #   a symbolic allele (<DEL>, <DUP>, <CNV>) has a padding base first
            padded = alt.startswith("<")
            first, last = int(pos) + (1 if padded else 0), int(info["END"])

            # ── c. Check POS means what we think: the ID repeats it ──
            match = ID_PATTERN.match(seg_id)
            event = None
            if match:
                event = match.group(1).lower()               # "ref", "gain", "loss", …
                if (int(match.group(3)), int(match.group(4))) != (first, last):
                    raise ValueError(
                        f"{path}, line {line_number}: the ID says {match.group(3)}-{match.group(4)} "
                        f"but POS {pos} (ALT {alt}"
                        f"{', so the segment starts at POS + 1' if padded else ', so it starts at POS'}) "
                        f"and END say {first}-{last}. This DRAGEN version writes positions differently "
                        "than we expect; please report it, with this line.")

            # ── d. The level: log2 of the segment mean ───────────────
            at = f"{path}, line {line_number}, "                 # for error messages
            sm = number(fmt.get("SM"), float, at + "SM")
            rows.append({
                "chrom": chrom,
                "start": first - 1,                           # first base, counting from 0
                "end": last,                                  # last base, counting from 1 = end, half-open
                "event_class": event,
                "total_cn": number(fmt.get("CN"), int, at + "CN"),
                "minor_cn": number(fmt.get("MCN"), int, at + "MCN"),
                "log2": math.log2(sm) if sm and sm > 0 else None,
                "filter": None if filt in ("", ".") else filt,
            })

    if not is_dragen:
        raise ValueError(f"{path}: no #CHROM line; is it a VCF?")

    # ── e. Our columns, in our order ─────────────────────────────────
    calls = pl.DataFrame(rows, schema={
        "chrom": pl.String, "start": pl.Int64, "end": pl.Int64, "event_class": pl.String,
        "total_cn": pl.Int64, "minor_cn": pl.Int64, "log2": pl.Float64, "filter": pl.String,
    }).with_row_index("call_id").with_columns(
        pl.lit(CALLER).alias("caller"),
        pl.lit(sample_id).alias("sample_id"),
        pl.col("call_id").cast(pl.Int64),
        pl.lit(path.name).alias("source"),
    )
    return calls, purity


# ═════════════════════════════════════════════════════════════════
#  3. The whole cohort → CN_CALLS_SCHEMA, and each sample's purity
# ═════════════════════════════════════════════════════════════════
def read_dragen_calls(
    sheet_path: str | Path, manifest_path: str | Path, genome: str = "GRCh38"
) -> tuple[pl.DataFrame, dict[str, float | None]]:
    """Every profiled sample's segments, with a direction; and {sample: purity}."""
    samples = read_samples(sheet_path, manifest_path, CALLER)
    files = find_files(manifest_path, CALLER, "cnv.vcf.gz")

    # ── a. Read and stack (rbindlist in R) ───────────────────────
    parts, purity = [], {}
    for sample, path in progress(files.items(), "Reading DRAGEN CNV VCFs"):
        calls, purity[sample] = read_dragen_vcf(path, sample)
        parts.append(calls)
    calls = pl.concat(parts)

    # ── Say how many values were missing (".", NA), rather than hide it ─
    #   A segment with no CN can't be a gain or a loss: it isn't counted.
    no_cn = calls["total_cn"].null_count()
    if no_cn:
        warnings.warn(f"DRAGEN: {no_cn:,} of {calls.height:,} segments have no copy number (CN is NA or .), "
                      "so they aren't counted as gains or losses")
    no_level = calls["log2"].null_count()
    if no_level:
        warnings.warn(f"DRAGEN: {no_level:,} of {calls.height:,} segments have no segment mean (SM), "
                      "so the one-sample panel has no level for them")

    # ── b. The same cleaning every caller gets (cn_records.py) ───
    calls = normalize_chroms(calls, "DRAGEN")          # drops chrM, alt contigs (with a warning)
    calls = direction_from_total_cn(calls, samples)    # CN vs normal → gain / loss / neutral
    validate_calls(calls, samples, genome)             # wrong genome build? fails here

    return calls.select(list(CN_CALLS_SCHEMA)), purity

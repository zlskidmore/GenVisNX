"""
═══════════════════════════════════════════════════════════════════
 cn_cnvkit.py · Read CNVkit's call.cns files (one per sample)
═══════════════════════════════════════════════════════════════════

 THE FILE (made by `cnvkit.py call`; tab-separated)

   chromosome  start   end     gene  log2      …  cn  depth    …  probes
   chr1        10000   350000  -     -0.0100   …  2   100.000  …  200
   chr1        350000  450000  -     -0.3500   …  1   60.0000  …  90
                                                  ▲
                                   CNVkit's integer copy number: THE CALL

 WHAT WE USE
   chromosome, start, end   where (already zero-based, half-open: note
                            that one row ends where the next one starts)
   cn                       gain or loss, against the normal copy number
   log2                     the level drawn in the one-sample panel.
                            NEVER used to decide gain or loss.
   cn2                      minor copy number, only there if CNVkit was
                            given a VCF of SNPs

   A plain .cns file (from `cnvkit.py segment`) has no cn column. That's
   signal without calls, so it's an error, not a guess.

 chrX AND chrY
   "Normal" depends on sex: one X is normal in an XY sample but a loss in
   an XX one. Sex comes from the sample sheet (cohort.csv), if it has a
   `sex` column. Without it, chrX/chrY calls aren't counted; chr1-22 are
   the same either way.

 WHICH FILE IS WHICH SAMPLE
   The manifest says (cn_manifest.py). Paths are relative to its folder:

     sample_id,caller,file
     S001,cnvkit,run7/tumor1.call.cns
     S002,cnvkit,run7/tumor2.call.cns

   A sample in cohort.csv with no path here has no copy-number data, so
   it's left out of N. A path to a file that ISN'T THERE is an error:
   more likely a typo than a missing sample.

 R ANALOGY
   rbindlist(lapply(files, fread), idcol = "sample_id"), then := steps.
═══════════════════════════════════════════════════════════════════
"""

from pathlib import Path

import polars as pl

from genvisnx.cn_manifest import read_manifest
from genvisnx.cn_records import (
    accept_short_id_names,
    direction_from_total_cn,
    normalize_chroms,
    read_table_as_text,
    read_tsv_as_text,
    validate_calls,
)
from genvisnx.cohort import join_cn_module, read_sample_sheet
from genvisnx.progress import progress
from genvisnx.schema import CN_CALLS_SCHEMA, CN_SAMPLES_SCHEMA

CALLER = "cnvkit"

# The columns a call.cns file must have for us to use it
REQUIRED_COLUMNS = ["chromosome", "start", "end", "log2", "cn"]


# ═════════════════════════════════════════════════════════════════
#  0. Who was profiled (the manifest), and their sex (the sample sheet)
# ═════════════════════════════════════════════════════════════════
#
#  Every caller's reader uses these two (cn_dragen.py too): pass its name.
def read_samples(sheet_path: str | Path, manifest_path: str | Path, caller: str = CALLER) -> pl.DataFrame:
    """The manifest's samples for one caller (CN_SAMPLES_SCHEMA), with sex from the sheet."""
    sheet = read_sample_sheet(sheet_path)
    manifest = read_manifest(manifest_path).filter(pl.col("caller") == caller)

    # ── a. The same checks genvisnx-cohort makes ─────────────────
    #   Every sample is in the sheet, and a sex in both files agrees.
    #   We only want the errors, so the joined table isn't kept.
    join_cn_module(sheet, manifest, Path(manifest_path).name)

    # ── b. Sex: the sheet's, or unknown if it has no such column ─
    if "sex" not in sheet.columns:
        sheet = sheet.with_columns(pl.lit(None, dtype=pl.String).alias("sex"))
    return (
        manifest.drop("sex")
        .join(sheet.select("sample_id", "sex"), on="sample_id", how="left")
        .select(list(CN_SAMPLES_SCHEMA))
    )


# ═════════════════════════════════════════════════════════════════
#  1. The manifest → which file belongs to which sample
# ═════════════════════════════════════════════════════════════════
def find_files(manifest_path: str | Path, caller: str = CALLER, what: str = "call.cns") -> dict[str, Path]:
    """{"S001": Path(".../tumor1.call.cns"), ...} for every PROFILED sample of one caller.

    what   the kind of file, for messages ("call.cns", "cnv.vcf.gz")

    Raises one error naming every missing file, so you fix them in one go.
    """
    manifest_path = Path(manifest_path)
    folder = manifest_path.parent

    # ── a. The `file` column ─────────────────────────────────────
    #   read_manifest() keeps only the columns every module shares, so
    #   read the raw table too. Trimmed the same way, so the IDs match.
    raw = accept_short_id_names(read_table_as_text(manifest_path))
    if "file" not in raw.columns:
        raise ValueError(f"{manifest_path.name}: missing column 'file' (each sample's {what})")
    named: dict[str, str] = {}
    for row in raw.iter_rows(named=True):
        is_ours = (row["caller"] or "").strip().lower() == caller
        if is_ours and row["file"]:
            named[row["sample_id"].strip()] = row["file"].strip()

    # ── b. One path per profiled sample ──────────────────────────
    #   read_manifest() has already dropped the rows with no file.
    profiled = read_manifest(manifest_path).filter(pl.col("caller") == caller)["sample_id"].to_list()
    files = {sample: folder / named[sample] for sample in profiled}
    if not files:
        raise ValueError(f"{manifest_path.name}: no profiled samples with caller '{caller}'")

    # ── c. All there? And is each one used only once? ────────────
    missing = [f"{sample}: {path}" for sample, path in files.items() if not path.is_file()]
    if missing:
        raise ValueError(f"{len(missing)} {what} file(s) not found:\n  " + "\n  ".join(missing))
    if len({path.resolve() for path in files.values()}) < len(files):
        raise ValueError(f"{manifest_path.name}: two samples point at the same file")
    return files


# ═════════════════════════════════════════════════════════════════
#  2. One call.cns file → a few tidy columns
# ═════════════════════════════════════════════════════════════════
def read_call_cns(path: Path, sample_id: str) -> pl.DataFrame:
    """One sample's segments, neutral ones included. Types converted, nothing judged yet."""
    df = read_tsv_as_text(path)

    # ── a. Is it really a call.cns? ──────────────────────────────
    missing = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if "cn" in missing:
        raise ValueError(
            f"{path.name}: no `cn` column, so it has no calls. "
            "Run `cnvkit.py call` and use the call.cns file it writes."
        )
    if missing:
        raise ValueError(f"{path.name}: missing column(s) {missing}")

    # ── b. cn2 is only there when CNVkit had SNPs to work with ───
    if "cn2" not in df.columns:
        df = df.with_columns(pl.lit(None, dtype=pl.String).alias("cn2"))

    # ── c. Our names and types ───────────────────────────────────
    #   Copy numbers go text → decimal → whole, so "2" and "2.0" both work.
    return df.with_row_index("call_id").select(
        pl.lit(CALLER).alias("caller"),
        pl.lit(sample_id).alias("sample_id"),
        pl.col("call_id").cast(pl.Int64),
        pl.col("chromosome").alias("chrom"),
        pl.col("start").cast(pl.Int64),
        pl.col("end").cast(pl.Int64),
        pl.lit(None, dtype=pl.String).alias("event_class"),   # CNVkit has no text label
        pl.col("cn").cast(pl.Float64).round(0).cast(pl.Int64).alias("total_cn"),
        pl.col("cn2").cast(pl.Float64).round(0).cast(pl.Int64).alias("minor_cn"),
        pl.col("log2").cast(pl.Float64),
        pl.lit(None, dtype=pl.String).alias("filter"),        # call.cns has no filter
        pl.lit(path.name).alias("source"),
    )


# ═════════════════════════════════════════════════════════════════
#  3. The whole cohort → CN_CALLS_SCHEMA
# ═════════════════════════════════════════════════════════════════
def read_cnvkit_calls(
    sheet_path: str | Path, manifest_path: str | Path, genome: str = "GRCh38"
) -> pl.DataFrame:
    """Every profiled sample's segments, with a direction. Raises on mistakes."""
    samples = read_samples(sheet_path, manifest_path)
    files = find_files(manifest_path)

    # ── a. Read and stack (rbindlist in R) ───────────────────────
    calls = pl.concat([
        read_call_cns(path, sample)
        for sample, path in progress(files.items(), "Reading call.cns files")
    ])

    # ── b. The same cleaning every caller gets (cn_records.py) ───
    calls = normalize_chroms(calls, "CNVkit")          # drops chrM, alt contigs (with a warning)
    calls = direction_from_total_cn(calls, samples)    # cn vs normal → gain / loss / neutral
    validate_calls(calls, samples, genome)             # wrong genome build? fails here

    return calls.select(list(CN_CALLS_SCHEMA))

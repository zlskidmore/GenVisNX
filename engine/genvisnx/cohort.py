"""
═══════════════════════════════════════════════════════════════════
 cohort.py · Who is in the study, and which modules have their data
═══════════════════════════════════════════════════════════════════

 WHY THIS EXISTS
   Every module (copy number now, others later) knows which samples IT
   processed. None of them knows who the samples ARE: which subject
   they came from, how they're classified, what tissue they are.

   The SAMPLE SHEET is the one place that says who is in the study.
   This file reads it, attaches each module's status to every sample,
   and writes ONE table the home page (and every module) filters on.

       cohort.tsv ─────────────┐
       (who the samples are)   │
                               ├──► join ──► cohort.json
       cn manifest.tsv ────────┘             one row per sample:
       (what CN did per sample)              identity + attributes
                                             + "cn:cnvkit" status …

 THE SAMPLE SHEET (tab-separated, one row per sample)

     subject_id  sample_id  classification  tissue   timepoint  sex
     P001        S001       Subtype A       primary  diagnosis  XX
     P001        S002       Subtype A       primary  relapse    XX
     P002        S003       Subtype B       primary  diagnosis  XY

   • subject_id and sample_id are REQUIRED. sample_id must be unique.
   • EVERY other column is an "attribute": the home page offers a filter
     for it automatically. Add a column, get a filter. No code changes.
   • sex, if present, is tidied the same way as in the CN manifest
     (female/F/XX → XX, male/M/XY → XY, anything else → unknown).

 THE OUTPUT: cohort.json (columnar, like the other bundles)

     {
       "cohort": "…", "synthetic": true,
       "attributes": ["classification", "tissue", "timepoint", "sex"],
       "modules": [ { "id": "cn", "label": "Copy number", "href": "cn-portal/",
                      "callers": [ {"id": "cnvkit", "label": "CNVkit"}, … ] } ],
       "samples": {
         "subject_id": [...], "sample_id": [...], "classification": [...], …,
         "cn:cnvkit": ["profiled", "failed", null, …]     ← null = not run
       }
     }

 THE CHECKS (fail loudly, before anything is drawn)
   1. A module lists a sample that is NOT in the sheet → error.
      That sample would have data but no identity, so no filter could
      ever select it, and it would silently vanish from every view.
   2. The sheet and the CN manifest disagree on a sample's sex → error.
      (Sex sets the chrX/chrY baseline, so a mix-up changes the counts.)

 R ANALOGY
   sheet  <- fread("cohort.tsv")
   status <- dcast(fread("manifest.tsv"), sample_id ~ caller, value.var = "status")
   stopifnot(all(status$sample_id %in% sheet$sample_id))
   cohort <- merge(sheet, status, by = "sample_id", all.x = TRUE)

 COMMAND LINE
   uv run genvisnx-cohort cohort.tsv --module cn=manifest.tsv \\
       --name "My cohort" -o out/cohort.json
═══════════════════════════════════════════════════════════════════
"""

import argparse
import json
from pathlib import Path

import polars as pl

from genvisnx.cn_manifest import SEX_SPELLINGS, read_manifest
from genvisnx.cn_records import read_tsv_as_text


# ─────────────────────────────────────────────────────────────────
#  Settings: what the app knows about each module
# ─────────────────────────────────────────────────────────────────
#
#   A module is one page of the app. `href` is where it lives, relative
#   to the home page (web/index.html). Only "cn" exists for now; a new
#   module adds one entry here and one reader for its manifest.
MODULES = {
    "cn": {"label": "Copy number", "href": "cn-portal/"},
}

# Nicer display names for callers we know. Unknown ones show their id.
CALLER_LABELS = {
    "cnvkit": "CNVkit",
    "dragen": "DRAGEN",
    "generic": "Generic table",
}

# The two columns every sample sheet must have
ID_COLUMNS = ["subject_id", "sample_id"]


# ═════════════════════════════════════════════════════════════════
#  1. Read the sample sheet
# ═════════════════════════════════════════════════════════════════
def read_sample_sheet(path: str | Path) -> pl.DataFrame:
    """Read a sample sheet: subject_id, sample_id, then any attributes.

    Every column stays TEXT. An attribute like "stage" with values 1–4
    is still a category to filter on, not a number to add up.
    """
    path = Path(path)
    raw = read_tsv_as_text(path)          # every column text, headers lower-cased

    # ── 1. The two ID columns are present ────────────────────────
    missing = [col for col in ID_COLUMNS if col not in raw.columns]
    if missing:
        raise ValueError(f"{path.name}: sample sheet is missing column(s) {missing}")

    # ── 2. Trim spaces from every value ──────────────────────────
    #   "Subtype A " and "Subtype A" must be the same filter value.
    #   An empty string after trimming means "no value" (null).
    sheet = raw.with_columns(
        pl.col(col).str.strip_chars().replace("", None) for col in raw.columns
    )

    # ── 3. Tidy sex, if the sheet has it ─────────────────────────
    if "sex" in sheet.columns:
        sheet = sheet.with_columns(
            pl.col("sex")
            .str.to_lowercase()
            .replace_strict(SEX_SPELLINGS, default=None, return_dtype=pl.String)
        )

    # ── 4. Checks ────────────────────────────────────────────────
    #   a. no blank IDs
    for col in ID_COLUMNS:
        n_blank = sheet[col].null_count()
        if n_blank:
            raise ValueError(f"{path.name}: {n_blank} row(s) have no {col}")

    #   b. no ":" in column names; it's reserved for module columns
    #      like "cn:cnvkit", so an attribute can never be mistaken for one
    bad_names = [col for col in sheet.columns if ":" in col]
    if bad_names:
        raise ValueError(f"{path.name}: column names can't contain ':' (reserved for modules): {bad_names}")

    #   c. each sample listed once
    #      (this also means a sample can't belong to two subjects)
    dupes = sheet.filter(pl.col("sample_id").is_duplicated())
    if dupes.height:
        ids = sorted(dupes["sample_id"].unique().to_list())
        raise ValueError(f"{path.name}: sample(s) listed more than once: {ids[:10]}")

    # ── 5. ID columns first, attributes after, in the file's order ─
    attributes = [col for col in sheet.columns if col not in ID_COLUMNS]
    return sheet.select(ID_COLUMNS + attributes)


def attribute_columns(table: pl.DataFrame) -> list[str]:
    """The filterable columns: everything except the IDs and module columns.

    Works on the sheet or on the joined cohort: module columns are the
    ones with a ":" ("cn:cnvkit"), which the sheet is not allowed to have.
    """
    return [col for col in table.columns if col not in ID_COLUMNS and ":" not in col]


# ═════════════════════════════════════════════════════════════════
#  2. Attach one module's status to every sample
# ═════════════════════════════════════════════════════════════════
#
#   The CN manifest has one row per (caller, sample):
#
#       caller  sample_id  status
#       cnvkit  S001       profiled
#       cnvkit  S002       failed
#       dragen  S001       profiled
#
#   We turn it WIDE, one column per caller, and join it on:
#
#       sample_id  cn:cnvkit  cn:dragen
#       S001       profiled   profiled
#       S002       failed     null        ← DRAGEN never ran on S002
#
#   Like dcast(manifest, sample_id ~ caller, value.var = "status").
# ─────────────────────────────────────────────────────────────────
def coverage_column(module_id: str, caller: str) -> str:
    """The column name for one module × caller, e.g. "cn:cnvkit"."""
    return f"{module_id}:{caller}"


def join_cn_module(sheet: pl.DataFrame, manifest: pl.DataFrame, source: str = "CN manifest") -> pl.DataFrame:
    """Add one "cn:<caller>" status column per caller to the sample sheet.

    `manifest` is the output of read_manifest() (CN_SAMPLES_SCHEMA).
    Raises if the manifest has samples the sheet doesn't, or if the
    two files disagree about a sample's sex.
    """
    # ── 1. Every manifest sample must be in the sheet ────────────
    orphans = manifest.join(sheet, on="sample_id", how="anti")   # rows with no match
    if orphans.height:
        ids = sorted(orphans["sample_id"].unique().to_list())
        raise ValueError(
            f"{source}: {len(ids)} sample(s) are not in the sample sheet: {ids[:10]}. "
            "Add them to the sheet, or remove them from the manifest."
        )

    # ── 2. Sex must agree where BOTH files know it ───────────────
    if "sex" in sheet.columns:
        both = manifest.join(sheet.select("sample_id", pl.col("sex").alias("sheet_sex")), on="sample_id")
        clash = both.filter(
            pl.col("sex").is_not_null()
            & pl.col("sheet_sex").is_not_null()
            & (pl.col("sex") != pl.col("sheet_sex"))
        )
        if clash.height:
            ids = sorted(clash["sample_id"].unique().to_list())
            raise ValueError(f"{source}: sex differs from the sample sheet for {ids[:10]}")

    # ── 3. Long → wide, one column per caller ────────────────────
    #   Callers in alphabetical order, so the output is the same every run.
    wide = sheet.select("sample_id")
    for caller in sorted(manifest["caller"].unique().to_list()):
        status = manifest.filter(pl.col("caller") == caller).select(
            "sample_id",
            pl.col("status").alias(coverage_column("cn", caller)),
        )
        wide = wide.join(status, on="sample_id", how="left")

    # ── 4. Join onto the sheet; samples a caller never saw get null ─
    #   maintain_order keeps the sheet's row order (like merge(sort = FALSE)).
    return sheet.join(wide, on="sample_id", how="left", maintain_order="left")


def module_callers(cohort: pl.DataFrame, module_id: str) -> list[str]:
    """The callers that have a status column for this module."""
    prefix = f"{module_id}:"
    return [col.removeprefix(prefix) for col in cohort.columns if col.startswith(prefix)]


# ═════════════════════════════════════════════════════════════════
#  3. Build the cohort and write cohort.json
# ═════════════════════════════════════════════════════════════════
def build_cohort(sheet_path: str | Path, modules: dict[str, str | Path]) -> pl.DataFrame:
    """Read the sheet and join every module's manifest onto it.

    modules = {"cn": "path/to/manifest.tsv"}
    """
    sheet = read_sample_sheet(sheet_path)
    cohort = sheet

    for module_id, manifest_path in modules.items():
        # ── one reader per module type; only CN for now ──────────
        if module_id == "cn":
            manifest = read_manifest(manifest_path)
            cohort = join_cn_module(cohort, manifest, source=Path(manifest_path).name)
        else:
            raise ValueError(f"unknown module {module_id!r}; known modules: {sorted(MODULES)}")

    return cohort


def cohort_to_json(cohort: pl.DataFrame, attributes: list[str], name: str, synthetic: bool = False) -> dict:
    """Turn the cohort table into the dict written as cohort.json."""

    # ── 1. Which modules (and callers) have data here ────────────
    modules = []
    for module_id, info in MODULES.items():
        callers = module_callers(cohort, module_id)
        if not callers:
            continue                       # module not loaded for this cohort
        modules.append({
            "id": module_id,
            "label": info["label"],
            "href": info["href"],
            "callers": [{"id": c, "label": CALLER_LABELS.get(c, c)} for c in callers],
        })

    # ── 2. Columnar samples: {column: [values…]} ─────────────────
    #   to_dict(as_series=False) gives plain Python lists, and Polars'
    #   nulls become None, which json writes as null.
    return {
        "cohort": name,
        "synthetic": synthetic,
        "attributes": attributes,
        "modules": modules,
        "samples": cohort.to_dict(as_series=False),
    }


def write_cohort_json(data: dict, out_path: str | Path) -> Path:
    """Write cohort.json. Compact, but one column per line so diffs stay readable."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    # ── header keys, then each sample column on its own line ─────
    #   A fully indented file would put every value on its own line
    #   (thousands of lines); fully compact is one huge line. This is
    #   the middle: easy to read in git diffs, still small.
    header = {key: value for key, value in data.items() if key != "samples"}
    lines = ["{"]
    for key, value in header.items():
        lines.append(f" {json.dumps(key)}: {json.dumps(value, ensure_ascii=False)},")
    lines.append(' "samples": {')
    columns = list(data["samples"].items())
    for i, (col, values) in enumerate(columns):
        comma = "," if i < len(columns) - 1 else ""
        lines.append(f"  {json.dumps(col)}: {json.dumps(values, ensure_ascii=False)}{comma}")
    lines.append(" }")
    lines.append("}")

    out_path.write_text("\n".join(lines) + "\n")
    return out_path


# ═════════════════════════════════════════════════════════════════
#  4. Command line
# ═════════════════════════════════════════════════════════════════
def parse_module_arg(text: str) -> tuple[str, str]:
    """ "cn=path/manifest.tsv" → ("cn", "path/manifest.tsv") """
    module_id, sep, path = text.partition("=")
    if not sep or not module_id or not path:
        raise argparse.ArgumentTypeError(f"expected MODULE=PATH, e.g. cn=manifest.tsv, got {text!r}")
    return module_id.strip(), path.strip()


def main(argv: list[str] | None = None) -> None:
    """Entry point for `genvisnx-cohort` (wired up in pyproject.toml)."""

    # ── 1. Describe the arguments ────────────────────────────────
    parser = argparse.ArgumentParser(
        description="Join a sample sheet with module manifests into cohort.json."
    )
    parser.add_argument("sheet", help="sample sheet (TSV): subject_id, sample_id, attributes…")
    parser.add_argument("--module", action="append", default=[], type=parse_module_arg,
                        metavar="MODULE=PATH",
                        help="a module's manifest, e.g. cn=manifest.tsv (repeatable)")
    parser.add_argument("--name", default="Cohort", help="cohort name shown on the home page")
    parser.add_argument("--synthetic", action="store_true", help="mark the cohort as synthetic (demo) data")
    parser.add_argument("-o", "--out", required=True, help="where to write cohort.json")
    args = parser.parse_args(argv)

    # ── 2. Build, convert, write ─────────────────────────────────
    cohort = build_cohort(args.sheet, dict(args.module))
    attributes = attribute_columns(cohort)
    data = cohort_to_json(cohort, attributes, args.name, args.synthetic)
    path = write_cohort_json(data, args.out)

    # ── 3. Say what happened ─────────────────────────────────────
    n_subjects = cohort["subject_id"].n_unique()
    print(f"{cohort.height} samples from {n_subjects} subjects, "
          f"{len(attributes)} attributes → {path}")


if __name__ == "__main__":
    main()

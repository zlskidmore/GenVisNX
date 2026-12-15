"""
═══════════════════════════════════════════════════════════════════
 genome.py · Chromosome names, order and lengths
═══════════════════════════════════════════════════════════════════

 WHY THIS EXISTS
   A genome-wide plot lays all chromosomes end to end on one x-axis.
   To do that we need to know:
     • the ORDER of chromosomes   (chr1, chr2 … chr22, chrX, chrY)
     • each chromosome's LENGTH   (so we know where the next one starts)
   Lengths differ between genome builds, so we keep one table per build.

 ALSO
   Files spell chromosomes differently: "1", "chr1", "23" (for X)…
   normalize_chrom() turns them all into one spelling: "chr1", "chrX".

 R ANALOGY
   Like keeping a small data.table of chromosome sizes next to your
   analysis and merging it in when you plot.
═══════════════════════════════════════════════════════════════════
"""

import polars as pl

# ─────────────────────────────────────────────────────────────────
#  Chromosome lengths (primary assembly, bp)
#  Source: UCSC hg38 / hg19 chrom.sizes
# ─────────────────────────────────────────────────────────────────
CHROM_LENGTHS = {
    "GRCh38": {
        "chr1": 248956422, "chr2": 242193529, "chr3": 198295559,
        "chr4": 190214555, "chr5": 181538259, "chr6": 170805979,
        "chr7": 159345973, "chr8": 145138636, "chr9": 138394717,
        "chr10": 133797422, "chr11": 135086622, "chr12": 133275309,
        "chr13": 114364328, "chr14": 107043718, "chr15": 101991189,
        "chr16": 90338345, "chr17": 83257441, "chr18": 80373285,
        "chr19": 58617616, "chr20": 64444167, "chr21": 46709983,
        "chr22": 50818468, "chrX": 156040895, "chrY": 57227415,
    },
    "GRCh37": {
        "chr1": 249250621, "chr2": 243199373, "chr3": 198022430,
        "chr4": 191154276, "chr5": 180915260, "chr6": 171115067,
        "chr7": 159138663, "chr8": 146364022, "chr9": 141213431,
        "chr10": 135534747, "chr11": 135006516, "chr12": 133851895,
        "chr13": 115169878, "chr14": 107349540, "chr15": 102531392,
        "chr16": 90354753, "chr17": 81195210, "chr18": 78077248,
        "chr19": 59128983, "chr20": 63025520, "chr21": 48129895,
        "chr22": 51304566, "chrX": 155270560, "chrY": 59373566,
    },
}

# The order we always plot in (dicts keep insertion order in Python)
CHROM_ORDER = list(CHROM_LENGTHS["GRCh38"])


# ─────────────────────────────────────────────────────────────────
#  normalize_chrom: "1" / "chr1" / "CHR1" → "chr1"
# ─────────────────────────────────────────────────────────────────
def normalize_chrom(name: str) -> str:
    """Return the "chrN" spelling of a chromosome name.

    Examples:  "1" → "chr1"   "chr1" → "chr1"   "x" → "chrX"   "23" → "chrX"
    Names we don't recognise (e.g. "chrUn_gl000220") come back unchanged,
    and are dropped later because they aren't in CHROM_ORDER.
    """
    # ── 1. Strip any existing "chr" prefix, ignoring case ────────
    bare = name.strip()
    if bare.lower().startswith("chr"):
        bare = bare[3:]

    # ── 2. Some tools number the sex chromosomes ─────────────────
    numeric_sex = {"23": "X", "24": "Y"}
    bare = numeric_sex.get(bare, bare)

    # ── 3. Upper-case x/y, then add the prefix back ──────────────
    if bare.upper() in ("X", "Y"):
        bare = bare.upper()
    return f"chr{bare}"


# ─────────────────────────────────────────────────────────────────
#  genome_layout: where each chromosome sits on a genome-wide axis
# ─────────────────────────────────────────────────────────────────
def genome_layout(genome: str = "GRCh38", chroms: list[str] | None = None) -> pl.DataFrame:
    """One row per chromosome: chrom, chrom_index, length, offset.

    offset = total length of all chromosomes BEFORE this one, so a
    position on chr2 is drawn at  offset(chr2) + pos  on the genome axis.

        chr1          chr2              chr3 …
        |─────────────|─────────────────|──────
        0             248956422         491149951   ← offsets

    chroms   only these chromosomes (default: all 24), laid end to end
             the same way, so the axis has no gaps. See chroms_from_text.
    """
    if genome not in CHROM_LENGTHS:
        raise ValueError(f"Unknown genome '{genome}'. Choose one of {list(CHROM_LENGTHS)}")

    lengths = CHROM_LENGTHS[genome]
    shown = chroms or CHROM_ORDER

    return (
        pl.DataFrame({
            "chrom": shown,
            "chrom_index": list(range(len(shown))),
            "length": [lengths[c] for c in shown],
        })
        # running total of the lengths BEFORE each row
        # (cum_sum includes the current row, so subtract it back off)
        .with_columns((pl.col("length").cum_sum() - pl.col("length")).alias("offset"))
    )


# ─────────────────────────────────────────────────────────────────
#  chroms_from_text: the --chroms option of the genvisnx-* tools
# ─────────────────────────────────────────────────────────────────
#
#  For data that only covers part of the genome (a gene panel, or the
#  demo): the pages then draw those chromosomes, instead of 24 with most
#  of them empty, which would look like "nothing found there".
# ─────────────────────────────────────────────────────────────────
def chroms_from_text(text: str | None) -> list[str]:
    """ "chr12,7" → ["chr7", "chr12"] (genome order).   None → all 24."""
    if text is None:
        return list(CHROM_ORDER)
    wanted = {normalize_chrom(name) for name in text.split(",") if name.strip()}
    unknown = sorted(wanted - set(CHROM_ORDER))
    if unknown or not wanted:
        raise ValueError(f"--chroms: unknown chromosome(s) {unknown}. Use names like chr7,chr12,chrX")
    return [chrom for chrom in CHROM_ORDER if chrom in wanted]


# ─────────────────────────────────────────────────────────────────
#  chrom_length: how long one chromosome is in one build
# ─────────────────────────────────────────────────────────────────
def chrom_length(chrom: str, genome: str = "GRCh38") -> int:
    """Length in bp of one chromosome, e.g. chrom_length("chr7") → 159345973."""
    if genome not in CHROM_LENGTHS:
        raise ValueError(f"Unknown genome '{genome}'. Choose one of {list(CHROM_LENGTHS)}")
    return CHROM_LENGTHS[genome][chrom]


# ─────────────────────────────────────────────────────────────────
#  expected_copies_expr: the "normal" copy number at a chromosome
# ─────────────────────────────────────────────────────────────────
#
#  A total copy number of 2 is normal on chr7, but on chrX it depends
#  on the sample's sex. This is the baseline a call is compared to:
#
#      chromosome   sex XX   sex XY   sex unknown
#      ──────────   ──────   ──────   ───────────
#      chr1–chr22     2        2          2
#      chrX           2        1        null
#      chrY         null       1        null
#
#  null means "we can't say what normal is", so no gain or loss is
#  derived there. (chrY in an XX sample shouldn't have calls at all.)
#
#  It's written as a Polars EXPRESSION, not a Python function, so it
#  runs on a whole column at once, like a vectorised fifelse() in R.
#  It expects two columns to exist: "chrom" and "sex".
# ─────────────────────────────────────────────────────────────────
def expected_copies_expr() -> pl.Expr:
    chrom = pl.col("chrom")
    sex = pl.col("sex")

    return (
        pl.when(~chrom.is_in(["chrX", "chrY"])).then(pl.lit(2))   # autosomes
        .when((chrom == "chrX") & (sex == "XX")).then(pl.lit(2))
        .when((chrom == "chrX") & (sex == "XY")).then(pl.lit(1))
        .when((chrom == "chrY") & (sex == "XY")).then(pl.lit(1))
        .otherwise(pl.lit(None))                                  # unknown
        .cast(pl.Int64)
        .alias("expected_cn")
    )

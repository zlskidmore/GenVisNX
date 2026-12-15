"""
═══════════════════════════════════════════════════════════════════
 clonal_records.py · One subject's PyClone-VI + PhyClone output → records
═══════════════════════════════════════════════════════════════════

 WHAT IT READS  (one folder per subject, as your pipeline writes it)

     SUBJ-0001/
     ├── pyclone.clusters.tsv   pyclone-vi write-results-file   mutation × sample
     ├── mutations.tsv          phyclone map -o                 mutation × sample
     ├── prevalence.tsv         phyclone map -s                 clone × sample
     ├── tree.nwk               phyclone map -t                 the tree
     └── .complete              the pipeline finished

   The .h5 files are the raw fits. `write-results-file` and `map`
   already chose the answer from them, so we never open them.

 THE TREE FILE (Newick: a tree written as nested brackets)

     (((2)1)0)root;

   Read it from the INSIDE out: a node's children are the brackets
   just before its name. So 2's parent is 1, 1's parent is 0, and
   0's parent is root:

     root                ← PhyClone's empty starting node, NOT a clone
      └─ 0               ← the FOUNDING clone: in ~every cancer cell
          └─ 1
              └─ 2

 THE ONE RULE  (clonal_status, §3)

   We use PhyClone's tree, never a CCF cut-off of our own.

     clonal       the clone is root's ONLY child
     co-founder   root has SEVERAL children, and the clone is one of
                  them ("one of several founders")
     subclonal    any clone further down
     outlier      PhyClone's clone -1 (outliers / lost mutations)

 WHAT'S NOT HERE YET
   Genes, the manifest and the JSON the page reads: that's the next
   branch (clonal/genes). This file only turns ONE folder into tidy
   tables and checks they agree with each other.

 R ANALOGY
   read_subject() is like a read_subject() function in an R package
   that fread()s four files, checks them with stopifnot(), and
   returns a list(tree = ..., mutations = ..., prevalence = ...).
═══════════════════════════════════════════════════════════════════
"""

from dataclasses import dataclass
from pathlib import Path

import polars as pl

from genvisnx.cn_records import read_tsv_as_text


# ═════════════════════════════════════════════════════════════════
#  0. Names: the files, the statuses, the order "earliest" means
# ═════════════════════════════════════════════════════════════════

# ── The four files in a subject's folder, as your pipeline names them
PYCLONE_FILE = "pyclone.clusters.tsv"
MUTATIONS_FILE = "mutations.tsv"
PREVALENCE_FILE = "prevalence.tsv"
TREE_FILE = "tree.nwk"
DONE_FILE = ".complete"

# ── PhyClone's names for its empty top node and its outlier clone
ROOT = "root"
OUTLIER_CLONE = "-1"

# ── The four statuses, EARLIEST FIRST
#    A subject with two mutations in one gene counts once, by its
#    earliest one (decided 2026-12-10). earliest_status() uses this order.
STATUSES = ["clonal", "co-founder", "subclonal", "outlier"]


# ═════════════════════════════════════════════════════════════════
#  1. Newick → {clone: parent}
# ═════════════════════════════════════════════════════════════════
#
#  We read the text one character at a time, keeping a STACK of the
#  brackets we're inside. A stack is a list we only add to / take from
#  at the end (like a pile of plates):
#
#     "("   open a new group of children          push []
#     ","   the next sibling starts               (nothing to do)
#     ")"   the group is finished; the NAME that  pop the group, and
#           follows it is those children's parent  remember the parent
#     name  a node                                 add it to the group
#
#  Walking  ((2)1)root;  :
#
#     (     stack [[]]
#     (     stack [[], []]
#     2     stack [[], [2]]
#     )1    pop [2]  → parent of 2 is 1;  stack [[1]]
#     )root pop [1]  → parent of 1 is root; stack []
#
#  PhyClone's trees have no branch lengths, but a ":0.5" after a name
#  is allowed in Newick, so we skip it rather than fail.
# ─────────────────────────────────────────────────────────────────
def parse_newick(text: str) -> dict[str, str]:
    """Read a Newick tree into {node: its parent}. The top node has none.

        parse_newick("(((2)1)0)root;")  →  {"2": "1", "1": "0", "0": "root"}
        parse_newick("((1)0,2)root;")   →  {"1": "0", "0": "root", "2": "root"}
    """
    text = "".join(text.split())                  # drop spaces and newlines
    if not text.endswith(";"):
        raise ValueError(f"A Newick tree ends with ';'. Got: {text[:60]!r}")
    text = text[:-1]

    parent: dict[str, str] = {}
    stack: list[list[str]] = []                   # one list of children per open "("
    seen: set[str] = set()                        # every name so far, to catch repeats
    tops = 0                                      # names outside every bracket: must be 1
    i = 0

    while i < len(text):
        char = text[i]

        # ── "(" opens a new group of children ────────────────────
        if char == "(":
            stack.append([])
            i += 1
            continue

        # ── "," means the next sibling starts ────────────────────
        if char == ",":
            i += 1
            continue

        # ── Otherwise: a name, maybe after ")" ───────────────────
        closes = char == ")"
        if closes:
            i += 1
        name, i = read_name(text, i)
        if not name:
            raise ValueError(f"Every node in the tree needs a name; one before position {i} has none")
        if name in seen:
            raise ValueError(f"The tree names {name!r} twice")
        seen.add(name)

        if closes:
            if not stack:
                raise ValueError("The tree has a ')' with no '(' before it")
            for child in stack.pop():              # the finished group's parent
                parent[child] = name

        if stack:
            stack[-1].append(name)                 # a child of the group we're in
        else:
            tops += 1                              # outside every bracket: the top node

    if stack:
        raise ValueError("The tree has a '(' that is never closed")
    if tops != 1:
        raise ValueError(f"A tree has one top node; this one has {tops}")
    return parent


def read_name(text: str, i: int) -> tuple[str, int]:
    """Read a node name starting at text[i]; skip a ':length' after it.

    Returns the name and the position just after it.
    """
    start = i
    while i < len(text) and text[i] not in "(),:":
        i += 1
    name = text[start:i]

    # ── A branch length (":0.25") isn't used, so step over it
    if i < len(text) and text[i] == ":":
        i += 1
        while i < len(text) and text[i] not in "(),":
            i += 1
    return name, i


# ═════════════════════════════════════════════════════════════════
#  2. The tree's shape
# ═════════════════════════════════════════════════════════════════
def founders(parent: dict[str, str]) -> list[str]:
    """The founding clones: root's children. Usually just one."""
    return sorted(clone for clone, up in parent.items() if up == ROOT)


def check_tree(parent: dict[str, str], source: str) -> None:
    """The top node must be PhyClone's empty 'root', with at least one clone under it.

    We stop rather than guess: if the top node were a real clone, "the
    founding clone is root's child" would quietly be wrong by one level.
    """
    tops = set(parent.values()) - set(parent)      # parents that have no parent
    if tops != {ROOT}:
        raise ValueError(
            f"{source}: the tree's top node should be {ROOT!r} (PhyClone's empty starting node); "
            f"found {sorted(tops) or 'none'}"
        )


# ═════════════════════════════════════════════════════════════════
#  3. The one rule: clonal, co-founder, subclonal or outlier
# ═════════════════════════════════════════════════════════════════
def clonal_status(clone: str, parent: dict[str, str]) -> str:
    """Where a clone sits in the tree, as one of STATUSES.

        tree (((2)1)0)root;     0 → clonal       1, 2 → subclonal
        tree ((1)0,2)root;      0, 2 → co-founder    1 → subclonal
        clone "-1"              → outlier (PhyClone's outliers / lost)
    """
    if clone == OUTLIER_CLONE:
        return "outlier"
    if clone not in parent:
        raise ValueError(f"Clone {clone!r} isn't in the tree")

    if parent[clone] != ROOT:
        return "subclonal"
    return "clonal" if len(founders(parent)) == 1 else "co-founder"


def earliest_status(statuses: list[str]) -> str:
    """The earliest of several statuses (STATUSES order). For a subject's
    several mutations in one gene:  ["subclonal", "clonal"] → "clonal"."""
    return min(statuses, key=STATUSES.index)


# ═════════════════════════════════════════════════════════════════
#  4. Reading each file
# ═════════════════════════════════════════════════════════════════
#
#  Every column is read as TEXT first (read_tsv_as_text), then the
#  numbers are converted on purpose. Clone IDs stay text: "root" and
#  "-1" are clone IDs too.
# ─────────────────────────────────────────────────────────────────
def require_columns(df: pl.DataFrame, columns: list[str], source: Path) -> pl.DataFrame:
    """Keep these columns, in this order; stop with a clear message if one is missing."""
    missing = [col for col in columns if col not in df.columns]
    if missing:
        raise ValueError(f"{source}: missing column(s) {missing}. It has {df.columns}")
    return df.select(columns)


def as_numbers(df: pl.DataFrame, columns: list[str]) -> pl.DataFrame:
    """Text → decimal numbers. A value that isn't a number is an error, not a null."""
    return df.with_columns(pl.col(col).cast(pl.Float64, strict=True) for col in columns)


def read_phyclone_mutations(path: Path) -> pl.DataFrame:
    """mutations.tsv: which clone each mutation is in, and its CCF in each sample.

        mutation_id  clone_id  cluster_id  sample_id  ccf   clonal_prev
        chr2:…:C:T   0         2           SAMP…      0.95  0.25
    """
    df = require_columns(
        read_tsv_as_text(path),
        ["mutation_id", "sample_id", "clone_id", "cluster_id", "ccf", "clonal_prev"],
        path,
    )
    return as_numbers(df, ["ccf", "clonal_prev"])


def read_phyclone_prevalence(path: Path) -> pl.DataFrame:
    """prevalence.tsv: each clone's size in each sample.

        ccf          cells with this clone's mutations, ITS DESCENDANTS INCLUDED
        clonal_prev  cells that are this clone and none of its children
    """
    df = require_columns(
        read_tsv_as_text(path),
        ["sample_id", "clone_id", "ccf", "clonal_prev"],
        path,
    )
    return as_numbers(df, ["ccf", "clonal_prev"])


def read_pyclone_clusters(path: Path) -> pl.DataFrame:
    """pyclone.clusters.tsv: PyClone-VI's cluster and how sure it was.

    We keep only the two columns PhyClone's table doesn't have: the
    error bar on the prevalence and the assignment probability.
    """
    df = require_columns(
        read_tsv_as_text(path),
        ["mutation_id", "sample_id", "cellular_prevalence_std", "cluster_assignment_prob"],
        path,
    )
    return as_numbers(df, ["cellular_prevalence_std", "cluster_assignment_prob"]).rename(
        {"cellular_prevalence_std": "pyclone_ccf_std", "cluster_assignment_prob": "pyclone_prob"}
    )


# ═════════════════════════════════════════════════════════════════
#  5. One subject's folder → a SubjectClones
# ═════════════════════════════════════════════════════════════════
@dataclass
class SubjectClones:
    """Everything one subject's run says, checked.

    A dataclass is a named bundle of fields, like a list() in R with
    fixed names: subject.mutations, subject.parent, …
    """
    subject_id: str
    samples: list[str]                 # the samples in this run, sorted
    parent: dict[str, str]             # {clone: parent clone}, from tree.nwk
    mutations: pl.DataFrame            # one row per mutation × sample (§4), plus `status`
    prevalence: pl.DataFrame           # one row per clone × sample

    @property
    def founders(self) -> list[str]:
        return founders(self.parent)


def is_complete(folder: Path) -> bool:
    """Did the pipeline finish this subject? (It writes .complete last.)"""
    return (folder / DONE_FILE).exists()


def read_subject(folder: str | Path, subject_id: str) -> SubjectClones:
    """Read and check one subject's folder.

    Stops with a message naming the file if anything disagrees: we'd
    rather you see the problem than a plot that's quietly wrong.
    """
    folder = Path(folder)

    # ── 1. The tree ──────────────────────────────────────────────
    tree_path = folder / TREE_FILE
    parent = parse_newick(tree_path.read_text())
    check_tree(parent, str(tree_path))

    # ── 2. The two PhyClone tables ───────────────────────────────
    mutations = read_phyclone_mutations(folder / MUTATIONS_FILE)
    prevalence = read_phyclone_prevalence(folder / PREVALENCE_FILE)

    # ── 3. Each mutation is in ONE clone, in every sample ────────
    #    (like DT[, uniqueN(clone_id), by = mutation_id][V1 > 1])
    split = (
        mutations.group_by("mutation_id")
        .agg(pl.col("clone_id").n_unique().alias("clones"))
        .filter(pl.col("clones") > 1)
    )
    if split.height:
        raise ValueError(
            f"{folder / MUTATIONS_FILE}: {split.height} mutation(s) are in different clones in "
            f"different samples, e.g. {split['mutation_id'][0]}"
        )

    # ── 4. Every clone in the tables is in the tree ──────────────
    in_tree = set(parent) | {ROOT, OUTLIER_CLONE}
    for name, table in [(MUTATIONS_FILE, mutations), (PREVALENCE_FILE, prevalence)]:
        unknown = sorted(set(table["clone_id"]) - in_tree)
        if unknown:
            raise ValueError(f"{folder / name}: clone(s) {unknown} aren't in {TREE_FILE}")

    # ── 5. The status of each clone → of each mutation ───────────
    #    A small lookup table, one row per clone, joined on like
    #    merge(mutations, status_of, by = "clone_id", all.x = TRUE)
    clones = sorted(set(mutations["clone_id"]))
    status_of = pl.DataFrame({
        "clone_id": clones,
        "status": [clonal_status(clone, parent) for clone in clones],
    })
    mutations = mutations.join(status_of, on="clone_id", how="left")

    # ── 6. PyClone-VI's error bar and certainty, if the file's there
    pyclone_path = folder / PYCLONE_FILE
    if pyclone_path.exists():
        mutations = mutations.join(
            read_pyclone_clusters(pyclone_path), on=["mutation_id", "sample_id"], how="left"
        )

    return SubjectClones(
        subject_id=subject_id,
        samples=sorted(set(mutations["sample_id"])),
        parent=parent,
        mutations=mutations.sort("mutation_id", "sample_id"),
        prevalence=prevalence.sort("sample_id", "clone_id"),
    )

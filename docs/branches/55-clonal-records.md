# Branch review: `clonal/records`

> **What it adds:** the engine reads one subject's PyClone-VI + PhyClone folder, checks the files
> agree with each other, and labels every mutation **clonal**, **co-founder**, **subclonal** or
> **outlier** from PhyClone's tree. No page yet. Built on `docs/clonal-plan` (the plan:
> `docs/plans/clonal.md`).

## 1. Try it

**a. The tests** (from `engine/`):

```bash
uv run pytest tests/test_clonal_records.py -v
```

**b. One of your own subjects.** Point it at a finished folder (the one with `.complete`):

```bash
uv run python -c "from genvisnx.clonal_records import read_subject; s = read_subject('/Volumes/…/SUBJ-0001', 'SUBJ-0001'); print(s.parent, s.founders); print(s.mutations.group_by('status').len())"
```

You should see the tree as `{clone: parent}`, the founding clone(s), and how many mutation × sample
rows have each status. If anything in the folder disagrees, it stops with the file's name and the problem.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `docs/plans/clonal.md` | §0 (your files) and §2 (the one rule) |
| 2 | `engine/genvisnx/clonal_records.py` | The header, then §1 `parse_newick`: the stack walk-through in the comment |
| 3 | `engine/genvisnx/clonal_records.py` | §3 `clonal_status`: the whole rule in 6 lines |
| 4 | `engine/genvisnx/clonal_records.py` | §5 `read_subject`: four checks, then two joins |
| 5 | `engine/tests/test_clonal_records.py` | The made-up subjects at the top; `test_s1_prevalence_is_nested` |
| 6 | `data/test/clonal/` | The toy folders: the same files your pipeline writes |

## 3. Concepts

**Newick is nested brackets.** `(((2)1)0)root;` means root → 0 → 1 → 2. A node's children are the
bracket group just before its name. `((1)0,2)root;` gives root two children, 0 and 2. The parser reads
one character at a time and keeps a **stack**: a list you only add to or take from at the end. Each
`(` starts a new group on the stack. A `)` closes the top group, and the name after it becomes the
parent of everything in that group. The R equivalent is `ape::read.tree()`. Writing it ourselves takes
30 lines and avoids adding a dependency.

**`root` is not a clone.** It's PhyClone's empty starting node, so the founding clone is root's
child. `check_tree` stops if the top node isn't called `root`. If the top node were a real clone,
every status would quietly be wrong by one level.

**The one rule, from the tree, never from a CCF cut-off.** These are the statuses you chose (plan §8):

| Status | When |
|---|---|
| clonal | the clone is root's **only** child |
| co-founder | root has **several** children, and the clone is one of them |
| subclonal | anything further down the tree |
| outlier | PhyClone's clone `-1` |

**Status belongs to the mutation, not the sample.** PhyClone puts each mutation in one clone across
all the subject's samples, and `read_subject` checks that. So a mutation has one status even though
its CCF changes from sample to sample.

**"Earliest" has an order.** `STATUSES` lists clonal, co-founder, subclonal, outlier in that order.
`earliest_status` picks the first one present. The page will use this when a subject has two
mutations in one gene (your Q5 choice).

**`ccf` is nested; `clonal_prev` isn't.** `ccf` includes a clone's descendants, so a child's `ccf` is
never more than its parent's. That's what a fish plot draws, and the test checks it on the toy
subject. `clonal_prev` is the slice that belongs to this clone alone.

**A dataclass is a named list.** `SubjectClones` is like `list(subject_id=, parent=, mutations=, …)`
in R, except the names are fixed and your editor knows them.

## 4. Check your understanding

1. Draw the tree `((3,4)1,(2)0)root;`. What is each clone's status?
2. Why does `read_subject` stop when one mutation has clone 0 in one sample and clone 1 in another,
   instead of picking one?
3. In `S1/prevalence.tsv`, clone 0 has `ccf` 0.95 but `clonal_prev` 0.25 at baseline. Where did the
   other 0.70 go?
4. Why are clone IDs kept as text rather than numbers?

## 5. Exercises (optional)

- Add a function `depth(clone, parent)`: 1 for a founder, 2 for its children, and so on. Write its
  test first, in the style of `test_one_founder_is_clonal`.
- Run `read_subject` on three of your own subjects. Does any have more than one founder?

## 6. Known limitations

- One folder at a time. The manifest, the gene lookup and the files the page reads come in the next
  branch, `clonal/genes`.
- Only `phyclone map`'s file names. `consensus` writes the same columns, and the names are constants
  at the top of the file.
- Newick quoted labels (`'clone 1'`) aren't supported. PhyClone doesn't write them.

## 7. Merge

```bash
git switch main
git merge --no-ff clonal/records       # includes every branch it's built on
```

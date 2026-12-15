# Plan: one subject over time (PhyClone tree + fish plot)

> **Status:** decided 2026-12-10 (§6: the recommendations). Building branch 1.
> **Scope:** on the Clonal architecture page, pick one subject and see its PhyClone tree beside a
> **fish plot**: each clone's share of the cells, sample by sample, along time. It follows the
> cohort-wide page (`docs/plans/clonal.md`, branches 55–58).

---

## 0. Starting point: what we already have

| A fish plot needs | Where it comes from | Have it? |
|---|---|---|
| Each clone's parent | `trees.json` → `parent` (from `tree.nwk`) | ✅ |
| Each clone's size in each sample, **nested** (a child never bigger than its parent; siblings together never bigger than their parent) | `trees.json` → `ccf` (from `prevalence.tsv`). PhyClone fits the tree, so its CCFs nest | ✅ |
| Which genes each clone carries | `mutations.json` → `clone` | ✅ (protein-changing only) |
| **When** each sample was taken | `cohort.csv` → `day`, which you're adding. `genvisnx-cohort` already turns a numeric column into a number in `cohort.json`, so the page can read it there | ⏳ |
| **Purity** of each sample, *only* if we draw all cells (§2, Q2) | Not in any file we read yet | ❌ |

**No engine change is needed** for the basic plot. `day` reaches the page through `cohort.json`, like
every other column, and also becomes a range filter on the Cohort page for free.

**One sample or several?** A cohort can have both kinds of subject. A fish plot is most useful for those
with several samples, but the view has to say something sensible for the others too (§3, Q4).

---

## 1. What it looks like

```
  Subject SUBJ-0001 ▾                 Cancer cells ⇄ All cells
 ┌──────────────┐  ┌──────────────────────────────────────────────────────┐
 │   root       │  │ ████████████████████████████████████████████████████ │
 │    │         │  │ ██████▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓████ │
 │    0 TET2    │  │ ████▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░▓▓▓▓▓▓▓▓▓▓▓▓▓▓████ │ 0 (founder)
 │    │         │  │ ████▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓████ │ 1 SF3B1
 │    1 SF3B1   │  │ ██████▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓████ │ 2 NRAS
 │    │         │  │ ████████████████████████████████████████████████████ │
 │    2 NRAS    │  └──────────────────────────────────────────────────────┘
 └──────────────┘     ▲ day 0         ▲ day 180                ▲ day 420
                      SAMP-0001       SAMP-0002                SAMP-0003
```

- **The tree, left:** each clone a node, labelled with its genes (e.g. `1 SF3B1`). Clone colours are the
  same in the tree and the fish.
- **The fish, right:** time runs left to right, with a tick under each sample at its **day**. Each clone
  is a band whose height is its share. A child sits **inside** its parent's band, so you see it arise
  from that parent.
- **Hover** a clone, in either the tree or the fish, to highlight it in both. The readout then lists its
  CCF in each sample and its mutations (gene, protein change).
- **Opening a subject:** in the gene panel (branch 58), a subject's name becomes a link to its fish
  plot. There's also a subject picker that lists subjects with the most samples first. The subject is
  kept in the address as `#subject=SUBJ-0001`.

---

## 2. Decisions that change the picture (§6 asks each)

### Q1. Between samples: smooth or straight?

We only know a clone's size **at** each sample. Between samples, any shape is a guess.

- **(a) Smooth, but never overshooting** *(recommended)*: D3's `curveMonotoneX` passes through every
  sample's value and never bulges above or below them. It still looks like a fish, and a tick marks
  every real measurement.
- (b) Straight lines: the most honest, but the bands kink at each sample.
- (c) The classic fishplot spline: the prettiest, but it can bulge past the measured values, so a clone
  could look bigger than it ever was.

### Q2. A share of cancer cells, or of all cells?

PhyClone's `ccf` is a share of **cancer** cells. The founding clone is therefore always about 100%, in
every sample.

- **Cancer cells only:** this shows how the cancer's **make-up** changes: which subclone takes over. It
  can't show the cancer shrinking after treatment, because the founder fills the plot every time.
- **All cells:** multiplying by each sample's purity shows the **burden**, e.g. the founder falling from
  60% to 5% of cells after therapy, with normal cells filling the rest. This needs a purity per sample.
  It's the `tumour_content` you gave PyClone, but that isn't in the files we read.

*Recommended:* cancer cells first. Then add an **⇄ All cells** switch, which appears only when
`cohort.csv` has a `purity` column. The column would also become a purity filter on the Cohort page.
(Q2b: where does your `tumour_content` come from? DRAGEN's purity estimate?)

### Q3. A clone that shrinks to ~0 and comes back

PhyClone gives every clone a CCF in every sample, and a sample can be 0.00 or close to it.

- **(a) Draw what PhyClone says** *(recommended)*: the band narrows to nothing and opens again. It's the
  same clone, so the band stays connected. Hovering shows the exact number. No cut-off of ours.
- (b) Treat CCF below a threshold (e.g. 0.02) as gone, which breaks the band. That's a cut-off we'd be
  choosing, the same thing we avoided for "clonal".

### Q4. Subjects with one sample

- **(a) Still draw it** *(recommended)*: one slice with a short lead-in from the left, so clones still
  nest. It's mostly a picture of the tree, sized by CCF. The page says "one sample: no change over time
  to show".
- (b) Show only the tree, with CCFs as numbers.
- (c) Leave them out of the subject picker.

### Q5. How children sit inside a parent

- **(a) Centred** *(recommended)*: a child is drawn in the middle of its parent's band, and siblings
  are stacked from there. This is the classic fish look, and it's the clearest about who came from whom.
- (b) From the bottom (as timescape does): easier to compare sizes across time, but the nesting is
  harder to see.

### Q6. Clone colours

The clonal/subclonal colours can't tell clones apart.

- **(a) One colour per clone** *(recommended)*, from a fixed list in tree order, so the founder is
  always the first colour. Above 8 clones the colours repeat at a lighter shade. A subject's colours
  match between its tree and its fish, but not across subjects (clone "2" in two subjects is
  unrelated).
- (b) Colour by depth (founder, first-level subclone, …): consistent across subjects, but siblings
  share a colour.

---

## 3. Edge cases (all shown, none silently dropped)

| Case | What the page does |
|---|---|
| A sample has no `day` | It can't be placed in time, so the plot lists it under the plot ("not placed: no day") and uses the rest. With no days at all, samples are evenly spaced in sheet order, and the axis says so |
| Two samples on the same day | Drawn as one slice at the **mean** of their CCFs; the readout lists each sample's own numbers (e.g. two biopsies on the same day) |
| Several founding clones | Each founder is its own band under root, stacked. The page says "several founders" |
| Outlier mutations (clone −1) | Not in the fish (they have no clone). Listed in the readout as "not placed" |
| Rounding makes children add up to slightly more than their parent (0.70 + 0.31 > 1.00) | They're shrunk to fit, with a note. This is a drawing fix only; the readout shows the real numbers |

---

## 4. Branches

| # | Branch | What | You'll learn |
|---|---|---|---|
| 1 | `web/fish-layout` | Pure layout, no D3 drawing: tree + CCFs + days → each clone's top and bottom edge at each sample (nested, centred, fitted). Every case in §3, tested in Node | Turning a tree into nested intervals; testing geometry with numbers |
| 2 | `web/clonal-subject` | The section: subject picker, `#subject=`, the tree (`d3.tree`), the fish (`d3.area` + `curveMonotoneX`), linked hover, readout. Gene panel names become links | `d3.tree` and `d3.area`; drawing one thing two ways and linking them |
| 3 | `web/fish-purity` *(only if Q2 says so)* | The ⇄ All cells switch, when `cohort.csv` has `purity` | Scaling nested shares by a per-sample number |
| 4 | `web/fish-demo` | A demo whose subjects change over time: a subclone growing at relapse, one shrinking after therapy, a sample with no day. The current demo's CCFs are random per sample | Writing test data that tells a story |

Branch 4 could come first if you want the demo to look right while reviewing 1–2. I'd rather do it third,
so the layout's tests are the first check and the demo is the second.

---

## 5. Later

- **Many subjects at once:** small fish plots, one per subject, in a grid (small multiples), e.g. every
  subject with a clonal TET2 and 3 or more samples.
- **Selections:** "subjects where an NRAS clone grows by day 365" as an `@clonal:` cohort rule.
- **Mutation-level CCF over time** (a line per mutation, coloured by clone): a check that PhyClone's
  clones hold together across samples.

---

## 6. Decisions (2026-12-10: the recommendations)

1. **Between samples:** smooth without overshoot (`curveMonotoneX`), a tick at every sample.
2. **Cancer cells** first. An **⇄ All cells** switch later, only when `cohort.csv` has `purity`.
   Where purity comes from is still open; the switch waits until it's known.
3. **A clone at ~0:** draw what PhyClone says; the band pinches and reopens. No cut-off.
4. **One-sample subjects:** a single slice with a lead-in, and a line saying there's no change over time.
5. **Children:** centred in their parent, siblings stacked from the centre.
6. **Colours:** one per clone, in tree order (founder first), from the site's six mutation colours; lighter after 6.
7. **`day`:** whole days since that subject's first sample (first = 0), added to `cohort.csv` by the user.

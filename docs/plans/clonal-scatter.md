# Plan: every mutation's CCF, as a scatter (under the fish plot)

> **Status:** decided 2026-12-10 (the recommendations below). Follows `docs/plans/clonal-fish.md`.
> **Scope:** for the chosen subject, one dot per mutation: its CCF in one sample against its CCF in
> another, coloured by clone. It answers the question the fish can't: **do the mutations PhyClone put
> in one clone really move together?**

---

## 1. What it looks like

```
 CCF in   1.0 ┤        ● ●●●            ● clone 0 (founder)
 S2           │       ●●●●  TET2        ● clone 1
 (day 180)    │                          ● clone 2
          0.5 ┤   ●●                     ○ outlier (−1)
              │  ●●● SF3B1
          0.0 ┼─●●──────────────●●──┬
              0                0.5   1.0   CCF in S1 (day 0)
```

- **x / y: two samples.** First and last in time by default; two boxes pick any pair (`#x=`, `#y=`).
- **Colour = clone**, as in the tree and fish. **Outliers (−1) hollow**: the first place they're seen.
- **Protein-changing mutations** larger, with their gene; the rest small and faint.
- **Linked:** hover a dot → its clone lights up in tree and fish, and the readout names the mutation.
  Hover a clone anywhere → the other dots fade.
- **One sample:** a single CCF axis, dots spread by clone (a strip plot).
- A dashed **diagonal**: on it, a mutation is the same in both samples.

## 2. Decisions (2026-12-10)

| Question | Decision |
|---|---|
| Which mutations | **Every** mutation in PhyClone's `mutations.tsv`, not just those with a gene |
| Each mutation's CCF | **From the PyClone-VI input** (reads + copy number), a new optional manifest column `input`. PhyClone's own `ccf` is the clone's, copied to each mutation (checked on real data: identical within all clones), so it can't make a scatter |
| One-sample subjects | The single-axis strip |
| PyClone-VI's ± per cluster | Left out for now |

## 3. Cost: smooth with 50,000 mutations per subject

Solid-tumour WGS can give ~5,000–50,000 mutations a subject (hypermutated: 100,000+). The design keeps
the plot smooth at that size:

| Risk | Answer |
|---|---|
| Loading everything | **One pair of files per subject**, loaded only when the subject is opened |
| File size | CCFs are 2-decimal numbers 0–1, so **one byte each** (0–100; 255 = none): 50k × 10 samples ≈ 500 KB |
| *Update (format 2)* | One byte put every dot on a 1% grid (it looked like a heatmap). Now **two bytes each**, CCF × 10,000 (65,535 = none): 50k × 10 ≈ 1 MB. See guide 65 |
| Drawing 50k SVG elements | Dots on a **canvas** (one image, repainted in ~10 ms). Axes, labels and gene dots stay in SVG on top |
| Hover over 50k dots | **`d3.Delaunay`**: the nearest dot in microseconds |
| A blob of overlapping dots | Small dots faint; dense areas read as darker |
| More than 100,000 | An even sample **per clone**, and the note says so ("showing 100,000 of 180,000") |

The fish, tree and gene bars don't change: they scale with clones, not mutations.

## 4. The files (`genvisnx-clonal` writes them)

```
clonal/
  manifest.json          + "ccf": { "format": 1, "files": { subject: "ccf/<name>" } }
  ccf/
    SUBJ-0001.json       { samples: [...], mutation_id: [...], clone: [...], gene: [... or null] }
    SUBJ-0001.bin        bytes: for each sample in turn, one byte per mutation (0–100, 255 = none)
```

The `.json` is one entry per mutation in the same order as the bytes: column-wise, like a data.table,
not a list of row objects (half the size). A subject ID that isn't safe as a file name (a `/`, a space)
gets a cleaned name; the manifest says which file is whose.

## 5. Branches

| # | Branch | What |
|---|---|---|
| 1 | `clonal/ccf-files` | Engine: write `ccf/<subject>.json` + `.bin`, tested (round-trip the bytes) |
| 2 | `web/clonal-scatter` | The demo's files, the canvas scatter, linked hover, pair boxes, strip for one sample |

## 6. Later

- PyClone-VI's cluster centre ± std as a cross per clone.
- A hexbin (density) view if even faint dots become a blob.
- Lasso a group of dots → list their genes.

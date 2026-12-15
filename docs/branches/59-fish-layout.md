# Branch review: `web/fish-layout`

> **What it adds:** the fish plot's geometry, and nothing on screen yet. Given one subject's tree, its
> CCFs and each sample's day, `fishLayout()` works out every clone's bottom and top edge at every point
> in time, following the rules you chose (`docs/plans/clonal-fish.md` §6). The next branch draws it.
> Built on `docs/clonal-fish-plan`.

## 1. Try it

```bash
node --test web/clonal/test/
```

Or run it on one demo subject and read the numbers (from the repository root):

```bash
node -e 'import("./web/clonal/js/fish-layout.js").then(({ fishLayout }) => { const t = require("./web/data/demo/clonal/trees.json"); console.log(JSON.stringify(fishLayout(t.P005, [{ sample: "S006", day: 0 }]), null, 1)); })'
```

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/clonal/js/fish-layout.js` | The header: the rules, then the picture of columns |
| 2 | `web/clonal/js/fish-layout.js` | §3 `nestColumn`: the whole idea, in about 25 lines |
| 3 | `web/clonal/test/fish-layout.test.mjs` | §3: each test's numbers worked by hand |
| 4 | `web/clonal/js/fish-layout.js` | §2 `timeColumns`, then §4 `fishLayout`, which puts it all together |

## 3. Concepts

**A fish plot is nested intervals.** At one moment in time, each clone is an interval `[bottom, top]` of
the plot's height, `ccf` tall. A child's interval sits inside its parent's. `nestColumn` walks down the
tree from root (`[0, 1]`). For each clone, it adds up its children's heights, centres that block in the
clone's band, and stacks the children from the bottom of the block. Worked example (clone 0 fills
`[0, 1]`, children 0.4 and 0.2):

```
block = 0.6, centred → starts at 0.5 − 0.3 = 0.2
child 1: [0.2, 0.6]     child 2: [0.6, 0.8]
```

**Recursion: a function that calls itself.** `place(clone)` places the clone's children, then calls
`place(child)` for each, so it reaches every depth without knowing how deep the tree is. It's the same idea
as an R function that calls itself on each element of a nested list.

**Fitting, not hiding.** PhyClone rounds to 2 decimals, so children can add up to slightly more than their
parent. They'd poke out of its band. `nestColumn` shrinks them in proportion and returns a note
(`fitted`), so the page can say "adjusted to fit". The CCFs in `clones[].ccf` stay PhyClone's own.

**Time is columns.** `timeColumns` sorts samples by day and puts samples taken on the same day into one
column, drawn at the mean of their CCFs. A sample with no day goes in `notPlaced`; we never guess when it
was taken. If *no* sample has a day, they're evenly spaced and `evenlySpaced` is true, so the axis can say
"order only".

**The lead column is the fish's nose.** Every band is 0 high at the middle before the first sample, then
opens out. With only one sample, that's what still shows who grew out of whom.

**Drawing order = colour order.** `cloneOrder` reads the tree like an outline: the founder, then everything
under it, then the next founder. Drawing in that order puts children on top of their parent, and the
founder always gets the first colour.

**Checked on every demo tree.** Beyond the unit tests, I ran `fishLayout` on all 252 demo subjects and
checked that every band stays inside its parent and inside `[0, 1]` in every column. None broke.

## 4. Check your understanding

1. Clone 0 is `[0.1, 0.9]` and has one child with CCF 0.4. Where is the child's band?
2. Why are children sorted with `Number(a) - Number(b)` rather than plain `.sort()`? (Try `["10", "2"].sort()`.)
3. Two samples on day 180 have clone 1 at 0.60 and 0.70. What height is clone 1 in that column, and what will
   the readout show?
4. Why does the layout leave out the outlier clone (−1)?

## 5. Exercises (optional)

- Write a test for a founder with three children whose CCFs add up to exactly its own (no gap). Where
  should the first child start?
- Change `LEAD` from the middle (0.5) to the bottom (0). What would the fish look like?

## 6. Known limitations

- Numbers only: nothing on screen until `web/clonal-subject`.
- The plan's smooth curve (`curveMonotoneX`) bends each edge on its own. Between two samples, a child's
  edge could, in principle, cross its parent's. The drawing branch needs to check that on real trees, and
  fall back to straight lines between samples if it happens.
- Same-day samples are averaged. If they're from different sites, that may not be what you want.

## 7. Merge

```bash
git switch main
git merge --no-ff web/fish-layout     # includes every branch it's built on
```

# Branch review: `web/clonal-subject`

> **What it adds:** a new section at the bottom of the Clonal architecture page, **One subject over time**.
> Pick a subject, or click a subject's name in a gene's list, and you see its PhyClone tree beside its fish
> plot. Hovering a clone highlights it in both, and the readout shows its CCF in each sample and its
> mutations. Built on `web/fish-layout` (guide 59).

## 1. Try it

Open `clonal/?study=demo`. Click a gene bar, then click a subject's name in the list. Or choose one in the
**Subject** box. Subjects with the most samples are listed first: `P030` shows four clones over two samples.

The demo has **no `day` column**, so its samples are evenly spaced, and the note under the plot says so.
Its CCFs are also random from sample to sample (`web/fish-demo` fixes that). On your real study the time
axis will use your `day` column once it's in `cohort.csv` and you've rebuilt `cohort.json`.

The address keeps the subject: `#subject=P030`.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/clonal/js/fish-layout.js` §5 | `fishPaths`: why we smooth heights, not edges |
| 2 | `web/clonal/js/subject-view.js` | §3 the tree (`d3.tree`, drawn sideways), §4 the fish (`d3.area`) |
| 3 | `web/clonal/js/subject-section.js` | The picker, the headline, the note, the readout |
| 4 | `web/clonal/js/clonal-data.js` (end) | `samplesWithDays`, `cloneLabels`, `biggestChanges`: tested in Node |
| 5 | `web/clonal/js/main.js` §4 | `renderSubject()`: three lines of wiring |
| 6 | `web/clonal/index.html` §6 | The clone colours, and the hover fade |

## 3. Concepts

**Smooth heights, not edges (the fix from guide 59's limitation).** Each band has two edges. A smooth
curve drawn through each edge separately could let a child's edge cross its parent's between two
samples. So `fishPaths` does it the other way round:
1. It smooths each clone's **height** (its CCF) between samples, with a curve that never overshoots
   (Steffen's method; D3's `curveMonotoneX` uses the same one).
2. At 24 small steps between each pair of samples, it runs `nestColumn` again.

Every step is therefore nested and centred by the same rule as a sample, so crossing is impossible. A
test checks this with a clone that shrinks while its sibling takes over. The steps are joined with
straight lines, and at 24 per gap they read as a curve. In R terms, it's
`splinefun(day, ccf, method = "hyman")` per clone, then the nesting run on every row of a fine grid.

**`d3.area`**: a filled shape between two lines. You give it points, and say which number is x, which is
the bottom (`y0`) and which is the top (`y1`). Like `geom_ribbon(aes(x, ymin, ymax))`.

**`d3.tree`**: positions for a tree. `d3.hierarchy` turns nested objects into a tree, and `d3.tree()` gives
each node an `x` (across the siblings) and a `y` (down the levels), like igraph's `layout_as_tree`. We draw
it **sideways**: the root sits on the left, where the fish's nose is, and siblings are stacked bottom-up in
the same order as their bands. (Drawn top-down, sibling labels collided.)

**Linking two pictures.** Every clone's node and band carries `data-clone="1"`. Hovering either one calls
`highlight("1")`, which adds `.focused` to everything with that clone and `.has-focus` to the whole view.
The CSS fades whatever isn't focused. It's one selector for both pictures.

**Colours come from CSS.** Clones use the site's six `--mut-N` colours, in tree order. The founder is
always blue (`--mut-1`). From the seventh clone on, the colours repeat at a lighter shade. They're set as
CSS classes, so dark mode works with no JavaScript.

**Helpers live in `clonal-data.js`.** `subject-section.js` imports D3 from the web, which Node can't load.
The small pure functions it needs therefore live in `clonal-data.js`, where the Node tests can reach them.

## 4. Check your understanding

1. Why would a smooth curve through each *edge* be able to cross a parent's edge, when one through each
   *height* can't?
2. A subject has samples on day 0 and day 400, and a third sample with no day. What does the fish show,
   and what does the note say?
3. Why is the founder's band almost the full height in every sample? What would show a cancer shrinking
   after treatment?
4. Hover clone 2 in the tree. Which elements get `.focused`?

## 5. Exercises (optional)

- Change `steps` in `fishPaths(fish, xs)` (`subject-view.js` §4) to 2, then to 100. What changes?
- Add a label inside each band at its widest point (hint: find the column where `y1 − y0` is largest).

## 6. Known limitations

- **No days yet.** Until `cohort.csv` has `day`, samples are evenly spaced in sheet order.
- **The demo's CCFs jump around** between samples (it was made for the gene bars). `web/fish-demo`
  will make subjects that change over time in a believable way.
- **Shares of cancer cells only**, so a cancer shrinking after therapy doesn't show. The ⇄ All cells
  switch waits until it's settled where purity comes from.
- **Long gene labels** on a deep tree can run past the tree's column, into the gap before the fish.
- **One subject at a time.** Small multiples are a "later" item in the plan.

## 7. Merge

```bash
git switch main
git merge --no-ff web/clonal-subject     # includes every branch it's built on
```

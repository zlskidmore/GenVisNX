# Branch review: `sv/filters`

> **What it adds:** filters to pare the Structural variants plot down: kinds of event (click the legend),
> and number boxes for split reads, read pairs, recurrence and size, all saved in the address. Built on `sv/dragen`.

## 1. Try it

Open Structural variants (`?study=demo` for the demo).

- **Click "Translocation" in the legend:** translocations disappear and the word is struck through.
  Click again to bring them back. Same for Deletion, Duplication and Inversion.
- **Type 8 in "Split reads ≥" and press Enter** (or click away): only events where some sample has at
  least 8 split reads stay. "Read pairs ≥" works the same way.
- **"In ≥ 3 samples":** only recurrent events. Usually the quickest way to cut the noise.
- **"Size ≥ 1000 kb":** drops deletions, duplications and inversions under 1 Mb. Decimals work
  (0.5 kb = 500 bases).
- An empty box, or a value below the smallest allowed, means no minimum.
- On the right: "269 of 469 events shown", and **Reset filters**.

The address keeps the filters (`#types=DEL,INV&sr=8&pr=6&n=3&size=1000000`), so Back undoes the last
change and a link opens with the same filters.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/sv/js/sv-filters.js` | The header (what each filter means); `applyFilters` |
| 2 | `web/sv/js/sv-data.js` | `buildSvView`'s new `minSamples` |
| 3 | `web/sv/js/main.js` | `render` (§5: the order), `renderLegend`, §6 the number boxes |
| 4 | `web/sv/test/sv.test.mjs` | The "filters:" tests at the end |

## 3. Concepts

**Spanning and encompassing.** Split reads (`FORMAT/SR`) cross the junction itself: they *span* it and pin
it to the base. Read pairs (`FORMAT/PR`) have one read on each side: they *encompass* it. Many of both is
a confident call. An `IMPRECISE` call has no split reads, so "Split reads ≥ 1" hides every imprecise call.

**Reads are judged per sample.** Each sample that carries an event has its own read counts. A sample stays
a carrier only if *its* split reads and read pairs both reach the minimums. An event with no carrier left
is not drawn. So the line width (samples sharing the event) shrinks as you raise the bar.

**The order matters.** Type, size and reads are applied first. Then the cohort is applied, and only then
"in at least N samples", so that "3 samples" means 3 in the cohort you're looking at.

**One redraw per change.** A box applies on Enter or when you leave it (the `change` event), not on
every key, so typing "25" doesn't first filter at 2. Each change is one redraw and one Back step. The
address keeps the size in bases; the box shows kilobases.

## 4. Check your understanding

1. A deletion has sample A with 10 split reads and sample B with 2. With "Split reads ≥ 5" and "In ≥ 2
   samples", is it drawn? Why?
2. Why do translocations always pass "Size ≥"?
3. Why isn't the "In ≥ N samples" filter applied in `applyFilters` with the others?

## 5. Known limitations

- Other filters that could help: precise calls only (`IMPRECISE` off), a breakpoint in a gene, or
  DRAGEN's `SOMATICSCORE` (not kept by `genvisnx-sv` yet).
- The filters apply to the circle, the unrolled chromosome and the pair view alike. The side panel shows
  only the carriers that passed.

## 6. Merge

```bash
git switch main
git merge --no-ff sv/filters         # includes every branch it's built on
```

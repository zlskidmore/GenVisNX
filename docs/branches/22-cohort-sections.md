# Branch review: `web/cohort-sections`

> **What it changes:** one reusable **section heading** (elbow · title · fine brass rule ·
> optional count), and the Cohort page reorganized into three sections built with it:
>
> 1. **Cohort overview:** one horizontal summary strip replaces the separate tiles.
> 2. **Filter samples:** one short line, with the long explanation folded into a
>    "How filters work" disclosure.
> 3. **Samples:** the live sample count sits at the right end of the heading.
>
> Built on `style/type-icons`.

---

## 1. Look at it (10 minutes)

```bash
git switch web/cohort-sections
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000 (Cmd-Shift-R).

- **The elbow** sits before each section title, violet in light mode and muted brass in
  dark mode. Its leg runs down the section's left edge, and a 1px brass rule runs to the
  right edge.
- **Cohort overview:** read left to right: Subjects, Samples, then one group per module.
  The module's name is the link (→). Each caller row reads `494 / 500`, then a meter,
  with failed / not run in small text underneath.
- Click a filter value. The numerals become "385 of 427", the meters rescale, and the
  count at the end of the **Samples** heading changes. Press **Back** to undo it.
- Narrow the window. The strip wraps, and the divider never starts a line. Below 760px
  the elbow shrinks and the rule gives up its width before the title or the count does.

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/shared/scss/_components.scss` | The last section: **the section heading**. Read the "HOW THE ORDER WORKS" comment first. |
| 2 | `web/shared/scss/_mixins.scss` | Three new roles: `--elbow`, `--section-rule` and `--meter`. |
| 3 | `web/index.html` | The body is now three `<section class="page-section">`s. In `<style>`, §2 is the strip, §4 is the text under headings, §6 is the table tint and rules. |
| 4 | `web/home/overview.js` | Replaces `tiles.js`. Same inputs (`summarise()`), new layout. |
| 5 | `web/home/main.js` | §3d: `renderOverview`, and the one line that sets `#table-count`. |

---

## 3. Concepts

**Pseudo-elements as decoration.** `::before` and `::after` are boxes that CSS adds
inside an element without any HTML. They have no text, so screen readers skip them.
That's the right home for an ornament like the elbow.

**Flex `order`.** In a flex container, `::before` and `::after` are flex items like any
other, and `order` decides where each one sits. That's how the `::after` rule ends up
*between* the title and the count, even though it's written last.

**Flexible rule, fixed text.** The rule uses `flex: 1 1 24px; min-width: 12px`: it grows
into any spare width and shrinks first when space runs out. The title (`min-width: 0`)
can wrap, and the count can't (`flex: none`).

**Custom properties as knobs.** `--elbow-w`, `--elbow-h` and `--elbow-stroke` are set on
`.section-head`. The narrow-screen rule changes just those three values, and the
geometry follows.

**The divider trick.** Every group in the overview draws a border on its *left*. The
strip is shifted 1px left inside a box with `overflow: hidden`, so the border that would
open each wrapped line falls outside the box and is clipped. Only the dividers *between*
groups remain.

**One count, one place.** The old title was "All samples (500)". Now the count lives
only in `#table-count`. main.js sets it from the same `rows` the table draws, on every
redraw, so it can't go stale or appear twice. `aria-live="polite"` makes screen readers
announce the change.

**What didn't change:** `summarise()`, the filter cards (expand, multi-select, ranges,
pins), the banner, the URL state and Back, and the cohort passed into modules.

---

## 4. Check your understanding

1. Delete the `<span id="table-count">`. What does the heading look like, and why does
   nothing break?
2. Why does `.overview-module` have `min-width: 0`?
3. Where would you change the elbow to 48 × 32px? And for narrow screens only?
4. A cohort with only the Mutations module: what does the strip show?

---

## 5. Optional exercises

- **Easy:** make the rule 2px in dark mode only.
- **Medium:** add a count to "Filter samples" ("6 attributes").
- **Stretch:** collapse the "How filters work" disclosure automatically after the first
  filter click, remembering the choice in `localStorage`.

---

## 6. Known limitations

- The table keeps its own scroll box (520px tall), so its header row stays visible.
- The "Sample attributes" / "Copy number data" group labels inside Filter samples are
  unchanged.

---

## 7. Merge

```bash
git switch main
git merge --no-ff web/cohort-sections      # after the branches it's built on
```

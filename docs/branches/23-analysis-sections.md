# Branch review: `web/analysis-sections`

> **What it changes:** the Copy number and Mutations pages get the same section headings
> as the Cohort page.
>
> - **Copy number** has two sections. **Cohort recurrence** holds the controls, the plot,
>   the chromosome track, the samples-in-window panel and the table view. **Sample
>   profile** holds one sample's log2 evidence.
> - **Mutations** has one section, **Oncoprint**, above the whole linked figure.
> - Copy number's page title is now "Copy number", matching the sidebar.
>
> Built on `web/cohort-sections`.

---

## 1. Look at it (5 minutes)

```bash
git switch web/analysis-sections
python3 -m http.server 8000 --directory web
```

- http://localhost:8000/cn-portal/: on the genome view you'll see only **Cohort
  recurrence**. Click a chromosome name. **Sample profile** appears, saying "Click a
  sample's row…". Click a row: the log2 plot opens under that heading. Press **Close**
  or **Esc** and the hint returns. Go back to the whole genome and the section disappears.
- http://localhost:8000/mutation/: one **Oncoprint** heading. The top bars, the matrix
  and the per-gene bars are still one aligned figure, and hover and the gene menu work
  as before.

---

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `web/cn-portal/index.html` | Two `<section class="page-section">`s; the `.profile-section:has(...)` rule near the top of `<style>`; "Show as a table" moved into section 1. |
| 2 | `web/mutation/index.html` | One `<section>` around controls, headline, chart and note. |

No JavaScript changed.

---

## 3. Concepts

**Visibility without JavaScript: `:has()`.**
`.profile-section:has(#evidence-header:empty)` reads as "a profile section that contains
an evidence header with nothing in it". main.js already empties that header on the genome
view and fills it on a chromosome. CSS reads that existing behaviour, so the heading
follows the panel's visibility logic without new code. (The "?" buttons already use
`:has()` the same way.)

**Why no `.section-body` here.** On the Cohort page, the content sits 20px right of the
elbow. Here that would make every plot 20px narrower, because the plots measure their
container. So the plots keep the full width, and the elbow's leg ends just above them.

**One figure, one heading.** The oncoprint's three panels are drawn in one SVG, which is
what keeps them aligned. They're one figure, so they get one heading.

---

## 4. Check your understanding

1. What would happen to the Sample profile heading if main.js put a single space into
   `#evidence-header` on the genome view?
2. Why did "Show as a table" move into the first section?

---

## 5. Optional exercises

- **Easy:** put the current caller ("CNVkit") at the right end of the Cohort recurrence
  heading, using `.section-head-aside`.
- **Medium:** put "160 samples · 20 genes" at the end of the Oncoprint heading, set from
  mutation/js/main.js wherever the headline is written.

---

## 6. Known limitations

- The help pop-ups and readouts are unchanged; only the page structure is new.

---

## 7. Merge

```bash
git switch main
git merge --no-ff web/analysis-sections      # after the branches it's built on
```

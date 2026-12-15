# Branch review: `web/filtered-banner`

> **What it changes:** every page now says **"Filtered view"** the same way whenever a
> cohort filter is on. It replaces the two different banners the home page and the CN
> page had. The banner shows:
> - how many samples are left ("29 of 500 samples");
> - **one removable item per part** of the filter ("site: Site 03 ×");
> - **Clear all**.
>
> On a module page it adds what that page's numbers are out of, and **Change cohort →**.
>
> Built on `web/filter-cards`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> §10.3 (branch 8).

---

## 1. Look at it (5 minutes)

```bash
git switch web/filtered-banner
python3 -m http.server 8000 --directory web
```

Open this link (hard-reload with Cmd-Shift-R if it looks unchanged):
http://localhost:8000/#cohort=classification:Subtype%20A,Subtype%20B;purity:0.55..0.89;site:Site%2003

**On the home page**
- The banner reads **FILTERED VIEW · 20 of 500 samples**, with three items:
  classification, purity and site.
- Click the **×** on purity. Only purity goes; the count becomes 29, and the purity
  card's slider is back at full width.
- **Keyboard:** Tab to an item and press Enter. Focus moves to the item that took its
  place, so you can keep removing with Enter.

**On the CN page**
- Click **Copy number** in the sidebar. The same banner appears, plus a line:
  "Copy number counts 343 of 494 CNVkit-profiled samples. Change cohort →".
- Remove the site item here. The plot, the dropdown counts and the headline all
  update, and the URL changes.
- Click **Clear all**. The banner disappears, and the dropdown says 494 again. Press
  **Back** to get the cohort back.

**Narrow screen:** the items wrap, and the module line wraps under them.

Run the tests:

```bash
node --test web/shared/test/       # 41 tests (4 new)
```
```bash
node --test web/cn-portal/test/    # 37 tests, unchanged
```
```bash
node --test web/home/test/         # 5 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`web/shared/cohort.js`](../../web/shared/cohort.js) §12**: `filterParts` (new), and
   `describeFilter`, now just the parts joined.
2. **[`web/shared/cohort-banner.js`](../../web/shared/cohort-banner.js)** (new): the
   header diagram, then `renderCohortBanner` from top to bottom.
3. **[`web/shared/app.css`](../../web/shared/app.css) §5**: the banner's styles, now
   shared.
4. **[`web/home/main.js`](../../web/home/main.js) §3c**: the home page's call.
5. **[`web/cn-portal/js/main.js`](../../web/cn-portal/js/main.js) `renderCohort`**: the
   CN page's call, with `note` and `changeHref`.
6. **The two `index.html` files**: each old banner's markup and styles are replaced by
   an empty `<div id="cohort-banner" hidden>`.

---

## 3. Concepts worth understanding

**One component, many pages.** The banner's job is to stop anyone from reading a
filtered number as the whole study. That only works if it looks the **same everywhere**.
Two hand-made banners had already drifted apart:
- the home page said "Clear filter";
- the CN page said "Show all samples" and "Change".

Now there's one file to read and fix, and branch 9's module selections will appear in it
for free.

**Parts, not a sentence.** The old banner showed one string
("classification: A · site: Site 03"). To remove *one* part, the banner needs to know
which **field** each piece came from. So `filterParts` returns `{ key, text }` pairs:
× calls `clearField(filter, key)`, and `describeFilter` simply joins the texts. That's
the usual move when display text needs to become clickable: keep the data next to the
words.

**The page decides what a change means.** The banner calls `onChange(newFilter)`; it
doesn't touch the URL. The two pages store the cohort differently:
- the home page writes it straight into `#cohort=`;
- the CN page goes through its **store**, which also closes any open sample (it may not
  be in the new cohort) and keeps `caller=`, `chr=` and the rest.

The banner works on both because it doesn't know the difference. The filter cards
follow the same rule.

**Shared things go in shared CSS.** The banner's styles moved from the two pages into
`shared/app.css` §5. Each page keeps only what's its own. The browser check caught a
leftover of the old CN rule (`display: flex` on `.cohort-banner`), which was pushing
"Clear all" out of place. That's the risk with two styles for one thing.

**Testing found a missing case.** With no cohort in the URL, the CN page never reads
`cohort.json`, so its view has no `filter` at all, not even `{}`. The old banner returned
early before touching it. The new code passes `view.filtered ? view.filter : {}`, and the
component also treats a missing filter as none. Clear all → banner hidden, checked in
the browser.

---

## 4. Check your understanding

1. Why does `filterParts` return the field's `key` and not just the text?
2. Removing an item on the CN page also closes the open sample. Where is that decided:
   the banner, or the CN page? Why there?
3. Why is the count line (`role="status"`) a live region, while the item list isn't?
4. Where would a new module page get the banner from, and what would it pass as
   `note`?
5. After you press Enter on the last remaining item, where does keyboard focus go?
   (Hint: the banner hides.)

---

## 5. Small exercises (optional)

1. Show a tiny "filtered · 29" marker under **Cohort** in the sidebar
   (`shared/nav.js`), so the sidebar says it too. What does `setCohort` need to know?
2. Make the banner's items in the home page open the matching card when clicked,
   rather than only removing. Is that a good idea next to the ×?
3. Write a jsdom-free test of `renderCohortBanner`'s focus rule by pulling the
   "which slot gets focus" choice into a pure function.

---

## 6. Known limitations → later

- **Module selections aren't in it yet**; that's branch 9 (`web/cn-selection`). They'll
  arrive as more items in the same list.
- **No undo toast.** Removing a part is undone with Back, as for any other change, but
  nothing on screen says so.
- **The sidebar doesn't say "filtered".** The banner is on every page, so this is
  covered, but a sidebar marker would help once there are many modules.

---

## 7. Merge it

After `web/filter-cards`:

```bash
git switch main
```
```bash
git merge --no-ff web/filtered-banner
```

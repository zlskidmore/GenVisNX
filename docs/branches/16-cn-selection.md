# Branch review: `web/cn-selection`

> **What it changes:** a cohort can now be chosen **from a module**. On the CN page,
> zoom to a region, pick Gains, Losses or Both, and click **Use these samples**. The
> samples the panel lists become the cohort, on every page:
> - The **CN plot narrows** to them.
> - The **home page** shows what those samples are (classes, sites, purity…).
> - The **banner** lists the selection ("CNVkit gain in chr8:100.0–120.0 Mb ×"), next to
>   any field filters.
>
> The selection is stored as a **rule** in the URL, not a list of IDs:
> `cohort=classification:Subtype%20A;@cn:cnvkit,gain,chr8,100000000,120000000`
>
> Built on `web/filtered-banner`. Plan: [docs/plans/cohort-home.md](../plans/cohort-home.md)
> §10.4 (branch 9, the last of this plan).

---

## 1. Look at it (5 minutes)

```bash
git switch web/cn-selection
python3 -m http.server 8000 --directory web
```

Open this link (hard-reload with Cmd-Shift-R if it looks unchanged):
http://localhost:8000/cn-portal/#caller=cnvkit&chr=chr8&x=100.000-120.000&show=gain

**Make a selection on the CN page**
- Under the plot, the samples panel says **168/494 samples have a call in
  chr8:100.0–120.0 Mb**. Next to Both / Losses / Gains is **Use these samples**.
- Click it.
  - The banner appears: **FILTERED VIEW · 168 of 500 samples**, with a dashed item
    "CNVkit gain in chr8:100.0–120.0 Mb ×".
  - The plot recomputes for those 168 samples. 8q gain is now about 96%. The rest of
    the genome shows what *else* these samples tend to have.
  - The button now reads **✓ In the cohort** and can't be clicked twice.

**See who they are**
- Click **Cohort** in the sidebar. The tiles say 168 samples from 163 subjects.
- Open the **classification** card: **Subtype A 119 / 201**, Subtype C 27 / 153,
  Subtype B 22 / 146. So the 8q gain is mostly a Subtype A event, which is what the demo
  planted (guide 08, §3).
- Click **Subtype A**. The banner now has both items, and the cohort is 119 samples.
- Click the selection's **×**: you're back to all 201 Subtype A samples, and the field
  stays.
- **Back** undoes each step, as always.

Run the tests:

```bash
node --test web/shared/test/       # 47 tests (6 new)
```
```bash
node --test web/cn-portal/test/    # 45 tests (8 new, in selection.test.mjs)
```
```bash
node --test web/home/test/         # 5 tests, unchanged
```

---

## 2. Read the code in this order

1. **[`web/shared/cohort.js`](../../web/shared/cohort.js) §13**: rules as text, and
   `RULE_ROWS`. Then the two small changes in §7: `rowPasses` and `isFiltered`.
2. **[`web/shared/selections.js`](../../web/shared/selections.js)** (new):
   - the registry;
   - `evaluateRules`, `rowsAllowedByRules`;
   - `resolveCohortText`, the one entry point.
3. **[`web/cn-portal/js/selection.js`](../../web/cn-portal/js/selection.js)** (new): the
   CN evaluator. §1 is pure; §3 is what the registry calls.
4. **[`web/cn-portal/test/selection.test.mjs`](../../web/cn-portal/test/selection.test.mjs)**:
   §2 is the guarantee that matters (see below).
5. **[`web/shared/cohort-banner.js`](../../web/shared/cohort-banner.js)**: `items`, now
   fields plus rules.
6. **The pages:**
   - [`web/home/main.js`](../../web/home/main.js): `setFilter` and the async `draw`
     with its "ticket".
   - [`web/cn-portal/js/cohort-view.js`](../../web/cn-portal/js/cohort-view.js):
     `buildView` §b.
   - [`web/cn-portal/js/main.js`](../../web/cn-portal/js/main.js): search for
     `useManifest`, `renderCohort`, and "Use these samples".

---

## 3. Concepts worth understanding

**A rule, not a list.** "Use these samples" could have written 168 sample IDs into the
URL. It writes the **question** instead: who has a CNVkit gain in chr8:100–120 Mb?
- The link stays short, and the banner can say what you did, in words.
- It reads as a filter, like `classification:Subtype A`.
- On new data (more samples, a re-run caller), the same link asks the same question.

It's the difference between saving `dt[sample_id %in% c(...)]` and saving
`dt[has_8q_gain == TRUE]`.

**The module answers its own questions.** Only the CN code knows what "a counted gain
in a window" means. So each module that can make selections provides an **evaluator**,
`evaluateRule(args) → { label, samples }`, and `shared/selections.js` keeps a registry
from module id to evaluator file.
- A page loads an evaluator **only when the URL holds one of its rules**, so the home
  page doesn't download CN code to show a plain cohort.
- A future mutations module adds one line to the registry and its own `selection.js`.
  Nothing else changes: not the banner, not the cards, not the home page.

**One answer to "who has a call here?"** The evaluator doesn't re-implement the samples
panel's logic. It calls the same function, `membersInWindow`. The key test checks, on
the demo data and for all three directions, that the rule's samples **equal** the
panel's list. That's the same "compute it twice, require equality" idea as the
recurrence check in guide 11, made unnecessary by computing it once.

**How rules reach every count: `RULE_ROWS`.** Once evaluated, the rules allow some rows
of `cohort.json`. That set rides on the filter object under a **Symbol** key:

```js
filter = { classification: ["Subtype A"], [RULE_ROWS]: Set {3, 17, …} }
```

`rowPasses` checks it first and never skips it. Because of that, `rowsMatching`, the
card counts, the histogram and the CN view all honour selections **with no new
arguments anywhere**. A Symbol key doesn't show up in `Object.keys` or
`Object.entries`, so `filterToText` and `filterParts`, which loop over fields, can't
mistake it for a field. `{ ...filter }` still copies it, so when a card makes a new
filter, the selection comes along. The rules' **text** is kept separately and rejoined
when the URL is written (`joinCohortText`).

**Selections never get "skipped" by a card.** A card's counts skip **its own** field, so
you can see what ticking another value would add. A selection isn't a card, so it's
always applied. With the 8q selection on, the classification card shows each class
*among the 8q-gain samples*. That's exactly the "what are these samples?" question.

**Async drawing needs a ticket.** Evaluating a rule may load a calls file, so the home
page's `draw` now waits. If you click twice quickly, the first draw could finish
**after** the second and paint stale numbers. Each draw takes a number. Only the latest
draw may touch the page; older ones stop when they find a newer ticket.

**Deviation from the plan.** §10.4 said `cohort.json` would record each module's
manifest path, so an evaluator could find its data from any page. It isn't needed yet:
- the CN evaluator finds the demo data next to itself (`import.meta.url`);
- the CN page hands it the manifest it already loaded (`useManifest`), so a rule is
  checked against the data on screen, even with `?data=`.

When a real study selector arrives, `cohort.json` should name each module's data, and
`currentManifest()` is the one place to change.

---

## 4. Check your understanding

1. Why is "Use these samples" disabled after you click it, and what makes it
   re-enable? (Try zooming out a little.)
2. With the 8q selection on, the CN plot's gain at 8q is about 96%, not 100%. Why not
   100%? (Hint: the window is 20 Mb wide; the plot shows each position.)
3. What would break if `RULE_ROWS` were an ordinary string key like `"_rules"`? Name two
   functions.
4. A link has `@mut:TP53`. There's no mutations module yet. What happens to it, and
   where is that decided?
5. Why does the CN page call `useManifest(manifest)` rather than letting the evaluator
   load its own?

---

## 5. Small exercises (optional)

1. Make two selections (8q gain, then go to chr17 and select losses). What does the
   cohort mean now: AND or OR? Where is that decided?
2. Show the number of samples each selection picked in its banner item ("CNVkit gain in
   chr8:… · 168"). Which object already has that number?
3. Write the evaluator for an imaginary module in five lines: `@demo:even` keeps samples
   whose number is even. Register it and try `#cohort=@demo:even` on the home page.

---

## 6. Known limitations → later

- **Selections are AND-ed** with each other and with fields. "8q gain OR 17p loss"
  would need a way to group rules.
- **A selection fixes its caller.** "Gain in either caller" isn't expressible yet.
- **No "remember my cohort" between visits.** The URL is the memory; bookmark it.
  `localStorage` could come later if wanted.
- **Evaluating a rule loads that chromosome's calls** (cached). Fine for the demo; real
  callsets might want the engine to index calls by region.

---

## 7. Merge it

After `web/filtered-banner`:

```bash
git switch main
```
```bash
git merge --no-ff web/cn-selection
```

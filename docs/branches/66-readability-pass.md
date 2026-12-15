# Branch review: `web/readability-pass`

> **What it does:** a tidying pass over the front end (`web/`) and the engine (`engine/genvisnx/`). It
> doesn't change what any page shows or any file the engine writes. Long functions that were hard to read
> are split into named steps, a few unclear names are changed, and comments are added where the code
> didn't say why. It also adds **`docs/redundancy-report.md`**, a list of the helpers that are written more
> than once across modules. **The low-risk ones are merged** (one copy each, in `web/shared/` or
> `engine/genvisnx/files.py`); the rest are flagged for you to decide.

## 1. Try it

Nothing should look different, and that is the point. Check on `?study=demo`:

1. **Cohort** page: open the **Mutated genes** card, type `TP53`, click a class chip and the
   **Truncating** shortcut. The button and the count work as before.
2. **Structural variants**: click a chord, then a curve. The panel's facts list and its **Samples** table
   (most variant reads first) are as before.
3. **Clonal architecture**: pick a subject, click a gene bar. The gene list (subject names as buttons)
   and the note under the CCF scatter are as before.
4. **Copy number**: open a chromosome and drag the window. The samples list redraws as before.
5. **Oncoprint**, **Mutation network**, **Mutation landscape**: each loads and keeps its settings in the
   address bar (they now read them through `shared/page-hash.js`).

One small visible change: the SV panel's **Select these N samples** buttons and the network's
"N samples" now write 1,234 with a comma, like every other page.

Then run the tests:

```bash
node --test web/
```

```bash
cd engine && uv run pytest -q tests/
```

Web: 296 pass (290 as before, plus 6 new ones for the shared helpers). Engine: 186 pass. The same 20 failures and 10 errors were there before the
branch, all in the step-by-step exercise files (`test_csq`, `test_variants`, `test_vcf_extract`,
`test_vcf_header`, `test_cli`), whose functions still raise `NotImplementedError` (§6).

## 2. Reading order

| # | File | What changed |
|---|---|---|
| 1 | `docs/redundancy-report.md` | **Start here.** 20 front-end and 7 engine entries; each has where, what differs, a suggested home, and a risk |
| 2 | `engine/genvisnx/mut_bundle.py` §5 | `write_bundle` (113 lines) → four steps: `read_all_vcfs` (+ `vcf_columns`, `write_scratch_line`), `write_chromosomes`, `write_landscape` |
| 3 | `engine/genvisnx/sv_bundle.py` `read_events` | A key to the VCF's column numbers; the last step labelled |
| 4 | `web/home/gene-card.js` §3 | `renderGeneCard` (160 lines) → `cardHeader`, `genesControls`, `classChips`; `same` → `sameClasses` |
| 5 | `web/sv/js/sv-panel.js` §2b | `renderSvPanel` → `factsList` and `carrierTable`; the carriers' sort says what it sorts by |
| 6 | `web/clonal/js/gene-panel.js` §2b | `COLUMNS`, `subjectCell`, `mutationRow` |
| 7 | `web/clonal/js/subject-section.js` (end) | `scatterNote`: the note under the CCF scatter, one sentence per case |
| 8 | `web/mutation/js/lollipop-data.js` §3d | The totals: `up` / `down`, `countVariants`, the tie-break for `top` |
| 9 | small ones | `pct` → `percentOf` (lollipop, SV headline); the CN samples list's redraw key; the landscape's view helpers put in reading order |
| 10 | `web/shared/` new and grown | **The merges.** `dom.js` (`plural`, `capital`), `files.js` (`readText`), `page-hash.js` (moved from `mutation/js/`), `pins.js` (`pinnedDescriber`), `genome-names.js` (`shortName`, `isUnnamed`), `stats.js` (`quantile`, `clamp01`), and `test/helpers.test.mjs` |
| 11 | `engine/genvisnx/files.py` | `open_text` and `write_json`, used by the CN, mutation, SV and clonal tools |

Every commit is one module, so you can read them one at a time: `git log --oneline main..web/readability-pass`.

## 3. Concepts

**Refactoring means the same output and better code.** Every change here is the kind R people do when
a script grows: pull a block out into a named function, give it arguments instead of reaching into the
enclosing scope, and name the intermediate results. The test for "behaviour unchanged" is the test suite,
plus one direct check for the engine: the demo mutation bundle was built with the old and the new
`mut_bundle.py`, and `diff -r` found the two folders **byte-identical**.

**Split by "what it builds", not by length.** `renderGeneCard` still owns the state and the redraw
(`changed`, `renderResult`). Only the parts that *just build elements* moved out. They take what they
need as arguments and return elements, so you can read each without the rest. The same goes for
`factsList` and `carrierTable` in the SV panel. In R terms, these are now helpers that return a value
instead of code that changes things in the enclosing environment.

**A name should say what you get back.** `pct(k)` in the lollipop and SV headlines returned `37`, not
`"37%"` (the sentence adds the `%`). Elsewhere `pct` returns text. So these two are now `percentOf(k)`.
Small, but it's the kind of mismatch that causes "37%%".

**One trap worth knowing (JS).** A redraw key in the CN portal was a template string:
`` `${a}|${b}|…` ``. Writing it as an array, `[a, b, …].join("|")`, reads better, **but `join` turns
`null` into `""`** while the template writes `"null"`. So the new code is `[…].map(String).join("|")`,
which gives exactly the old key.

**Merge the safe copies, flag the rest.** Merging copies is a different kind of change from tidying: it
changes imports across modules, and some copies differ on purpose (SV's `normalizeChrom` returns `null`
for contigs it can't draw, while the gene model's never does). So the report came first, and only the
entries marked low risk were merged, each in its own commit: same body (or a difference that doesn't
matter), a straight swap. In R terms, these moved from being pasted at the top of each script to one
`R/utils.R` that every script `source()`s. The rest stay open in the report.

**Moving a function without breaking its importers.** Two helpers had other files importing them from
their old home: `quantile` (the clonal tests import it from `ccf-data.js`) and `shortName` (three SV
files import it from `sv/js/genome.js`). Both old homes now **pass it on**
(`export { quantile };`, `export { shortName } from "…"`), so those imports keep working. It's like
`@importFrom` plus `export()` in an R package's NAMESPACE.

**Keeping each tool's files exactly as they were.** The clonal tool wrote JSON with a final newline
and with letters such as "é" as themselves; the others didn't. Rather than pick one style and change
some files, `write_json` takes `ensure_ascii=` and `end=`, and the clonal tool passes its own. Every
tool's output was built from the demo and unit data before and after, and `diff -r` found them the same.

## 4. Check your understanding

1. Why does `classChips` take an `onChange` function, instead of calling `changed()` itself?
2. `write_bundle` used to write `landscape.bin` *after* the temporary folder was closed. Is that still
   true? Why does it matter? (Hint: what's in the scratch folder, and what's in `positions`?)
3. In the redundancy report, why is entry 18 (`clampView`) marked "leave"?
4. Two of the clonal scatter's motion checks are `reducedMotion() || document.hidden`. Why is
   `document.hidden` added at the call, not inside the shared `reducedMotion()`?

## 5. Exercises (optional)

- Do report entry 12 (`leaveOutHyper`): it's one line in two files. Move it to `shared/page-hash.js`?
  Or is one line not worth an import? Decide, and write down why.
- Do entry E4 (`read_files`): move the shared part into `cn_manifest.py` and keep each tool's caller
  rule at the call. Run the engine tests, then rebuild the demo bundles and `diff -r` them against
  the old ones, as this branch did.

## 6. Known limitations

- **Not every file was changed.** Most of the code already had the house-style banners and step
  comments, so only the long functions with few comments were changed. `web/shared/` only changed
  to take in the merged helpers.
- **The medium-risk copies are still there**, e.g. the cohort plumbing repeated on the Clonal,
  Mutation and SV pages (report entry 9). Merging them changes text on the page or load paths, so
  they're for another branch.
- **The big page factories stay long.** `createCircos`, `createRecurrencePlot`, `createCcfScatter` and
  the CN portal's `main()` are hundreds of lines each, because they're closures that hold one plot's
  state. Splitting them would be a redesign (report entry 19), not tidying.
- **The engine exercise tests still fail**, as before: `test_csq` (9 failed, 4 errors), `test_variants`
  (6 errors), `test_vcf_extract` (8), `test_vcf_header` (2), `test_cli` (1). They test the
  step-by-step functions in `csq.py`, `variants.py`, `vcf_extract.py`, `vcf_header.py`, which raise
  `NotImplementedError` until you write them.

## 7. Merge

```bash
git switch main
git merge --no-ff web/readability-pass
```

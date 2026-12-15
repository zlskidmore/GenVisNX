# Redundancy report: helpers written more than once

*Written during the readability pass (branch `web/readability-pass`,
guide 66). Each entry is a decision for you: merge it, or leave it and
note why.*

**Status.** The low-risk entries are now **merged** on the same branch
(marked **✓ merged** below, with where the single copy lives): 1, 3, 4,
6, 8 (`hashParam` and the move of `page-hash.js`), 10, 13 (`shortName`
only), 14, 15, 16, E1 and E5. Everything else is still open. The file
and line numbers in an entry describe the copies as they were *before*
the merge.

How the list was made: every `function name` and `const name = (…) =>`
in `web/**` (not tests, not data) was listed, and every name used in more
than one file was read by hand; the same was done for `def name` in
`engine/genvisnx/`. Then a second sweep looked for the same *body* under
different names (`pct` / `percent`, `readText` / `fetchJson`, …). Names
that only clash by accident (`draw`, `update`, `render`, `x`, `y`,
`mid`, …) are left out: they are local closures that do different things.

In R terms: this is the list of functions you'd move out of each
script's top and into one `R/utils.R` that every script `source()`s.

Each entry gives:

- **Where**: the copies, as `file:line`.
- **Differs**: what isn't the same between them, if anything.
- **Home**: where a single copy could live.
- **Risk**: what could break if they were merged.

Risk is **low** (identical bodies, a straight swap), **medium** (small
differences that change some output, or tests to move) or **high** (the
copies disagree on purpose, or merging pulls one module into another's
code).

---

## Front end (`web/`)

### 1. Plural with a count: `plural(n, word)`  · risk **low** · **✓ merged** into `web/shared/dom.js`

| Where | Body |
| --- | --- |
| `web/clonal/js/main.js:97` | `${formatCount(n)} ${word}${n === 1 ? "" : "s"}` |
| `web/clonal/js/subject-section.js:36` | same |
| `web/mutation-landscape/js/main.js:189` | same |
| `web/shared/cohort-banner.js:63` | same, but a local inside `ruleCountText` |
| `web/sv/js/main.js:354` | same, local inside `renderText` |
| `web/sv/js/sv-panel.js:261` | **no `formatCount`**: `${n} ${word}…` |
| `web/mutation-network/js/main.js:82` | `samplesWord(n)`: plural fixed to "sample", no `formatCount` |

Many more spots write `${n === 1 ? "" : "s"}` inline (e.g.
`web/mutation/js/lollipop-section.js`, the oncoprint headline).

- **Differs**: two copies leave out `formatCount`, so 1234 shows as
  "1234 samples" there and "1,234 samples" everywhere else.
- **Home**: `web/shared/dom.js`, next to `formatCount`
  (`export const plural = …`).
- **Risk**: low. The sv-panel and network copies would start writing
  "1,234": a (welcome) visible change, so say so in that commit.

### 2. Percent text: `pct` / `percent`  · risk **medium**

| Where | Input | Missing value |
| --- | --- | --- |
| `web/cn-portal/js/format.js:42` `pct(fraction)` | a fraction 0–1 | not finite → "–" |
| `web/clonal/js/clone-panel.js:38` `pct(v)` | fraction | `NaN` → "–" |
| `web/clonal/js/subject-section.js:38` `pct(v)` | fraction | `null`/`undefined` → "–" |
| `web/clonal/js/main.js:98` `percent(part, whole)` | a count and a total | whole 0 → "–" |
| `web/mutation-network/js/network-plot.js:331` `percent(n)` | count, total `nSamples` | whole 0 → divides by 1 (0%) |
| `web/mutation/js/lollipop-section.js:371` `percentOf(k)` | count of `n` | **returns a number**, no "%" |
| `web/sv/js/main.js:353` `percentOf(k)` | count of `n` | **returns a number**, no "%" |

- **Differs**: two shapes (fraction vs part-of-whole), three ideas of
  "missing" (`NaN`, `null`, a zero total), and the mutation/SV copies
  return a bare number that the sentence appends "%" to. (This pass
  renamed those two from `pct` to `percentOf`, so the name no longer
  suggests text.)
- **Home**: `web/shared/format.js` (new), or promote
  `web/cn-portal/js/format.js`, which already has tests. Two exports:
  `pct(fraction)` treating any non-finite or null as "–", and
  `pctOf(part, whole)` = `pct(whole ? part / whole : NaN)`.
- **Risk**: medium. `Number.isFinite(null)` is false, so cn's `pct` already
  covers the clonal `null` case, but the network copy writes "0%" where
  the others would write "–", and the mutation/SV sentences would need
  their "%" removed at each use. Check every headline after.

### 3. Capitalise the first letter: `capital(text)`  · risk **low** · **✓ merged** into `web/shared/dom.js`

- **Where**: `web/clonal/js/subject-section.js:37` `capital`, and
  `web/cn-portal/js/recurrence-plot.js:593` `cap` (a local inside the
  idle readout). Same body.
- **Home**: `web/shared/dom.js`.
- **Risk**: low.

### 4. Reduced-motion check  · risk **low** · **✓ merged**: clonal now calls `reducedMotion()`

| Where |
| --- |
| `web/shared/dom.js:55` `reducedMotion()`: **the shared one already exists** |
| `web/clonal/js/ccf-scatter.js:226`, `:393`, `:417`: inline `window.matchMedia?.(…)` |
| `web/clonal/js/subject-section.js:48`: inline |

- **Differs**: nothing; two of the inline copies also check
  `document.hidden` (a hidden tab skips the animation), which should
  stay at the call: `reducedMotion() || document.hidden`.
- **Home**: `web/shared/dom.js` (already there). Clonal just doesn't
  import it.
- **Risk**: low. A straight swap.

### 5. Colour probes (read a CSS colour by making a throwaway element)  · risk **medium**

- **Where**: `web/clonal/js/ccf-scatter.js:100–109` (makes a `<span
  class="clone-i">`, reads `--clone`; then `.muted`, reads `color`);
  `web/cn-portal/js/log2-panel.js:296` (reads custom properties straight
  off the container with `getComputedStyle(container)`).
- **Differs**: clonal needs a class on a child to resolve per-clone
  colours; cn-portal reads variables already on the container.
- **Home**: `web/shared/dom.js`:
  `cssValue(container, { className, property })` that adds a hidden
  span, reads, and removes it.
- **Risk**: medium. Both are needed because canvas can't use CSS
  variables; a theme switch (light/dark) must re-run the probe, so the
  merged helper must stay a function called at draw time, not a constant.

### 6. Reading a possibly gzipped file: `readText(blobOrResponse, name)`  · risk **low** · **✓ merged** into `web/shared/files.js`

- **Where**: `web/mutation/js/mutation-source.js:46` and
  `web/sv/js/sv-source.js:45`.
- **Differs**: nothing (the SV one is exported, the mutation one isn't).
- **Home**: `web/shared/files.js` (new), with `fetchOk` (entry 7).
- **Risk**: low.

### 7. Fetch that fails with a clear message: `fetchOk` / `fetchJson` / inline  · risk **medium**

| Where | 404 handling |
| --- | --- |
| `web/mutation/js/mutation-source.js:53` `fetchOk(url)` | throws |
| `web/mutation/js/mutation-source.js:127` `loadMutManifest` (inline) | 404 → null |
| `web/cn-portal/js/data.js:35` `fetchJson(url, { optional })` | `optional` → null, else throws |
| `web/sv/js/sv-source.js:71` `loadPrepared` | any non-ok → null; sends `X-Optional` header |
| `web/clonal/js/main.js:113–123` | manifest throws a long message; the two data files **don't check `ok`** |
| `web/clonal/js/subject-section.js:189` | `fetchOrThrow`, a local (named in this pass); throws |
| `web/sv/js/main.js:199`, `web/sv/js/breakpoint-genes.js:201`, `web/mutation/js/lollipop-section.js:205` | `r.ok ? r.json() : null` |
| `web/shared/cohort.js:60` `loadCohort` | throws |

- **Differs**: whether a 404 is an error or "not built"; only SV sends
  `X-Optional` (which keeps `serve.py` quiet about the 404); clonal's
  `mutations.json` / `trees.json` fetch would give a confusing JSON
  error rather than "Couldn't load …" if missing.
- **Home**: `web/shared/files.js`: cn-portal's `fetchJson(url, { optional })`,
  sending `X-Optional` when optional.
- **Risk**: medium. Error messages shown on the page would change
  wording; the clonal "how to build it" message must be kept by the
  caller.

### 8. One setting from the address: `hashParam(key)`  · risk **low** · **✓ merged**: `web/shared/page-hash.js` (moved), SV imports it; `setHash` kept

- **Where**: `web/mutation/js/page-hash.js:15` (exported, and already
  imported by `mutation-network`, `mutation-landscape` and `clonal`);
  `web/sv/js/main.js:123` (a private copy).
- **Differs**: nothing.
- **Home**: move `page-hash.js` to `web/shared/page-hash.js`: three other
  modules reach into `../../mutation/js/` for it today, which ties them
  to the mutation folder.
- **Risk**: low for `hashParam`. SV's `setHash` (`web/sv/js/main.js:154`)
  is **not** the same as `setHashParams`: it enforces "chromosome and pair
  can't both be on" and drops `win` on a new chromosome. Keep it, but it
  could be built on top of `changedHash`.

### 9. Cohort plumbing on each module page  · risk **medium**

The same five helpers appear in clonal, mutation and SV:

| Helper | clonal `main.js` | mutation `mutation-page.js` | SV `main.js` |
| --- | --- | --- | --- |
| `cohortSamples(moduleSamples, cohortText)` | :137 | :62 | :215 |
| `changeCohort(view, nextFilter, ruleTexts)` | :236 | :137 | :299 |
| `homeHref(view)` | :240 | :142 | :304 |
| `renderStrip(view)` | :246 | :152 | :311 |
| `renderBanner(view, n)` | :260 | :167 | :326 |

cn-portal has its own `renderStrip` (`web/cn-portal/js/main.js:592`), which
differs (it works from the caller's coverage column and the store).

- **Differs**: `cohortSamples` in clonal returns `{ keep, view }`, the
  others `{ samples, view }`; the console label ("Clonal:", "Mutations:",
  "SVs:"); SV's `changeCohort` goes through its own `setHash` (to keep
  `chrom`/`pair` rules); `renderBanner` differs only in its `note` text
  and which element it draws in; `homeHref` and `renderStrip` are identical.
- **Home**: `web/shared/module-cohort.js` (new):
  `cohortView(moduleSamples, cohortText, label)`, `homeHref(view)`,
  `renderStrip(container, view, onChange)`, and
  `renderModuleBanner(container, view, note)`.
- **Risk**: medium. This is the most code saved, but it touches three
  pages' load paths; `cohortSamples` would need one return shape. Do it
  as its own branch, and check each page with and without a filter.

### 10. Pinned-field description of a sample: `describerFor(view)`  · risk **low** · **✓ merged** as `pinnedDescriber` in `web/shared/pins.js`

- **Where**: `web/mutation/js/lollipop-section.js:358`, `web/sv/js/main.js:639`.
- **Differs**: nothing.
- **Home**: `web/shared/pins.js` (it's about pinned fields) or the
  `module-cohort.js` of entry 9.
- **Risk**: low.

### 11. Gene count from the address: `genesFromHash()`  · risk **low**

- **Where**: `web/mutation/js/main.js:52`, `web/mutation-network/js/main.js:60`.
- **Differs**: each reads its own module's `GENE_CHOICES` and
  `DEFAULT_GENES`, which may differ.
- **Home**: a factory in `page-hash.js`:
  `choiceFromHash(key, choices, fallback)`.
- **Risk**: low, as long as each page passes its own list.

### 12. "Leave out hypermutators" from the address: `leaveOutHyper()`  · risk **low**

- **Where**: `web/mutation-landscape/js/main.js:68`, `web/mutation-network/js/main.js:76`.
- **Differs**: nothing.
- **Home**: `page-hash.js`, or keep: it's one line.
- **Risk**: low.

### 13. Chromosome names: `shortName`, `normalizeChrom`  · risk **medium** · `shortName` **✓ merged** into `web/shared/genome-names.js`; `normalizeChrom` open

| Where | What |
| --- | --- |
| `web/sv/js/genome.js:55` `shortName` (exported) | `chrom.replace(/^chr/, "")` |
| `web/cn-portal/js/recurrence-plot.js:83` | same, private |
| `web/mutation-landscape/js/landscape-plot.js:43` | same, private |
| `web/cn-portal/js/chrom-track.js:482` | inline in a template |
| `web/mutation/js/gene-model.js:52` `normalizeChrom` | adds "chr" if missing; never null |
| `web/sv/js/genome.js:48` `normalizeChrom` | case-blind, `x`→`X`, **null if not chr1–22/X/Y** |

- **Differs**: the two `normalizeChrom`s disagree on purpose: SV must drop
  contigs it can't place on the circle, the gene model keeps any name.
- **Home**: `web/shared/chrom.js`: `shortName`, plus `normalizeChrom`
  (the SV one) and a `withChrPrefix` (the gene-model one), under
  different names so the difference is visible.
- **Risk**: medium for `normalizeChrom` (same name, different results);
  low for `shortName`.

### 14. Unnamed genes: `isUnnamed(name)`  · risk **low** · **✓ merged** into `web/shared/genome-names.js`

- **Where**: `web/cn-portal/js/chrom-track.js:74` (`/^ENSG\d/`),
  `web/sv/js/sv-gene-track.js:52` (`startsWith("ENSG")`).
- **Differs**: the regex wants a digit after "ENSG"; in practice the same.
- **Home**: `web/shared/genes.js` (new) or `bands.js`'s neighbour.
- **Risk**: low.

### 15. Quantile, R's type 7: `quantile`  · risk **low** · **✓ merged** into `web/shared/stats.js`

- **Where**: `web/clonal/js/ccf-data.js:218` (exported, tested),
  `web/mutation-network/js/network-data.js:153` (local, inside `farOutliers`).
- **Differs**: the clonal one returns `NaN` for an empty list; the network
  one would read `undefined`. Same formula otherwise.
- **Home**: `web/shared/stats.js` (new), or just import clonal's (but a
  shared home avoids network → clonal imports).
- **Risk**: low.

### 16. Small maths: `lerp`, `clamp01`  · risk **low** · **✓ merged**: `clamp01` in `web/shared/stats.js`, `lerp` exported by `circos-geometry.js`

- `lerp`: `web/sv/js/circos-geometry.js:49` and `web/sv/js/circos-plot.js:115`
  (same body; the geometry one isn't exported).
- `clamp01`: `web/cn-portal/js/recurrence-plot.js:84` and
  `web/mutation-landscape/js/landscape-plot.js:42`.
- **Home**: export `lerp` from `circos-geometry.js`; `clamp01` in
  `web/shared/stats.js` with `quantile`.
- **Risk**: low.

### 17. Base pairs as text: `sizeText`, `mb`  · risk **medium**

- `web/cn-portal/js/size-filter.js:41` `sizeText(bp)` → always "Mb" ("0.25 Mb").
- `web/mutation-landscape/js/landscape-data.js:46` `sizeText(bp)` → "kb" under 1 Mb.
- `web/cn-portal/js/format.js:27` `mb(bp, digits)`, fixed decimals.
- SV's tick formatter `tickFormat` (`web/sv/js/circos-plot.js`) is a fourth style.
- **Differs**: the units on purpose (the CN filter is typed in Mb).
- **Home**: `web/shared/format.js` with `pct`; give the two different
  names (`mbText`, `sizeText`).
- **Risk**: medium: the same name gives different text today.

### 18. View clamping: `clampView` / `clampWindow`  · risk **high**

- `web/mutation/js/gene-model.js:242` (returns null for "everything"),
  `web/sv/js/circos-geometry.js:257` (always returns a window),
  `web/cn-portal/js/track-layout.js:114` `clampWindow`.
- **Differs**: return contract and minimum widths; each is tested.
- **Risk**: high for little gain. Suggest **leave**.

### 19. The pointer readout pattern in cn-portal  · risk **high** (leave)

`showGuide`, `placeGuide`, `drawWindow`, `toPx`, `hideHover`,
`showIdleReadout`, `onPointerMove`, `setData` each appear in three to five
of `chrom-track.js`, `log2-panel.js`, `samples-panel.js`, `recurrence-plot.js`
(and `landscape-plot.js`). They have the same **shape** but each works on
its own scale and layers, so they are a pattern, not copies. A shared
"track" base would be a redesign, not a merge. Suggest **leave**, and keep
the names the same so the files read alike.

### 20. Each module's `evaluateRule(args)`  · not a duplicate

`web/cn-portal/js/selection.js:125`, `web/mutation/js/selection.js:269`,
`web/sv/js/selection.js:168` share a name **on purpose**: it's the contract
`web/shared/selections.js` calls. Listed only so no one merges them.

---

## Engine (`engine/genvisnx/`)

### E1. Open a VCF that may be gzipped: `open_text(path)`  · risk **low** · **✓ merged** into `engine/genvisnx/files.py`

- **Where**: `cn_dragen.py:89`, `mut_bundle.py:139` (identical);
  `sv_bundle.py` imports the mutation one.
- **Home**: a new `genvisnx/files.py` (or `vcf_text.py`).
- **Risk**: low. `sv_bundle` importing from `mut_bundle` would become an
  import from a neutral module, which reads better.

### E2. INFO column → dict: `info_fields` vs `parse_info`  · risk **medium**

- `cn_dragen.py:112` `info_fields`: a flag ("HET") becomes `""`.
- `sv_bundle.py:91` `parse_info`: a flag becomes `True`.
- **Differs**: the flag value. SV's `parse_ci` relies on `True`
  (`text is True`); the DRAGEN reader only reads keyed values (`END`, …),
  so it doesn't care.
- **Home**: `files.py` / `vcf_text.py`, with a `flag=` argument.
- **Risk**: medium: the flag value must stay what each caller expects.

### E3. A VCF number: `number(...)`  · risk **medium**

- `cn_dragen.py:99` `number(text, kind, where)`: treats "NA", "NaN" as
  missing; **raises** on junk, naming the file and line.
- `sv_bundle.py:143` `number(text)`: takes the first of "a,b"; returns
  `None` on junk; returns int when whole.
- **Differs**: strict vs forgiving, on purpose (DRAGEN CN must be a
  number; SV's SVLEN/QUAL may be odd).
- **Home**: could share the `MISSING` set only.
- **Risk**: medium. Suggest keeping both, renaming one (`loose_number`).

### E4. Manifest → VCF files: `read_files(manifest_path)`  · risk **low–medium**

- `mut_bundle.py:272`, `sv_bundle.py:286`.
- **Differs**: mutation **skips** rows of other callers; SV **raises** on
  an unknown caller. The "file not found" checks and row building are
  identical.
- **Home**: `cn_manifest.py` (it already holds `read_manifest`):
  `manifest_files(path, accept_caller)` returning the same dicts.
- **Risk**: low for the shared part; keep the caller rule at each call.

### E5. Compact JSON writing  · risk **low** · **✓ merged** as `write_json` in `engine/genvisnx/files.py` (byte-identical output)

- `cn_bundle.py:65` `write_json` (no spaces); inline
  `json.dumps(…, separators=(",", ":"))` in `sv_bundle.py:362`,
  `mut_bundle.py:361`, `:373`, `clonal_bundle.py:469`, `:486`.
- **Differs**: clonal adds `ensure_ascii=False` and a trailing newline.
- **Home**: `files.py`: `write_json(path, data)` with
  `ensure_ascii=False` and `"\n"`.
- **Risk**: low: the files change by a final newline (and non-ASCII
  names written as themselves); the web reads them the same.

### E6. VCF header → sample columns: `read_columns` vs `read_header`  · risk **medium**

- `sv_bundle.py:315` `read_columns` returns the header shape
  `choose_column` (from `mut_bundle.py:171`) expects; `mut_bundle.read_header`
  does that plus CSQ fields, tumour name and genome-length checks.
- **Differs**: SV doesn't check contig lengths (the wrong genome build
  would go unnoticed for SVs).
- **Home**: `vcf_text.py`: `read_header(lines, path, need_csq=False)`.
- **Risk**: medium: SV would start rejecting VCFs from another build,
  which is probably right but a behaviour change.

### E7. VEP allele rule: `vep_alleles` vs `to_vep_allele`  · not now

- `mut_bundle.py:96` `vep_alleles` (working, all ALTs at once) and
  `csq.py:43` `to_vep_allele` (an **exercise stub**, one ALT).
- The rules differ: the working one drops the base only if *every* ALT
  shares it (VEP's real rule); the exercise drops it per ALT when the
  lengths differ.
- **Risk**: leave until the exercise is done; then compare its answers
  with `vep_alleles` in a test.

---

## Suggested order, if you merge

1. ~~Low risk, one commit each: 1 (`plural`), 4 (`reducedMotion`),
   6 (`readText`), 8 (move `page-hash.js` to `shared/`), 10, 14, 15–16, E1, E5.~~
   **Done** (with 3 and `shortName` from 13).
2. Then the ones that change text: 2 (`pct`), 7 (`fetchJson`), 13, 17, E2–E4.
3. Its own branch: 9 (module cohort plumbing), E6.
4. Leave: 18, 19, 20, E3's strictness.

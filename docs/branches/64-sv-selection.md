# Branch review: `web/sv-selection`

> **What it adds:** click a structural variant, then **Select these N samples** or **Select their N
> subjects**. Those people become the cohort on every page (Cohort, Copy number, Oncoprint, Mutation
> network and landscape, Clonal), and the "Filtered view" banner says so: "SV t(9;22): chr9:… · chr22:…
> · 8 samples ×". Plan: `docs/plans/sv-selection.md`. Built on `web/clonal-scatter` (guide 63), so the
> Clonal page is there to follow the selection; none of its files change.

## 1. Try it

Open `sv/?study=demo`:

1. Click a chr9–chr22 chord on the circle. The two chromosomes unroll; click the thickest curve
   (**BCR–ABL1**, 8 samples). The side panel now has two buttons under "8 of 140 samples".
2. Press **Select their 8 subjects**. The banner appears: **10 of 500 samples**, because two of those
   people gave a second sample that doesn't carry the translocation (or isn't in the SV VCF). The
   button turns into "✓ Their subjects are in the cohort".
3. Use the sidebar to visit **Cohort**, **Copy number**, **Oncoprint** and **Clonal architecture**. Each
   shows the same banner and counts only those people.
4. Back on the SV page, press **Select these 8 samples** too: two chips now, ANDed, so 8 samples are left.
   The × on a chip removes just that one; **Clear all** removes everything.
5. Type `3` in **Split reads ≥**, click a curve and select its samples. The chip says "(split reads ≥ 3)",
   and it picks exactly the carriers the panel lists.

**Look at the address bar** after step 2: `#cohort=@sv.subjects:BND,chr9,130853272,chr22,23290887`.
That is the whole selection.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `docs/plans/sv-selection.md` | The two new ideas: the `@sv:` rule, and a rule's **scope** |
| 2 | `web/shared/cohort.js` §13 (end) | `parseRuleText` now reads `.subjects`; `subjectsOf`, `widenToSubjects` at the bottom |
| 3 | `web/shared/selections.js` §2–3 | `scopedRule`: where samples become subjects, for any module |
| 4 | `web/sv/js/selection.js` | The rule: `svRuleArgs` ⇄ `parseSvRule`, `samplesForSvRule`, `svRuleLabel`, `evaluateRule` |
| 5 | `web/sv/js/sv-source.js` | The study's SV loading, moved out of `main.js` so the rule can use it from any page |
| 6 | `web/sv/js/main.js` §5d `selectFor` | What the buttons need, and when there are none |
| 7 | `web/sv/js/sv-panel.js` `selectButtons` | The two buttons and their "✓" state |
| 8 | `web/shared/cohort-banner.js` `ruleCountText` | "· 8 subjects, 10 samples" on each chip |

## 3. Concepts

**Extend the mechanism, don't add one.** The cohort already travels as `cohort=` in the URL, and module
selections are already **rules** inside it (`@cn:…`, `@mut:…`). Every page turns that text into samples
with one function, `resolveCohortText()`. So the SV module only had to add an evaluator and one line to
the registry in `selections.js`. No other page changed, yet all of them follow the new selection. In R
terms: the pages call a generic, and the SV module added a method.

**A rule is a recipe, not a list of IDs.** `@sv:BND,chr9,130853272,chr22,23290887` says *which event*,
and each page works out who carries it from the data. The link stays short however many samples there are.

**Naming an event.** Type plus both breakpoints, to the base. That's the identity `genvisnx-sv` uses to
merge one SV across per-sample VCFs, so the rule means exactly "share this exact event". The ends are
written in genome order, so a translocation stored chr22→chr9 gives the same text as chr9→chr22.

**Scope: samples or subjects, kept out of the modules.** The module answers only "which samples?".
`.subjects` after the module id asks `selections.js` to widen that answer:

```
samples the SV module found ──► subjectsOf() ──► widenToSubjects() ──► all their samples
```

Because this happens in shared code, `@cn.subjects:…` and `@mut.subjects:…` already work if you type
them into the address bar. Later, other modules only need to offer the button. R analogy:

```r
subj <- unique(sheet$subject_id[sheet$sample_id %in% hits])
keep <- sheet$sample_id[sheet$subject_id %in% subj]
```

**Widen first, then AND.** "Subjects with the SV" AND "classification B" widens to whole people first, then
keeps their B samples. A person's diagnosis sample can come along even though only relapse carries the SV.
The test "subjects widen BEFORE the AND" pins this down.

**Honest when the data moves.** If the study is rebuilt and the event isn't there any more, the rule gives
**no samples** and its chip says "not in this study's SVs". It isn't dropped, because dropping it would
quietly show everyone.

## 4. Check your understanding

1. Why do the read minimums (`sr=`, `pr=`) go into the rule, but the type and size filters don't?
2. Why are the buttons missing after you "Open a VCF…" from disk?
3. With both chips from step 4, why is the count 8 and not 10?
4. What would you add so the Copy number page's "Use these samples" could also offer "their subjects"?

## 5. Exercises (optional)

- Type `@cn.subjects:cnvkit,gain,chr8,100000000,101000000` into the address bar of the Cohort page. What
  does the chip say?
- In `svRuleLabel`, use the fusion name when both ends are in genes. (Hint: the evaluator doesn't load
  gene files. Where could the name come from?)

## 6. Known limitations

- **Only the SV panel offers "subjects" for now.** The scope works for every module's rules, but CN and
  mutation pages still offer only samples.
- **The chip names the event by position, not by fusion** (BCR–ABL1), because other pages don't load
  the gene files.
- **One event at a time.** "Every t(9;22), whatever the breakpoints" or "samples WITHOUT this event"
  would be new rule kinds.
- **The chip's count is that rule alone.** The headline ("10 of 500") is after everything is ANDed.
- Every page that evaluates an `@sv:` rule loads the study's SV data once (the demo VCF is about 1.3 MB).

## 7. Merge

```bash
git switch main
git merge --no-ff web/sv-selection     # includes every branch it's built on (the clonal stack)
```

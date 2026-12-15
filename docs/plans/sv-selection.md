# Plan: select the samples (or subjects) that carry one SV, and take them everywhere

> **Status:** first iteration, 2026-12-10. Builds on the cohort rules of `docs/plans/cohort-home.md` §10.4.
> **Scope:** on the Structural variants page, a clicked event offers **Select these N samples** and
> **Select their N subjects**. The choice joins the cohort, so the Cohort, Mutations, Copy number and
> Clonal pages all narrow to it and say so in the "Filtered view" banner, with × to remove it.

---

## 1. What already exists (and is reused, not reinvented)

- **The cohort travels in the URL** as `cohort=…`. The sidebar copies it onto every link (`nav.js`).
- **Module selections are RULES** inside `cohort=`, marked `@module:` (`shared/cohort.js` §13):
  `@cn:cnvkit,gain,chr8,100000000,101000000`, `@mut:gene,TP53,with`.
- **Every page resolves the cohort the same way:** `resolveCohortText()` in `shared/selections.js`
  loads the module's evaluator (`cn-portal/js/selection.js`, `mutation/js/selection.js`) only when the
  URL holds one of its rules, and ANDs the result with the fields.
- **Every page shows the same banner** (`shared/cohort-banner.js`): one removable item per rule.

So "carry the selection into the other views" needs **no change to those pages**: a new rule kind is
picked up wherever `resolveCohortText` runs. Two things are new.

## 2. New: an SV rule (`@sv:`)

```
@sv:BND,chr9,130840112,chr22,23291005          type, end 1, end 2 (one-based, genome order)
@sv:DEL,chr21,38380000,chr21,41510000,3,5      …only carriers with ≥ 3 split reads and ≥ 5 read pairs
```

- **The event is named by its type and its two breakpoints**, the same identity `genvisnx-sv` uses to
  merge one event across per-sample VCFs (`sv_bundle.py` §4). A VCF ID would not do: each per-sample
  file has its own IDs.
- **Ends in genome order**, so a translocation seen as chr22→chr9 in one file gives the same text.
- **The read minimums travel with it** when they're on (`sr=`, `pr=`), because they decide which
  carriers the panel lists. The rule picks exactly the samples the panel showed.
- **The evaluator** (`sv/js/selection.js`) loads the study's SV data (the same loader the page uses,
  moved to `sv/js/sv-source.js`) and returns the carriers. Like the mutation rule, it always reads the
  **study's own** data: a VCF you opened from disk can't be seen by other pages, so on such a VCF the
  buttons are not offered.

## 3. New, module-agnostic: a rule's SCOPE (samples or whole subjects)

```
@sv:BND,chr9,…                 the samples that carry it          (scope: samples, the default)
@sv.subjects:BND,chr9,…        every sample of the subjects who carry it in any sample
```

- `.subjects` after the module id. `parseRuleText` returns `scope: "samples" | "subjects"`;
  `makeRuleText(module, args, scope)` writes it.
- **The widening happens in `shared/selections.js`, not in the module**: evaluate the rule → sample IDs →
  their `subject_id`s (from `cohort.json`) → every sample of those subjects. So `@cn.subjects:…` and
  `@mut.subjects:…` work too, with no module code. That's the "selection from other modules later" hook.
- Why it matters: a subject with a diagnosis and a relapse sample, where only relapse carries the
  translocation. **Samples** gives the relapse sample; **subjects** gives both, so the other pages can
  show what the subject looked like before the event appeared.

## 4. The banner

Each rule item now ends with what **that rule alone** picks, so the chip reads as the selection:

```
┌ FILTERED VIEW  6 of 500 samples ─────────────────────────────────── Clear all ┐
│ [ SV t(9;22) chr9:130,840,112 · chr22:23,291,005 — 6 samples  × ]              │
│ [ Subjects with SV deletion chr21:… — 5 subjects, 9 samples  × ]               │
└────────────────────────────────────────────────────────────────────────────────┘
```

The headline count ("6 of 500") stays the AND of everything, as now.

## 5. Where the buttons go

In the SV side panel, only for a **clicked** (pinned) event, under "N of M samples share this exact event":

```
[ Select these 6 samples ]  [ Select their 5 subjects ]
```

- A rule that is already in the cohort shows as **✓ In the cohort** (disabled), so it can't be added twice.
- Clicking writes the rule into `cohort=`; the SV page itself then narrows to it (as a CN selection
  narrows the CN view), and the event stays pinned.

## 6. Tests (`node --test web/`)

| Where | What |
|---|---|
| `shared/test/cohort.test.mjs` | scope round-trip; unknown scope → null; `subjectsOf`, `widenToSubjects`; `scopedRule` labels and sample sets; subjects widen before the AND; `ruleCountText` |
| `sv/test/selection.test.mjs` | `svRuleArgs` ⇄ `parseSvRule` (ends ordered, reads optional); `samplesForSvRule` matches either orientation and applies read minimums; `svRuleLabel`; on the demo VCF, every event's rule picks its carriers |

## 7. Not in this iteration

- Selecting subjects from the other modules' buttons (the scope exists; only the SV panel offers it).
- The fusion name (BCR–ABL1) in the label: it needs the gene files, which other pages don't load.
- Several events at once (e.g. "every t(9;22)"), or "samples WITHOUT this event".

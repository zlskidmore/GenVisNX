# Branch review: `mut/oncoprint-transitions`

> **What it changes:** when the cohort changes (a filter-strip chip, the banner's ×, Back,
> or the genes menu), the oncoprint no longer reappears. It **moves** to the new picture in
> three stages:
>
> 1. **Leaving** samples and genes fade out (≈0.2 s).
> 2. **Gene rows** slide to their new order, and the right-hand bars and the axes rescale
>    (≈0.4 s).
> 3. **Columns** slide into their new order **one after another**, left to right (the
>    cascade). Each top bar grows to its new height as it lands (≈1 s).
>
> A first drawing and a window resize stay instant. If the computer is set to
> **reduce motion**, every change is instant. Built on `web/pinned-filters`.

---

## 1. Look at it (5 minutes)

```bash
git switch mut/oncoprint-transitions
python3 -m http.server 8000 --directory web
```

Pin **classification** on the Cohort page (guide 18) if you haven't, then open
http://localhost:8000/mutation/ (Cmd-Shift-R).

- Click **Subtype A**. Watch the three stages. The 99 other samples fade, the rows reorder
  (HMCN1 and SMAD4 join the top 20), and then the 61 remaining columns cascade into their
  new sort.
- Click **Subtype B** while A is still moving. The animation turns toward the new target
  from wherever it is, with no jump.
- Click **clear**. Everyone comes back: new columns fade in as the cascade reaches them.
- Try **10 genes ▾ → 50 genes**: rows enter and leave, and the columns re-sort.
- Press **Back** a few times. Every step animates, because Back is just another URL change.
- macOS → System Settings → Accessibility → Display → **Reduce motion**: everything snaps.

If you want it slower, to study, change `TIME` at the top of `oncoprint-plot.js`.

---

## 2. Reading order

Only three files changed.

| # | File | What to look for |
|---|---|---|
| 1 | `web/mutation/js/oncoprint-plot.js` header | "HOW THE ANIMATION WORKS": keys, stages, named transitions, interruption |
| 2 | …same file, §3b | Layers are made **once** in `createOncoprint`, not every draw. Elements now outlive a draw |
| 3 | …§3f–g | `colDelay` is the cascade. `move()`, `hidden`, `leave()` make "animate or not" one switch |
| 4 | …§3h, §3i | Two complete examples of `.join(enter, update, exit)`: columns, then cells |
| 5 | `web/mutation/js/main.js` | `render({ animate })`: only a URL change animates. The render ticket |

---

## 3. Concepts

**The key is the whole trick.** `.data(op.samples, (s) => s)` tells D3 that this element
*is* sample S042. Next time D3 can say "S042 is still here, it just moved". Without the key it
matches by position, so element 1 becomes whoever is first now. Everything repaints and
nothing moves. In R terms, a keyed join is `merge(old, new, by = "sample", all = TRUE)`.
**enter** are the rows only in `new`, **exit** the rows only in `old`, and **update** the
rows in both.

**Why stages.** Filtering changes three things at once: which samples, the gene order, and
the sample order. If they all move together, the eye can't follow any of them. Moving them
one after another lets the reader see *what kind* of change happened. That's the
storytelling part: the animation explains the filter.

**Why cascade.** All 61 columns moving at once look like a blur. Starting each one a few
milliseconds after its left neighbour (`delay = stage3 + i × stagger`) gives a wave you can
follow. That shows the hierarchical sort assembling itself.

**Named transitions.** A cell moves in y during stage 2 and in x during stage 3. An element
normally has one running transition, and starting a new one cancels the old. Naming them
(`"rows"`, `"cols"`, `"fade"`) lets both run.

**Interruption and stragglers.** A new draw first freezes every transition where it is
(`interrupt()`), then starts new ones from those positions. Elements that were fading out
are marked `.exiting` and removed at once. Otherwise a cancelled fade would leave
half-transparent ghosts.

---

## 4. Check your understanding

1. Remove the key from the cells' `.data(…)` call. What do you predict you'll see when you
   click Subtype A? Try it.
2. Why do the hover targets (§3m) get thrown away and rebuilt instead of animated?
3. A resize calls `draw(op)` with no animation. What would happen if it animated?
4. `stack()` now records each piece's `owner`. Which delay needs it, and why?
5. Why does `main.js` need the render "ticket"? (Hint: click two chips quickly. The cohort is
   resolved asynchronously.)

---

## 5. Optional exercises

- **Easy:** make the cascade run right-to-left. One character in `colDelay`.
- **Medium:** add a fourth stage: the headline sentence fades between its old and new text.
- **Stretch:** make the cascade follow the *new* gene blocks: all TP53-mutated columns
  first, then the next block. Hint: the delay could come from the block index, not the
  column index.

---

## 6. Known limitations

- A hidden browser tab pauses the animation (browsers stop animation frames there). It
  finishes when you come back.
- The percent labels and the headline change instantly, not as a count-up.
- Very large cohorts (thousands of columns) will animate slower. Canvas would be the next
  step there.

---

## 7. Merge

```bash
git switch main
git merge --no-ff mut/oncoprint-transitions      # after the branches it's built on
```

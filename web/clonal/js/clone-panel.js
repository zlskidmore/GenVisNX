// ═════════════════════════════════════════════════════════════════
//  clone-panel.js · The panel beside the CCF scatter
// ═════════════════════════════════════════════════════════════════
//
//   ┌──────────────────────────────┐
//   │ chr2:25234373 DNMT3A         │  ← the hovered dot (or how to use it)
//   │ clone 2 · S431 17% · S432 6% │
//   ├──────────────────────────────┤
//   │      Clone  Muts  S431  S432 │
//   │  ●   0      785   77%   65%  │  ← one row per clone: the middle
//   │             61–84  58–71     │    CCF, and its middle half under it
//   │  ●   1      ...              │
//   └──────────────────────────────┘
//
//  It answers the section's question, "does each clone hold
//  together?", in numbers: a clone whose middle half is narrow is
//  tight; a wide one may be two clones PhyClone joined. It's also the
//  scatter's legend (the colours match the tree).
//
//  HOVER a row to pick its clone out everywhere (like hovering it in
//  the tree); CLICK it to lock it (like clicking it in the tree);
//  click the locked row again to unlock. The outliers' row has no
//  clone in the tree, so it only shows numbers.
//
//  USE IT
//      const panel = createClonePanel(element, { onHover(clone | null) {}, onSelect(clone) {} });
//      panel.update({ rows, x, y, order })   rows: cloneSummary(…); x, y: sample names;
//                                           order: clone → colour index
//      panel.update(null)                   empty
//      panel.show(clone | null, locked)     mark the picked-out and locked rows
//      panel.caption                        the element for the hovered dot's line
// ═════════════════════════════════════════════════════════════════

import { make } from "../../shared/dom.js";
import { N_COLOURS } from "./subject-view.js";

// "17%", or "–" for none
const pct = (v) => (Number.isNaN(v) ? "–" : `${Math.round(100 * v)}%`);
// "61–84%": the middle half, in whole percents
const range = ({ lo, hi }) => `${Math.round(100 * lo)}–${Math.round(100 * hi)}%`;


export function createClonePanel(container, { onHover = () => {}, onSelect = () => {} } = {}) {
  container.classList.add("clone-panel");

  // ── the hovered dot's line sits on top, at a fixed height, so the
  //    table under it never moves as you sweep across the dots ─────
  const caption = make("p", "scatter-caption");
  const table = make("table", "clone-summary");
  const help = make("p", "note",
    "Middle CCF of each clone's mutations; under it, the range its middle half spans. "
    + "A narrow range: the clone holds together.");
  container.append(caption, table, help);

  // ── draw the table ──────────────────────────────────────────────
  function update(args) {
    table.replaceChildren();
    help.hidden = !args;
    if (!args) return;
    const { rows, x, y, order } = args;

    // the header: the two samples (or one)
    const head = make("tr");
    head.append(make("th", null, ""), make("th", null, "Clone"), make("th", "num", "Mutations"),
      make("th", "num", x));
    if (y) head.append(make("th", "num", y));
    const thead = make("thead");
    thead.append(head);

    const body = make("tbody");
    for (const row of rows) {
      const outlier = row.clone === "-1";
      const tr = make("tr", outlier ? "outlier-row" : "clone-row");
      tr.dataset.clone = row.clone;

      // the swatch: the clone's colour (hollow for the outliers)
      const colour = order[row.clone] ?? 0;
      const swatch = make("span", outlier ? "swatch hollow" : `swatch clone-${colour % N_COLOURS}`);
      const swatchCell = make("td");
      swatchCell.append(swatch);

      // each sample: the middle CCF, and the middle half under it
      const cell = (s) => {
        const td = make("td", "num");
        td.append(make("span", "mid", pct(s.mid)), make("span", "iqr", range(s)));
        return td;
      };
      tr.append(swatchCell, make("td", null, outlier ? "Outliers" : row.clone),
        make("td", "num", row.n.toLocaleString()), cell(row.x));
      if (y) tr.append(cell(row.y));

      // a clone row: hover picks it out, click locks (as in the tree)
      if (!outlier) {
        tr.tabIndex = 0;
        tr.title = `Clone ${row.clone}: click to lock it (again to unlock)`;
        tr.addEventListener("pointerenter", () => onHover(row.clone));
        tr.addEventListener("pointerleave", () => onHover(null));
        tr.addEventListener("click", () => onSelect(row.clone));
        tr.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect(row.clone);
          }
        });
      }
      body.append(tr);
    }
    table.append(thead, body);
  }

  // ── mark the picked-out row (faded others) and the locked one ───
  function show(clone, locked) {
    table.classList.toggle("has-focus", clone !== null);
    for (const tr of table.querySelectorAll("tbody tr")) {
      tr.classList.toggle("focused", tr.dataset.clone === clone);
      tr.classList.toggle("locked", tr.dataset.clone === locked);
    }
  }

  return { update, show, caption };
}

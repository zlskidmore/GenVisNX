// ═════════════════════════════════════════════════════════════════
//  overview.js · The "Cohort overview" strip at the top of the home page
// ═════════════════════════════════════════════════════════════════
//
//   427        │ 500        │ Copy number →        500 with data │ Mutations →   160 with data
//   Subjects   │ Samples    │ CNVkit  494 / 500 ████████████░    │ VEP VCF 160 / 500 ███░░░░░░
//   73 gave 2+ │            │ DRAGEN  479 / 500 ███████████░░    │         6 failed · 334 not run
//                           │         21 failed                  │
//
//  One horizontal strip, read left to right: who (subjects), what
//  (samples), then one GROUP per module with a coverage METER per
//  caller. Thin vertical lines divide the groups. On a narrow screen
//  the groups wrap onto new lines (the CSS hides the divider at the
//  start of each line).
//
//  The modules and their callers come from cohort.json (through
//  summarise() in shared/cohort.js), so a cohort with one module, or
//  with five, draws without any change here.
//
//  A meter's filled part is the share of samples IN VIEW that caller
//  profiled. The figures sit beside each bar, so the bar is never the
//  only way to read them.
//
//  Plain DOM (no D3): these are boxes of text, not a chart.
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  1. Small helpers
// ─────────────────────────────────────────────────────────────────

// Make an element with a class and (optionally) text, like htmltools::tags in R
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// 1284 → "1,284"
const formatCount = (n) => n.toLocaleString("en-US");


// ─────────────────────────────────────────────────────────────────
//  2. A headline number: big numeral, its label, an optional note
//     When a filter is on, the numeral reads "112 of 500".
// ─────────────────────────────────────────────────────────────────
function statGroup(label, value, total, note) {
  const group = make("div", "overview-group overview-stat");

  const big = make("p", "overview-value", formatCount(value));
  if (value !== total) big.append(make("span", "overview-of", ` of ${formatCount(total)}`));

  group.append(big, make("p", "overview-label", label));
  if (note) group.append(make("p", "overview-note", note));
  return group;
}


// ─────────────────────────────────────────────────────────────────
//  3. One module: its name (a link to open it), then a row per caller
// ─────────────────────────────────────────────────────────────────
//
//  total   how many samples are in view (the meter's full width)
//  module  from summarise(): { label, href, samples, callers: [...] }
//  href    already resolved against the app's root (carries the filter)
//
//  One caller row:
//      name      figures       meter              problems
//      CNVkit    494 / 500     ██████████████░    6 failed
// ─────────────────────────────────────────────────────────────────
function moduleGroup(module, total, href) {
  const group = make("section", "overview-group overview-module");

  // ── a. header: the module's name IS the link, with an arrow ──
  const header = make("div", "overview-module-head");
  const title = make("h3", "overview-module-name");
  const open = make("a", "overview-open", module.label);
  open.href = href;
  const arrow = make("i", "fa-solid fa-arrow-right");
  arrow.setAttribute("aria-hidden", "true");            // the words say "open"
  open.append(" ", arrow);
  title.append(open);
  header.append(title, make("span", "overview-module-count",
    `${formatCount(module.samples)} with data`));

  // ── b. one row per caller ────────────────────────────────────
  const rows = make("div", "caller-rows");
  for (const caller of module.callers) {
    const share = total ? caller.profiled / total : 0;

    // the name may be long: CSS cuts it with "…", title shows it all
    const name = make("span", "caller-name", caller.label);
    name.title = caller.label;

    const figures = make("span", "caller-figures");
    figures.append(
      make("b", "", formatCount(caller.profiled)),
      ` / ${formatCount(total)}`,
    );

    const track = make("span", "meter-track");
    track.setAttribute("aria-hidden", "true");          // the figures say it all
    const fill = make("span", "meter-fill");
    fill.style.width = `${(share * 100).toFixed(1)}%`;
    track.append(fill);

    // failed / not run: kept, but quiet
    const problems = [];
    if (caller.failed) problems.push(`${formatCount(caller.failed)} failed`);
    if (caller.notRun) problems.push(`${formatCount(caller.notRun)} not run`);
    const extra = make("span", "caller-extra", problems.join(" · "));

    rows.append(name, figures, track, extra);
  }

  group.append(header, rows);
  return group;
}


// ─────────────────────────────────────────────────────────────────
//  4. Draw the whole strip
// ─────────────────────────────────────────────────────────────────
//
//  summary     from summarise() for the samples in the cohort (filtered)
//  whole       from summarise() for EVERY sample, for "112 of 500"
//  resolve     turns a module's href into a full link (with the filter)
// ─────────────────────────────────────────────────────────────────
export function renderOverview(container, summary, whole, resolve) {
  // The inner div is the flex row; the outer one clips the divider
  // that would otherwise start each wrapped line (see index.html §2).
  const strip = make("div", "overview-strip");
  strip.append(
    statGroup("Subjects", summary.subjects, whole.subjects,
      summary.subjectsWithSeveral
        ? `${formatCount(summary.subjectsWithSeveral)} gave more than one sample`
        : ""),
    statGroup("Samples", summary.samples, whole.samples, ""),
    ...summary.modules.map((m) => moduleGroup(m, summary.samples, resolve(m.href))),
  );
  container.replaceChildren(strip);
}

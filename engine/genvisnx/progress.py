"""
═══════════════════════════════════════════════════════════════════
 progress.py · A progress bar for the command-line tools
═══════════════════════════════════════════════════════════════════

 USE IT  by wrapping whatever you loop over:

     for path in progress(paths, "Reading files"):
         read(path)

     Reading files            [██████████████░░░░░░░░░░]  60%  30/50

 HOW IT WORKS
   • "\\r" moves the cursor back to the start of the line, so each
     redraw covers the last one.
   • `yield` hands the loop one item, then pauses here until the loop
     asks for the next. So the bar moves when an item is FINISHED.
   • It writes to stderr, and only when that's a terminal. Saved output,
     pipes and the tests stay clean.

 R ANALOGY
   txtProgressBar() + setTxtProgressBar(), or pbapply::pblapply().
═══════════════════════════════════════════════════════════════════
"""

import sys
from collections.abc import Collection, Iterator
from typing import TypeVar

T = TypeVar("T")          # "whatever kind of thing is in the list"

BAR_WIDTH = 24            # characters
LABEL_WIDTH = 24          # labels are padded to this, so stacked bars line up


def bar_text(label: str, done: int, total: int) -> str:
    """One drawing of the bar, e.g. "Reading files  [████░░░░]  50%  2/4"."""
    fraction = done / total
    filled = int(fraction * BAR_WIDTH)
    bar = "█" * filled + "░" * (BAR_WIDTH - filled)
    percent = 100 * done // total              # // rounds down: 100% only when it IS done
    return f"{label:<{LABEL_WIDTH}} [{bar}] {percent:3d}%  {done}/{total}"


def progress(items: Collection[T], label: str) -> Iterator[T]:
    """Loop over `items`, drawing a bar. The items themselves are unchanged."""
    total = len(items)

    # ── No terminal, or nothing to do: just loop ─────────────────
    if total == 0 or not sys.stderr.isatty():
        yield from items
        return

    # ── Draw, hand over an item, draw again… ─────────────────────
    def draw(done: int) -> None:
        sys.stderr.write("\r" + bar_text(label, done, total))
        sys.stderr.flush()                     # show it now, don't wait for a full line

    draw(0)
    try:
        for done, item in enumerate(items, start=1):
            yield item
            draw(done)
    finally:
        sys.stderr.write("\n")                 # even after an error, so its message gets its own line

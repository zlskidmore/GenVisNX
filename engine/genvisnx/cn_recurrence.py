"""
═══════════════════════════════════════════════════════════════════
 cn_recurrence.py · How many samples have a gain, loss or CN-LOH, everywhere
═══════════════════════════════════════════════════════════════════

 IN    calls (CN_CALLS_SCHEMA)
 OUT   {"chr7": {"start": [...], "end": [...], "gain": [...], "loss": [...], "loh": [...]}, ...}
       Row i: over [start, end), this many samples have a gain / a loss /
       copy-neutral LOH. Places with none are left out; the page reads
       gaps as 0.

 THE COUNTING, IN FOUR STEPS
   1. keep the calls that count            (is_counted_expr, the ONE rule)
   2. per sample and direction, merge touching calls: one sample, one vote
   3. +1 where each merged call starts, −1 where it ends
   4. walk along the chromosome with a running total

        A gain   [10────────40)
        B gain        [25────────50)
        count     1    2     1            rows: 10–25, 25–40, 40–50

   EVERY start and end is kept as a boundary, even if the count stays
   the same there (A ends where B starts), so the samples inside one
   row never change.

 The browser repeats these steps for a filtered cohort
 (recurrenceFromCalls in web/cn-portal/js/cohort-view.js). The tests
 check that both give the same answer.
═══════════════════════════════════════════════════════════════════
"""

from collections import defaultdict

import polars as pl

from genvisnx.cn_records import is_counted_expr
from genvisnx.genome import CHROM_ORDER


def union_intervals(intervals: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """Merge intervals that overlap or touch: [(10, 40), (29, 45), (60, 70)] → [(10, 45), (60, 70)]"""
    merged: list[tuple[int, int]] = []
    for start, end in sorted(intervals):
        if merged and start <= merged[-1][1]:                     # overlaps or touches the last one
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def recurrence(calls: pl.DataFrame) -> dict[str, dict[str, list[int]]]:
    """Count samples with a gain, a loss and CN-LOH, along every chromosome."""

    # ── 1. Only the calls that count ─────────────────────────────
    counted = calls.filter(is_counted_expr())

    # ── 2. Each sample's calls, by chromosome and direction ──────
    groups = defaultdict(list)            # (chrom, sample, direction) → [(start, end), …]
    columns = counted.select("chrom", "sample_id", "direction", "start", "end")
    for chrom, sample, direction, start, end in columns.iter_rows():
        groups[chrom, sample, direction].append((start, end))

    # ── 3. +1 at each start, −1 at each end ──────────────────────
    changes = defaultdict(lambda: defaultdict(lambda: {"gain": 0, "loss": 0, "loh": 0}))
    for (chrom, _sample, direction), intervals in groups.items():
        for start, end in union_intervals(intervals):
            changes[chrom][start][direction] += 1
            changes[chrom][end][direction] -= 1

    # ── 4. Running totals, left to right ─────────────────────────
    out = {}
    for chrom in CHROM_ORDER:
        if chrom not in changes:
            continue                                   # no events here
        positions = sorted(changes[chrom])
        rows = {"start": [], "end": [], "gain": [], "loss": [], "loh": []}
        gain = loss = loh = 0
        for pos, next_pos in zip(positions, positions[1:]):
            gain += changes[chrom][pos]["gain"]
            loss += changes[chrom][pos]["loss"]
            loh += changes[chrom][pos]["loh"]
            if gain == 0 and loss == 0 and loh == 0:
                continue                               # a gap
            rows["start"].append(pos)
            rows["end"].append(next_pos)
            rows["gain"].append(gain)
            rows["loss"].append(loss)
            rows["loh"].append(loh)
        out[chrom] = rows
    return out

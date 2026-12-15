"""
═══════════════════════════════════════════════════════════════════
 Tests · the progress bar (branch cli/progress-bar)
═══════════════════════════════════════════════════════════════════
"""

import io
import sys

import pytest

from genvisnx.progress import bar_text, progress


class FakeTerminal(io.StringIO):
    """Text in memory that claims to be a terminal, so the bar draws."""

    def isatty(self) -> bool:
        return True


def test_bar_text():
    text = bar_text("Reading", 1, 4)
    assert text.count("█") == 6 and text.count("░") == 18
    assert text.endswith(" 25%  1/4")
    assert " 99%" in bar_text("Reading", 999, 1000)     # not 100% until it's done


def test_items_come_through_and_the_bar_reaches_the_end(monkeypatch):
    terminal = FakeTerminal()
    monkeypatch.setattr(sys, "stderr", terminal)
    assert list(progress(["a", "b"], "Reading")) == ["a", "b"]
    assert terminal.getvalue().endswith("100%  2/2\n")


def test_an_error_leaves_the_bar_unfinished(monkeypatch):
    terminal = FakeTerminal()
    monkeypatch.setattr(sys, "stderr", terminal)

    def read_both():
        return [int(text) for text in progress(["1", "oops"], "Reading")]

    with pytest.raises(ValueError):
        read_both()
    assert "100%" not in terminal.getvalue()


def test_silent_when_not_a_terminal(capsys):
    assert list(progress([1, 2], "Reading")) == [1, 2]
    assert capsys.readouterr().err == ""


def test_nothing_to_do():
    assert list(progress([], "Reading")) == []

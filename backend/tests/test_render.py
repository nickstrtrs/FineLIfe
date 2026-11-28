from dataclasses import dataclass

from app.llm.render import clock, render_transcript


@dataclass
class L:
    idx: int
    start_s: float
    text: str


def test_clock():
    assert clock(0) == "0:00"
    assert clock(75.9) == "1:15"
    assert clock(3725) == "1:02:05"


def test_render_lines():
    out = render_transcript([L(0, 0.0, "Welcome to week 3."), L(1, 62.4, "  TCP   splits data. ")])
    assert out == "L0 [0:00] Welcome to week 3.\nL1 [1:02] TCP splits data."


def test_render_is_deterministic_and_single_line_per_segment():
    lines = [L(i, i * 3.0, f"Line\nnumber {i}") for i in range(5)]
    a, b = render_transcript(lines), render_transcript(lines)
    assert a == b
    assert a.count("\n") == 4  # embedded newlines are flattened


def test_empty():
    assert render_transcript([]) == ""

"""How the transcript is shown to the AI model.

One line per segment: `L42 [12:34] text`. The model cites lines by number and the
backend maps numbers to times, so the model never writes raw timestamps.
The output must be byte-identical for the same transcript: it is the cached
prefix of every call for a lecture.
"""

from collections.abc import Iterable
from typing import Protocol


class LineLike(Protocol):
    idx: int
    start_s: float
    text: str


def clock(seconds: float) -> str:
    s = int(seconds)
    h, m, sec = s // 3600, (s % 3600) // 60, s % 60
    return f"{h}:{m:02d}:{sec:02d}" if h else f"{m}:{sec:02d}"


def render_transcript(lines: Iterable[LineLike]) -> str:
    return "\n".join(f"L{line.idx} [{clock(line.start_s)}] {' '.join(line.text.split())}" for line in lines)

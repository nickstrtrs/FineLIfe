"""How the transcript is shown to the AI model.

One line per segment: `L42 [12:34] text`. The model cites lines by number and the
backend maps numbers to times, so the model never writes raw timestamps.

Slides (Phase 8) appear as blocks just before the line spoken when they came up,
and their header says which line to cite. So a slide is cited like any line, and
the citation plays the lecture from the moment the slide is on screen.
The output must be byte-identical for the same transcript: it is the cached
prefix of every call for a lecture.
"""

from collections.abc import Iterable, Sequence
from typing import Protocol


class LineLike(Protocol):
    idx: int
    start_s: float
    text: str


class SlideLike(Protocol):
    idx: int
    start_s: float
    line: int
    title: str
    text: str


def clock(seconds: float) -> str:
    s = int(seconds)
    h, m, sec = s // 3600, (s % 3600) // 60, s % 60
    return f"{h}:{m:02d}:{sec:02d}" if h else f"{m}:{sec:02d}"


def render_slide(slide: SlideLike) -> str:
    body = [f"  {' '.join(row.split())}" for row in slide.text.splitlines() if row.strip()]
    head = f"[Slide {slide.idx + 1}, on screen from {clock(slide.start_s)}; cite it as line {slide.line}]"
    title = f"  Title: {' '.join(slide.title.split())}" if slide.title.strip() else None
    return "\n".join([head, *([title] if title else []), *body, f"[End of slide {slide.idx + 1}]"])


def page_label(position: float) -> str:
    return f"p. {int(position) + 1}"


def render_transcript(lines: Iterable[LineLike], slides: Sequence[SlideLike] = (), *, pages: bool = False) -> str:
    """`pages=True` for a PDF lecture: each line's position is its page, shown as `[p. 3]`."""
    where = page_label if pages else clock
    by_line: dict[int, list[SlideLike]] = {}
    for s in slides:
        if s.text.strip():  # an unread slide adds nothing the model can use
            by_line.setdefault(s.line, []).append(s)
    out = []
    for line in lines:
        out += [render_slide(s) for s in by_line.get(line.idx, [])]
        out.append(f"L{line.idx} [{where(line.start_s)}] {' '.join(line.text.split())}")
    return "\n".join(out)

"""Check and repair what the AI model returns before it is stored.

The model is asked for valid output, but code makes the guarantees the UI
relies on: topics cover the transcript exactly once, and every line number
points into the right topic.
"""

from dataclasses import dataclass

from app.llm.schemas import Flashcard, GlossaryTerm, KeyPoint, Outline, QuizQuestion, TopicNotes


class InvalidOutput(Exception):
    pass


# ---------- outline ----------

@dataclass(frozen=True)
class TopicRange:
    title: str
    one_line: str
    start: int
    end: int  # inclusive


def repair_outline(outline: Outline, n_lines: int) -> list[TopicRange]:
    """Make topics contiguous and cover lines 0..n_lines-1 exactly once.

    Overlaps are resolved in favour of the earlier topic, gaps are given to the
    earlier topic, and topics left empty are dropped.
    """
    if n_lines <= 0:
        raise InvalidOutput("The transcript is empty")
    last = n_lines - 1
    raw = [
        (min(max(t.start_line, 0), last), min(max(t.end_line, 0), last), t)
        for t in outline.topics
        if t.title.strip()
    ]
    raw = [(s, max(s, e), t) for s, e, t in raw]  # end before start -> one-line topic
    raw.sort(key=lambda r: (r[0], r[1]))
    if not raw:
        raise InvalidOutput("The AI model returned no topics. Retry usually fixes this.")

    out: list[TopicRange] = []
    next_start = 0
    for i, (start, end, t) in enumerate(raw):
        start = next_start  # first topic starts at 0; later ones right after the previous (closes gaps/overlaps)
        following = raw[i + 1][0] if i + 1 < len(raw) else n_lines
        end = max(end, following - 1)  # extend to close a gap before the next topic
        end = min(end, last)
        if start > end:
            continue  # swallowed by an overlapping earlier topic
        out.append(TopicRange(" ".join(t.title.split())[:120], " ".join(t.one_line.split())[:300], start, end))
        next_start = end + 1
        if next_start > last:
            break
    if out[-1].end != last:  # can't happen after the loop, but keep the guarantee explicit
        out[-1] = TopicRange(out[-1].title, out[-1].one_line, out[-1].start, last)
    return out


# ---------- notes ----------

MAX_KEY_POINTS = 6
MAX_GLOSSARY = 5
MAX_FLASHCARDS = 5
MAX_QUIZ = 3
LINE_TOLERANCE = 3  # a reference this many lines outside the topic is clamped, further is dropped


def _fit(line: int, start: int, end: int) -> int | None:
    if start <= line <= end:
        return line
    if start - LINE_TOLERANCE <= line < start:
        return start
    if end < line <= end + LINE_TOLERANCE:
        return end
    return None


def _clean(text: str) -> str:
    return " ".join(text.split())


def repair_notes(notes: TopicNotes, start: int, end: int) -> TopicNotes:
    """Keep only items whose line references fall in (or just next to) the topic."""
    key_points: list[KeyPoint] = []
    for kp in notes.key_points:
        lines = sorted({x for x in (_fit(n, start, end) for n in kp.lines) if x is not None})[:3]
        if _clean(kp.text) and lines:
            key_points.append(KeyPoint(text=_clean(kp.text), lines=lines))

    glossary: list[GlossaryTerm] = []
    seen_terms: set[str] = set()
    for g in notes.glossary:
        line = _fit(g.line, start, end)
        term = _clean(g.term)
        if line is None or not term or not _clean(g.definition) or term.lower() in seen_terms:
            continue
        seen_terms.add(term.lower())
        glossary.append(GlossaryTerm(term=term, definition=_clean(g.definition), line=line))

    flashcards = [
        Flashcard(front=_clean(f.front), back=_clean(f.back), line=line)
        for f in notes.flashcards
        if (line := _fit(f.line, start, end)) is not None and _clean(f.front) and _clean(f.back)
    ]

    return TopicNotes(
        summary=_clean(notes.summary),
        key_points=key_points[:MAX_KEY_POINTS],
        glossary=glossary[:MAX_GLOSSARY],
        flashcards=flashcards[:MAX_FLASHCARDS],
        quiz=repair_quiz(notes.quiz, start, end)[:MAX_QUIZ],
    )


def repair_quiz(questions: list[QuizQuestion], start: int, end: int) -> list[QuizQuestion]:
    """Keep questions with exactly 4 distinct options, a valid answer and a line in the topic."""
    quiz: list[QuizQuestion] = []
    for q in questions:
        options = [_clean(o) for o in q.options]
        line = _fit(q.line, start, end)
        if (
            line is None
            or not _clean(q.question)
            or len(options) != 4
            or any(not o for o in options)
            or len({o.lower() for o in options}) != 4
            or not 0 <= q.correct_index <= 3
        ):
            continue
        quiz.append(QuizQuestion(question=_clean(q.question), options=options, correct_index=q.correct_index,
                                 explanation=_clean(q.explanation), line=line))
    return quiz


def fit_lines(lines: list[int], start: int, end: int, limit: int = 3) -> list[int]:
    """Line references clamped into the topic (see LINE_TOLERANCE), de-duplicated, sorted."""
    return sorted({x for x in (_fit(n, start, end) for n in lines) if x is not None})[:limit]


def clean_text(text: str) -> str:
    return _clean(text)


def dedupe_glossary(per_topic: list[TopicNotes]) -> list[TopicNotes]:
    """A term is defined once per lecture: keep its earliest topic's definition."""
    seen: set[str] = set()
    out = []
    for notes in per_topic:
        kept = [g for g in notes.glossary if g.term.lower() not in seen]
        seen.update(g.term.lower() for g in kept)
        out.append(notes.model_copy(update={"glossary": kept}))
    return out

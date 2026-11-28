import pytest

from app.llm.schemas import Flashcard, GlossaryTerm, KeyPoint, Outline, OutlineTopic, QuizQuestion, TopicNotes
from app.pipeline.validate import InvalidOutput, dedupe_glossary, repair_notes, repair_outline


def outline(*ranges):
    return Outline(topics=[OutlineTopic(title=f"T{i}", one_line="x", start_line=s, end_line=e) for i, (s, e) in enumerate(ranges)])


def spans(topics):
    return [(t.start, t.end) for t in topics]


# ---------- outline ----------

def test_valid_outline_unchanged():
    assert spans(repair_outline(outline((0, 4), (5, 9), (10, 19)), 20)) == [(0, 4), (5, 9), (10, 19)]


def test_gap_goes_to_earlier_topic():
    assert spans(repair_outline(outline((0, 3), (6, 19)), 20)) == [(0, 5), (6, 19)]


def test_overlap_goes_to_earlier_topic():
    assert spans(repair_outline(outline((0, 8), (5, 19)), 20)) == [(0, 8), (9, 19)]


def test_missing_start_and_end_are_covered():
    assert spans(repair_outline(outline((2, 10), (11, 15)), 20)) == [(0, 10), (11, 19)]


def test_out_of_order_topics_are_sorted():
    assert spans(repair_outline(outline((10, 19), (0, 9)), 20)) == [(0, 9), (10, 19)]


def test_fully_swallowed_topic_is_dropped():
    assert spans(repair_outline(outline((0, 15), (3, 6), (16, 19)), 20)) == [(0, 15), (16, 19)]


def test_out_of_range_numbers_are_clamped():
    assert spans(repair_outline(outline((-5, 10), (11, 400)), 20)) == [(0, 10), (11, 19)]


def test_end_before_start_becomes_valid():
    assert spans(repair_outline(outline((0, 9), (12, 3)), 20)) == [(0, 11), (12, 19)]


def test_single_line_lecture():
    assert spans(repair_outline(outline((0, 0)), 1)) == [(0, 0)]


def test_no_topics_is_an_error():
    with pytest.raises(InvalidOutput):
        repair_outline(Outline(topics=[]), 10)


def test_whitespace_in_titles_is_tidied():
    t = repair_outline(Outline(topics=[OutlineTopic(title="  TCP \n handshake ", one_line=" a  b ", start_line=0, end_line=3)]), 4)
    assert (t[0].title, t[0].one_line) == ("TCP handshake", "a b")


# ---------- notes ----------

def q(line=12, options=("A", "B", "C", "D"), correct=1, question="Q?"):
    return QuizQuestion(question=question, options=list(options), correct_index=correct, explanation="because", line=line)


def notes(**kw):
    base = dict(summary=" Sum  mary. ", key_points=[], glossary=[], flashcards=[], quiz=[])
    return TopicNotes(**(base | kw))


def test_key_point_lines_clamped_or_dropped():
    n = repair_notes(notes(key_points=[
        KeyPoint(text="in range", lines=[12, 11]),
        KeyPoint(text="near edge", lines=[8]),  # 2 before start=10 -> clamped to 10
        KeyPoint(text="far away", lines=[90]),  # dropped (no valid lines)
        KeyPoint(text="mixed", lines=[90, 15]),
    ]), 10, 20)
    assert [(k.text, k.lines) for k in n.key_points] == [("in range", [11, 12]), ("near edge", [10]), ("mixed", [15])]
    assert n.summary == "Sum mary."


def test_quiz_must_have_four_distinct_options_and_valid_answer():
    n = repair_notes(notes(quiz=[
        q(),
        q(options=("A", "B", "C")),  # 3 options
        q(options=("A", "a", "C", "D")),  # duplicate (case-insensitive)
        q(correct=4),  # bad index
        q(options=("A", " ", "C", "D")),  # blank option
        q(line=99),  # far outside the topic
    ]), 10, 20)
    assert len(n.quiz) == 1 and n.quiz[0].correct_index == 1


def test_counts_are_capped():
    n = repair_notes(notes(
        key_points=[KeyPoint(text=f"k{i}", lines=[10]) for i in range(10)],
        flashcards=[Flashcard(front=f"f{i}", back="b", line=10) for i in range(10)],
        quiz=[q(question=f"q{i}?") for i in range(6)],
        glossary=[GlossaryTerm(term=f"t{i}", definition="d", line=10) for i in range(9)],
    ), 10, 20)
    assert (len(n.key_points), len(n.flashcards), len(n.quiz), len(n.glossary)) == (6, 5, 3, 5)


def test_glossary_deduped_within_and_across_topics():
    a = repair_notes(notes(glossary=[GlossaryTerm(term="TCP", definition="first", line=1), GlossaryTerm(term="tcp", definition="dup", line=2)]), 0, 9)
    b = repair_notes(notes(glossary=[GlossaryTerm(term="TCP", definition="again", line=12), GlossaryTerm(term="UDP", definition="new", line=13)]), 10, 20)
    a2, b2 = dedupe_glossary([a, b])
    assert [(g.term, g.definition) for g in a2.glossary] == [("TCP", "first")]
    assert [g.term for g in b2.glossary] == ["UDP"]

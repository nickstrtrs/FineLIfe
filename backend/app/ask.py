"""Ask the lecture: answer a student's question from the transcript, citing lines.

One AI call per question. The prompt starts with the same system prompt and
transcript as the notes calls (so the provider's cache can reuse them), then
the last few chat turns (for follow-ups) and the question.

Gemini has no citations feature, so citations are part of the answer schema
(`Answer`: `covered` + `parts[{text, lines}]`) and code makes the guarantees:
every cited line exists, and an answer that claims to be covered but cites
nothing is replaced, so the student never gets an unsourced answer as fact.
"""

from dataclasses import dataclass

from pydantic import TypeAdapter
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.config import Settings
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import Answer, AnswerPart
from app.models import ChatMessage, ChatRole, Lecture, Segment
from app.pipeline.outline import lecture_prompt_parts, load_slides
from app.translate import LANGUAGE_NAMES

MAX_QUESTION_CHARS = 1000
HISTORY_MESSAGES = 6  # the last 3 exchanges go along, so "why?" and "give an example" work
HISTORY_CHARS = 600  # per message
MAX_PARTS = 6
MAX_LINES_PER_PART = 3
MAX_OUTPUT_TOKENS = 8192  # includes Gemini's thinking tokens

_PARTS = TypeAdapter(list[AnswerPart])

NOT_FOUND_TEXT = "I couldn't find this in the lecture."
UNCITED_TEXT = (
    "I couldn't find where the lecture says this, so I won't guess. "
    "Try asking in a different way, or search the transcript."
)


class AskError(Exception):
    """A problem the student should see. `status` is the HTTP status for the API."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Exchange:
    question: ChatMessage
    answer: ChatMessage


def clean_question(text: str) -> str:
    q = text.strip()
    # The question sits between <question> tags in the prompt; don't let it close them.
    q = q.replace("<question>", "").replace("</question>", "").strip()
    if not q:
        raise AskError(422, "Type a question first.")
    if len(q) > MAX_QUESTION_CHARS:
        raise AskError(422, f"Questions can be at most {MAX_QUESTION_CHARS} characters.")
    return q


def repair_answer(answer: Answer, valid_lines: set[int]) -> Answer:
    """Keep only line numbers that exist, and never present an uncited answer as covered."""
    parts: list[AnswerPart] = []
    for p in answer.parts:
        text = " ".join(p.text.split())
        if not text:
            continue
        lines = sorted({n for n in p.lines if n in valid_lines})[:MAX_LINES_PER_PART]
        parts.append(AnswerPart(text=text, lines=lines))
        if len(parts) == MAX_PARTS:
            break

    if answer.covered and not any(p.lines for p in parts):
        return Answer(covered=False, parts=[AnswerPart(text=UNCITED_TEXT, lines=[])])
    if not parts:
        return Answer(covered=False, parts=[AnswerPart(text=NOT_FOUND_TEXT, lines=[])])
    return Answer(covered=answer.covered, parts=parts)


def render_history(messages: list[ChatMessage]) -> str:
    """Earlier turns, oldest first. Empty string when there are none."""
    if not messages:
        return ""
    rows = []
    for m in messages:
        who = "Student" if m.role == ChatRole.user else "You"
        text = " ".join(m.text.split())
        if len(text) > HISTORY_CHARS:
            text = text[:HISTORY_CHARS].rstrip() + "…"
        rows.append(f"{who}: {text}")
    return "Earlier conversation, oldest first (context for follow-up questions):\n<conversation>\n" + "\n".join(rows) + "\n</conversation>\n\n"


def chat_history(session: Session, lecture_id: str, limit: int | None = None) -> list[ChatMessage]:
    """Messages oldest first; with `limit`, only the most recent ones."""
    query = select(ChatMessage).where(ChatMessage.lecture_id == lecture_id)
    if limit is None:
        return list(session.exec(query.order_by(col(ChatMessage.id))))
    recent = list(session.exec(query.order_by(col(ChatMessage.id).desc()).limit(limit)))
    return recent[::-1]


def ask(settings: Settings, engine: Engine, lecture_id: str, question: str, *, lang: str | None = None) -> Exchange:
    """Answer `question` and store both turns. Nothing is stored if the AI call fails."""
    q = clean_question(question)
    with Session(engine) as s:
        lec = s.get(Lecture, lecture_id)
        if lec is None:
            raise AskError(404, "Lecture not found")
        segs = list(s.exec(select(Segment).where(Segment.lecture_id == lecture_id).order_by(col(Segment.idx))))
        history = chat_history(s, lecture_id, limit=HISTORY_MESSAGES)
        slides = load_slides(s, lecture_id)
        kind = lec.kind
    if not segs:
        raise AskError(409, "You can ask questions once the transcript is ready.")

    system, context = lecture_prompt_parts(segs, slides, kind)
    answer_language = f"Answer in {LANGUAGE_NAMES[lang]}." if lang in LANGUAGE_NAMES else "Answer in the language the student asks in."
    task = prompts.render("ask", history=render_history(history), question=q, answer_language=answer_language)
    try:
        client = llm.get_llm(settings, engine, interactive=True)
        raw = client.structured(
            llm.Prompt(system, context, task),
            Answer,
            purpose="ask",
            lecture_id=lecture_id,
            effort="low",
            max_tokens=MAX_OUTPUT_TOKENS,
        )
    except llm.LLMError as e:
        raise AskError(502, str(e)) from e
    answer = repair_answer(raw, {seg.idx for seg in segs})

    with Session(engine) as s:
        if s.get(Lecture, lecture_id) is None:  # deleted while the AI was answering
            raise AskError(404, "Lecture not found")
        user = ChatMessage(lecture_id=lecture_id, role=ChatRole.user, text=q)
        reply = ChatMessage(
            lecture_id=lecture_id,
            role=ChatRole.assistant,
            text=" ".join(p.text for p in answer.parts),
            citations_json=_dump_parts(answer.parts),
            covered=answer.covered,
        )
        s.add(user)
        s.flush()  # the question gets the lower id, so history stays in order
        s.add(reply)
        s.commit()
        s.refresh(user)
        s.refresh(reply)
        return Exchange(user, reply)


def parts_of(message: ChatMessage) -> list[AnswerPart]:
    return _PARTS.validate_json(message.citations_json or "[]")


def _dump_parts(parts: list[AnswerPart]) -> str:
    return _PARTS.dump_json(parts).decode()

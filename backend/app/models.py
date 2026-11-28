"""Database tables.

Tables are added in the phase that first needs them (SPEC.md §4):
Phase 1 `Lecture`, `Job`; Phase 2 `Segment`; Phase 4 `Topic`, `LlmCall`; Phase 6 `ChatMessage`; Phase 7 `UserSettings`, `Adaptation`; Phase 8 `Slide`; UI languages: `TextTranslation`.
"""

from datetime import UTC, datetime
from enum import StrEnum
from uuid import uuid4

from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(UTC)


def new_id() -> str:
    return uuid4().hex


class MediaKind(StrEnum):
    video = "video"
    audio = "audio"
    document = "document"  # a PDF: positions are page numbers instead of seconds


class LectureStatus(StrEnum):
    uploaded = "uploaded"  # file saved and probed; processing not started yet
    processing = "processing"
    ready = "ready"
    failed = "failed"


class JobStatus(StrEnum):
    pending = "pending"
    running = "running"
    done = "done"
    failed = "failed"


class Lecture(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    title: str
    original_filename: str
    # Relative to settings.lectures_dir, e.g. "<id>/original.mp4", so the data folder can move.
    media_path: str
    kind: MediaKind
    duration_s: float  # 0 for a PDF
    size_bytes: int
    pages: int | None = None  # PDFs only
    status: LectureStatus = LectureStatus.uploaded
    stage: str | None = None  # current or failed pipeline stage
    error: str | None = None
    language: str | None = None  # detected by Whisper, e.g. "en"
    created_at: datetime = Field(default_factory=utcnow, index=True)


class Job(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    stage: str
    status: JobStatus = JobStatus.pending
    progress: float = 0.0  # 0..1 within the stage
    error: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
    started_at: datetime | None = None
    finished_at: datetime | None = None


class Topic(SQLModel, table=True):
    """A contiguous range of transcript lines. `notes_json` is filled by the notes stage."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    idx: int
    title: str
    one_line: str = ""
    start_seg: int  # first Segment.idx (inclusive)
    end_seg: int  # last Segment.idx (inclusive)
    notes_json: str | None = None  # TopicNotes as JSON


class ChatRole(StrEnum):
    user = "user"
    assistant = "assistant"


class ChatMessage(SQLModel, table=True):
    """One turn of "Ask the lecture". Assistant turns keep their answer as parts
    with cited transcript lines (`citations_json` = [{"text", "lines"}, ...])."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    role: ChatRole
    text: str  # the question, or the whole answer as plain text
    citations_json: str = "[]"
    covered: bool | None = None  # assistant only: does the lecture answer the question?
    created_at: datetime = Field(default_factory=utcnow)


class UserSettings(SQLModel, table=True):
    """Learn It Your Way preferences. One row (id 1): FineLife is a single-user app."""

    id: int = Field(default=1, primary_key=True)
    interest: str = ""  # e.g. "trains"; max 40 characters, used only as an analogy theme
    literal: bool = True  # no idioms or figures of speech
    step_by_step: bool = True  # small numbered steps, shown one at a time
    dyslexia: bool = False  # dyslexia-friendly layout across the whole app
    font_size: int = 100  # percent of the browser's default text size
    tts_rate: float = 1.0  # read-aloud speed
    updated_at: datetime = Field(default_factory=utcnow)


class Adaptation(SQLModel, table=True):
    """A topic re-explained through an interest. Cached by (topic, interest, options)."""

    id: int | None = Field(default=None, primary_key=True)
    topic_id: int = Field(foreign_key="topic.id", index=True, ondelete="CASCADE")
    cache_key: str = Field(index=True)
    interest: str
    literal: bool
    step_by_step: bool
    payload_json: str  # AdaptedTopic as JSON
    created_at: datetime = Field(default_factory=utcnow)


class LlmCall(SQLModel, table=True):
    """One AI API call (Gemini or Claude), for measuring cost."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str | None = Field(default=None, foreign_key="lecture.id", index=True, ondelete="CASCADE")
    purpose: str  # "outline", "notes:3", ...
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float = 0.0
    duration_s: float = 0.0
    stop_reason: str | None = None
    request_id: str | None = None
    created_at: datetime = Field(default_factory=utcnow)


class Slide(SQLModel, table=True):
    """A slide found in a lecture video, with the text the AI model read from it."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    idx: int  # 0-based, in time order
    start_s: float  # first shown
    end_s: float  # last shown (in this appearance)
    line: int  # transcript line it is shown next to; citing this line cites the slide
    title: str = ""
    text: str = ""  # empty if it couldn't be read
    image: str  # file name inside the lecture's slides/ folder


class TextTranslation(SQLModel, table=True):
    """A cached translation of one piece of a lecture's text (note, line, slide, answer)
    into a UI language, so each text is translated once."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    source_hash: str = Field(index=True)  # sha256 of the original text
    lang: str  # "el" | "en"
    text: str


class Segment(SQLModel, table=True):
    """One transcript line. Everything generated later points at `idx`.
    For a PDF lecture it is a line of the document's text, and start_s/end_s
    hold its 0-based page number: "position" means seconds or pages by kind."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    idx: int  # 0-based, in time order
    start_s: float
    end_s: float
    text: str
    words_json: str = "[]"  # [[word, start_s, end_s], ...]

"""Database tables.

Tables are added in the phase that first needs them (SPEC.md §4):
Phase 1 `Lecture`, `Job`; Phase 2 `Segment`; Phase 4 `Topic`, `LlmCall`.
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
    duration_s: float
    size_bytes: int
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


class Segment(SQLModel, table=True):
    """One transcript line. Everything generated later points at `idx`."""

    id: int | None = Field(default=None, primary_key=True)
    lecture_id: str = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    idx: int  # 0-based, in time order
    start_s: float
    end_s: float
    text: str
    words_json: str = "[]"  # [[word, start_s, end_s], ...]

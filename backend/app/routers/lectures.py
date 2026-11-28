"""Lecture routes: upload, list, get, delete, retry, media (HTTP Range), transcript, notes, usage."""

from collections import defaultdict
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import Session, col, select

from app import storage
from app.config import Settings, get_settings
from app.db import get_session
from app.jobs import Worker
from app.media import MediaError, probe
from app.llm.schemas import TopicNotes
from app.models import Job, JobStatus, Lecture, LectureStatus, LlmCall, MediaKind, Segment, Topic, new_id
from app.pipeline import PIPELINE

router = APIRouter(prefix="/api/lectures", tags=["lectures"])

MEDIA_TYPES = {
    "mp4": "video/mp4", "m4v": "video/mp4", "mov": "video/quicktime",
    "webm": "video/webm", "mkv": "video/x-matroska",
    "mp3": "audio/mpeg", "m4a": "audio/mp4", "aac": "audio/aac", "wav": "audio/wav",
    "ogg": "audio/ogg", "oga": "audio/ogg", "flac": "audio/flac", "aiff": "audio/aiff", "aif": "audio/aiff",
}

STAGE_ORDER = {s.name: i for i, s in enumerate(PIPELINE)}
STAGE_LABEL = {s.name: s.label for s in PIPELINE}


def get_worker(request: Request) -> Worker:
    return request.app.state.worker


# ---------- response models ----------

class JobOut(BaseModel):
    stage: str
    label: str
    status: JobStatus
    progress: float
    error: str | None


class LectureOut(BaseModel):
    id: str
    title: str
    original_filename: str
    kind: MediaKind
    duration_s: float
    size_bytes: int
    status: LectureStatus
    stage: str | None
    error: str | None
    language: str | None
    created_at: datetime
    media_url: str
    jobs: list[JobOut]

    @classmethod
    def of(cls, lec: Lecture, jobs: list[Job]) -> "LectureOut":
        ordered = sorted(jobs, key=lambda j: STAGE_ORDER.get(j.stage, len(STAGE_ORDER)))
        return cls(
            **lec.model_dump(exclude={"media_path"}),
            media_url=f"/api/lectures/{lec.id}/media",
            jobs=[
                JobOut(stage=j.stage, label=STAGE_LABEL.get(j.stage, j.stage), status=j.status, progress=j.progress, error=j.error)
                for j in ordered
            ],
        )


class SegmentOut(BaseModel):
    idx: int
    start_s: float
    end_s: float
    text: str


class TranscriptOut(BaseModel):
    lecture_id: str
    language: str | None
    segments: list[SegmentOut]


class TopicOut(BaseModel):
    idx: int
    title: str
    one_line: str
    start_seg: int
    end_seg: int
    start_s: float
    end_s: float
    notes: TopicNotes | None  # None until the notes stage has written this topic


class NotesOut(BaseModel):
    lecture_id: str
    topics: list[TopicOut]


class UsageOut(BaseModel):
    calls: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    cost_usd: float


# ---------- helpers ----------

def _title(title: str | None, filename: str) -> str:
    t = (title or "").strip() or Path(filename).stem.replace("_", " ").strip() or "Untitled lecture"
    return t[:200]


def _get_or_404(session: Session, lecture_id: str) -> Lecture:
    lec = session.get(Lecture, lecture_id)
    if lec is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lecture not found")
    return lec


def _jobs_for(session: Session, lecture_ids: list[str]) -> dict[str, list[Job]]:
    by_lecture: dict[str, list[Job]] = defaultdict(list)
    if lecture_ids:
        for job in session.exec(select(Job).where(col(Job.lecture_id).in_(lecture_ids))):
            by_lecture[job.lecture_id].append(job)
    return by_lecture


def _out(session: Session, lec: Lecture) -> LectureOut:
    return LectureOut.of(lec, _jobs_for(session, [lec.id])[lec.id])


# ---------- routes ----------

@router.post("", status_code=status.HTTP_201_CREATED)
def upload_lecture(
    file: UploadFile,
    title: str | None = Form(default=None),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    worker: Worker = Depends(get_worker),
) -> LectureOut:
    filename = (file.filename or "").strip()
    if not storage.is_allowed(filename):
        allowed = ", ".join(sorted(storage.ALLOWED_EXTENSIONS))
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, f"Unsupported file type. Allowed: {allowed}")

    ext = storage.extension_of(filename)
    lecture_id = new_id()
    try:
        path, size = storage.save_original(settings.lectures_dir, lecture_id, file.file, ext, settings.max_upload_bytes)
    except storage.UploadTooLarge as e:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, str(e)) from e

    try:
        info = probe(path)
        lec = Lecture(
            id=lecture_id,
            title=_title(title, filename),
            original_filename=filename[:255],
            media_path=f"{lecture_id}/{path.name}",
            kind=MediaKind(info.kind),
            duration_s=info.duration_s,
            size_bytes=size,
        )
        session.add(lec)
        session.commit()
    except MediaError as e:
        storage.delete_lecture_files(settings.lectures_dir, lecture_id)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    except BaseException:
        storage.delete_lecture_files(settings.lectures_dir, lecture_id)
        raise

    worker.enqueue(lecture_id)
    session.expire_all()
    return _out(session, _get_or_404(session, lecture_id))


@router.get("")
def list_lectures(session: Session = Depends(get_session)) -> list[LectureOut]:
    rows = session.exec(select(Lecture).order_by(col(Lecture.created_at).desc())).all()
    jobs = _jobs_for(session, [r.id for r in rows])
    return [LectureOut.of(r, jobs[r.id]) for r in rows]


@router.get("/{lecture_id}")
def get_lecture(lecture_id: str, session: Session = Depends(get_session)) -> LectureOut:
    return _out(session, _get_or_404(session, lecture_id))


@router.post("/{lecture_id}/retry")
def retry_lecture(
    lecture_id: str,
    session: Session = Depends(get_session),
    worker: Worker = Depends(get_worker),
) -> LectureOut:
    lec = _get_or_404(session, lecture_id)
    if lec.status != LectureStatus.failed:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Only failed lectures can be retried (this one is {lec.status}).")
    worker.retry(lecture_id)
    session.expire_all()
    return _out(session, _get_or_404(session, lecture_id))


@router.delete("/{lecture_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lecture(
    lecture_id: str,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    worker: Worker = Depends(get_worker),
) -> Response:
    lec = _get_or_404(session, lecture_id)
    worker.cancel(lecture_id)  # stops processing at its next progress report
    session.delete(lec)
    session.commit()
    storage.delete_lecture_files(settings.lectures_dir, lecture_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{lecture_id}/media")
def lecture_media(
    lecture_id: str,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    lec = _get_or_404(session, lecture_id)
    root = settings.lectures_dir.resolve()
    path = (root / lec.media_path).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Media file missing")
    media_type = MEDIA_TYPES.get(storage.extension_of(path.name), "application/octet-stream")
    # No filename => served inline (playable in <video>/<audio>). FileResponse handles Range -> 206.
    return FileResponse(path, media_type=media_type)


@router.get("/{lecture_id}/transcript")
def lecture_transcript(lecture_id: str, session: Session = Depends(get_session)) -> TranscriptOut:
    lec = _get_or_404(session, lecture_id)
    rows = session.exec(select(Segment).where(Segment.lecture_id == lecture_id).order_by(col(Segment.idx))).all()
    return TranscriptOut(
        lecture_id=lecture_id,
        language=lec.language,
        segments=[SegmentOut(idx=r.idx, start_s=r.start_s, end_s=r.end_s, text=r.text) for r in rows],
    )


@router.get("/{lecture_id}/notes")
def lecture_notes(lecture_id: str, session: Session = Depends(get_session)) -> NotesOut:
    _get_or_404(session, lecture_id)
    topics = session.exec(select(Topic).where(Topic.lecture_id == lecture_id).order_by(col(Topic.idx))).all()
    times = {
        s.idx: (s.start_s, s.end_s)
        for s in session.exec(select(Segment).where(Segment.lecture_id == lecture_id))
    }
    return NotesOut(
        lecture_id=lecture_id,
        topics=[
            TopicOut(
                idx=t.idx,
                title=t.title,
                one_line=t.one_line,
                start_seg=t.start_seg,
                end_seg=t.end_seg,
                start_s=times.get(t.start_seg, (0.0, 0.0))[0],
                end_s=times.get(t.end_seg, (0.0, 0.0))[1],
                notes=TopicNotes.model_validate_json(t.notes_json) if t.notes_json else None,
            )
            for t in topics
        ],
    )


@router.get("/{lecture_id}/usage")
def lecture_usage(lecture_id: str, session: Session = Depends(get_session)) -> UsageOut:
    """AI tokens and cost spent on this lecture (all calls, including retries).
    `cost_usd` is the paid-tier list price; on Gemini's free tier you pay nothing."""
    _get_or_404(session, lecture_id)
    rows = session.exec(select(LlmCall).where(LlmCall.lecture_id == lecture_id)).all()
    return UsageOut(
        calls=len(rows),
        input_tokens=sum(r.input_tokens for r in rows),
        output_tokens=sum(r.output_tokens for r in rows),
        cache_read_tokens=sum(r.cache_read_tokens for r in rows),
        cache_write_tokens=sum(r.cache_write_tokens for r in rows),
        cost_usd=round(sum(r.cost_usd for r in rows), 4),
    )

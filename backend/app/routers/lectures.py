"""Lecture routes: upload, list, get, delete, retry, media (HTTP Range), transcript, notes, usage, Ask."""

from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlmodel import Session, col, select

from app import ask as ask_lecture
from app import document, storage
from app.translate import Lang, source_language, translate_texts
from app.config import Settings, get_settings
from app.db import get_engine, get_session
from app.jobs import Worker
from app.media import MediaError, probe
from app.llm.schemas import AnswerPart, TopicNotes
from app.models import ChatMessage, ChatRole, Job, Slide, JobStatus, Lecture, LectureStatus, LlmCall, MediaKind, Segment, Topic, new_id
from app.pipeline import PIPELINE

router = APIRouter(prefix="/api/lectures", tags=["lectures"])

MEDIA_TYPES = {
    "mp4": "video/mp4", "m4v": "video/mp4", "mov": "video/quicktime",
    "webm": "video/webm", "mkv": "video/x-matroska",
    "mp3": "audio/mpeg", "m4a": "audio/mp4", "aac": "audio/aac", "wav": "audio/wav",
    "ogg": "audio/ogg", "oga": "audio/ogg", "flac": "audio/flac", "aiff": "audio/aiff", "aif": "audio/aiff",
    "pdf": "application/pdf",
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
    started_at: datetime | None  # UTC; the UI shows how long a running stage has taken


def _utc(dt: datetime | None) -> datetime | None:
    """SQLite drops the timezone; stored times are UTC."""
    return dt.replace(tzinfo=UTC) if dt is not None and dt.tzinfo is None else dt


class LectureOut(BaseModel):
    id: str
    title: str
    original_filename: str
    kind: MediaKind
    duration_s: float  # 0 for a PDF
    size_bytes: int
    pages: int | None  # PDFs only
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
                JobOut(
                    stage=j.stage, label=STAGE_LABEL.get(j.stage, j.stage), status=j.status,
                    progress=j.progress, error=j.error, started_at=_utc(j.started_at),
                )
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
    translation_error: str | None = None  # set if `lang` was asked for and some lines stayed untranslated


class TopicOut(BaseModel):
    id: int  # for /api/topics/{id}/... routes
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
    translation_error: str | None = None  # set if `lang` was asked for and some texts stayed untranslated


class UsageOut(BaseModel):
    calls: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    cost_usd: float


class SlideOut(BaseModel):
    idx: int
    start_s: float
    end_s: float
    line: int  # the transcript line it is shown next to (what citations point at)
    title: str
    text: str
    image_url: str


class AskIn(BaseModel):
    question: str = Field(max_length=ask_lecture.MAX_QUESTION_CHARS + 100)  # trimmed and checked again in ask.py
    lang: Lang | None = None  # the language to answer in (the UI language); default: the question's


class ChatMessageOut(BaseModel):
    id: int
    role: ChatRole
    text: str
    covered: bool | None  # assistant only
    parts: list[AnswerPart]  # assistant only: the answer with cited transcript lines
    created_at: datetime

    @classmethod
    def of(cls, m: ChatMessage) -> "ChatMessageOut":
        assert m.id is not None
        return cls(id=m.id, role=m.role, text=m.text, covered=m.covered, parts=ask_lecture.parts_of(m), created_at=m.created_at)


class AskOut(BaseModel):
    question: ChatMessageOut
    answer: ChatMessageOut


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
        if ext == "pdf":
            kind, duration, pages = MediaKind.document, 0.0, document.page_count(path)
        else:
            info = probe(path)
            kind, duration, pages = MediaKind(info.kind), info.duration_s, None
        lec = Lecture(
            id=lecture_id,
            title=_title(title, filename),
            original_filename=filename[:255],
            media_path=f"{lecture_id}/{path.name}",
            kind=kind,
            duration_s=duration,
            size_bytes=size,
            pages=pages,
        )
        session.add(lec)
        session.commit()
    except (MediaError, document.DocumentError) as e:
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
def lecture_transcript(
    lecture_id: str,
    lang: Lang | None = None,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> TranscriptOut:
    """`lang`: show the lines in this language (translated with the AI model, cached)."""
    lec = _get_or_404(session, lecture_id)
    rows = session.exec(select(Segment).where(Segment.lecture_id == lecture_id).order_by(col(Segment.idx))).all()
    texts, error = [r.text for r in rows], None
    if lang and rows:
        result = translate_texts(settings, get_engine(), lecture_id, texts, lang, source_language(lec.language, texts[:80]))
        texts, error = result.texts, result.error
    return TranscriptOut(
        lecture_id=lecture_id,
        language=lec.language,
        segments=[SegmentOut(idx=r.idx, start_s=r.start_s, end_s=r.end_s, text=text) for r, text in zip(rows, texts, strict=True)],
        translation_error=error,
    )


def _notes_strings(n: TopicNotes) -> list[str]:
    out = [n.summary]
    out += [k.text for k in n.key_points]
    for g in n.glossary:
        out += [g.term, g.definition]
    for f in n.flashcards:
        out += [f.front, f.back]
    for q in n.quiz:
        out += [q.question, *q.options, q.explanation]
    return out


def _with_strings(n: TopicNotes, texts: list[str]) -> TopicNotes:
    """`n` with its strings replaced, in the order of _notes_strings (structure and line numbers unchanged)."""
    it = iter(texts)
    c = n.model_copy(deep=True)
    c.summary = next(it)
    for k in c.key_points:
        k.text = next(it)
    for g in c.glossary:
        g.term, g.definition = next(it), next(it)
    for f in c.flashcards:
        f.front, f.back = next(it), next(it)
    for q in c.quiz:
        q.question = next(it)
        q.options = [next(it) for _ in q.options]
        q.explanation = next(it)
    return c


@router.get("/{lecture_id}/notes")
def lecture_notes(
    lecture_id: str,
    lang: Lang | None = None,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> NotesOut:
    """`lang`: show the notes in this language (translated with the AI model, cached)."""
    lec = _get_or_404(session, lecture_id)
    topics = session.exec(select(Topic).where(Topic.lecture_id == lecture_id).order_by(col(Topic.idx))).all()
    segs = list(session.exec(select(Segment).where(Segment.lecture_id == lecture_id)))
    times = {s.idx: (s.start_s, s.end_s) for s in segs}
    out = [
        TopicOut(
            id=t.id,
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
    ]
    error = None
    if lang and out:
        strings: list[str] = []
        for t in out:
            strings += [t.title, t.one_line, *(_notes_strings(t.notes) if t.notes else [])]
        source = source_language(lec.language, [s.text for s in segs[:80]])
        result = translate_texts(settings, get_engine(), lecture_id, strings, lang, source)
        it = iter(result.texts)
        for t in out:
            t.title, t.one_line = next(it), next(it)
            if t.notes:
                n = len(_notes_strings(t.notes))
                t.notes = _with_strings(t.notes, [next(it) for _ in range(n)])
        error = result.error
    return NotesOut(lecture_id=lecture_id, topics=out, translation_error=error)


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


@router.get("/{lecture_id}/pages/{page}/image")
def page_image(
    lecture_id: str,
    page: int,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    """A PDF lecture's page (0-based), rendered when the PDF was read."""
    lec = _get_or_404(session, lecture_id)
    if lec.kind != MediaKind.document or page < 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Page not found")
    folder = (settings.lectures_dir / lecture_id / "pages").resolve()
    path = (folder / document.page_image_name(page)).resolve()
    if not path.is_relative_to(folder) or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Page not found")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


# ---------- slides ----------

@router.get("/{lecture_id}/slides")
def lecture_slides(
    lecture_id: str,
    lang: Lang | None = None,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> list[SlideOut]:
    """`lang`: slide titles and text in this language (translated, cached; originals if that fails)."""
    lec = _get_or_404(session, lecture_id)
    rows = session.exec(select(Slide).where(Slide.lecture_id == lecture_id).order_by(col(Slide.idx))).all()
    texts = [x for r in rows for x in (r.title, r.text)]
    if lang and rows:
        texts = translate_texts(settings, get_engine(), lecture_id, texts, lang, source_language(lec.language, texts)).texts
    return [
        SlideOut(idx=r.idx, start_s=r.start_s, end_s=r.end_s, line=r.line, title=texts[2 * i], text=texts[2 * i + 1],
                 image_url=f"/api/lectures/{lecture_id}/slides/{r.idx}/image")
        for i, r in enumerate(rows)
    ]


@router.get("/{lecture_id}/slides/{idx}/image")
def slide_image(
    lecture_id: str,
    idx: int,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    row = session.exec(select(Slide).where(Slide.lecture_id == lecture_id, Slide.idx == idx)).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Slide not found")
    folder = (settings.lectures_dir / lecture_id / "slides").resolve()
    path = (folder / row.image).resolve()
    if not path.is_relative_to(folder) or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Slide image missing")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


# ---------- Ask the lecture ----------

@router.get("/{lecture_id}/chat")
def lecture_chat(
    lecture_id: str,
    lang: Lang | None = None,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> list[ChatMessageOut]:
    """`lang`: earlier questions and answers in this language (translated, cached)."""
    _get_or_404(session, lecture_id)
    out = [ChatMessageOut.of(m) for m in ask_lecture.chat_history(session, lecture_id)]
    if lang and out:
        texts = [x for m in out for x in (m.text, *(p.text for p in m.parts))]
        result = translate_texts(settings, get_engine(), lecture_id, texts, lang, "other")
        it = iter(result.texts)
        for m in out:
            m.text = next(it)
            for p in m.parts:
                p.text = next(it)
    return out


@router.post("/{lecture_id}/ask")
def ask_question(body: AskIn, lecture_id: str, settings: Settings = Depends(get_settings)) -> AskOut:
    """Answer a question from the transcript. Takes a few seconds (one AI call);
    the whole answer is returned at once. Both turns are saved to the chat."""
    try:
        exchange = ask_lecture.ask(settings, get_engine(), lecture_id, body.question, lang=body.lang)
    except ask_lecture.AskError as e:
        raise HTTPException(e.status, str(e)) from e
    return AskOut(question=ChatMessageOut.of(exchange.question), answer=ChatMessageOut.of(exchange.answer))


@router.delete("/{lecture_id}/chat", status_code=status.HTTP_204_NO_CONTENT)
def clear_chat(lecture_id: str, session: Session = Depends(get_session)) -> Response:
    _get_or_404(session, lecture_id)
    for m in session.exec(select(ChatMessage).where(ChatMessage.lecture_id == lecture_id)):
        session.delete(m)
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

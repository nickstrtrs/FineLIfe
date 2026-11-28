"""Lecture routes: upload, list, get, delete, media streaming (HTTP Range)."""

from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from app import storage
from app.config import Settings, get_settings
from app.db import get_session
from app.media import MediaError, probe
from app.models import Lecture, LectureStatus, MediaKind, new_id

router = APIRouter(prefix="/api/lectures", tags=["lectures"])

MEDIA_TYPES = {
    "mp4": "video/mp4", "m4v": "video/mp4", "mov": "video/quicktime",
    "webm": "video/webm", "mkv": "video/x-matroska",
    "mp3": "audio/mpeg", "m4a": "audio/mp4", "aac": "audio/aac", "wav": "audio/wav",
    "ogg": "audio/ogg", "oga": "audio/ogg", "flac": "audio/flac", "aiff": "audio/aiff", "aif": "audio/aiff",
}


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
    created_at: datetime
    media_url: str

    @classmethod
    def of(cls, lec: Lecture) -> "LectureOut":
        return cls(**lec.model_dump(exclude={"media_path"}), media_url=f"/api/lectures/{lec.id}/media")


def _title(title: str | None, filename: str) -> str:
    t = (title or "").strip() or Path(filename).stem.replace("_", " ").strip() or "Untitled lecture"
    return t[:200]


def _get_or_404(session: Session, lecture_id: str) -> Lecture:
    lec = session.get(Lecture, lecture_id)
    if lec is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lecture not found")
    return lec


@router.post("", status_code=status.HTTP_201_CREATED)
def upload_lecture(
    file: UploadFile,
    title: str | None = Form(default=None),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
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
        session.refresh(lec)
    except MediaError as e:
        storage.delete_lecture_files(settings.lectures_dir, lecture_id)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    except BaseException:
        storage.delete_lecture_files(settings.lectures_dir, lecture_id)
        raise
    return LectureOut.of(lec)


@router.get("")
def list_lectures(session: Session = Depends(get_session)) -> list[LectureOut]:
    rows = session.exec(select(Lecture).order_by(Lecture.created_at.desc())).all()
    return [LectureOut.of(r) for r in rows]


@router.get("/{lecture_id}")
def get_lecture(lecture_id: str, session: Session = Depends(get_session)) -> LectureOut:
    return LectureOut.of(_get_or_404(session, lecture_id))


@router.delete("/{lecture_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lecture(
    lecture_id: str,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> Response:
    lec = _get_or_404(session, lecture_id)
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

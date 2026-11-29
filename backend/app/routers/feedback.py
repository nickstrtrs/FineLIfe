"""Lecture feedback: 1-3 stars per lecture, appended to data/feedback.json."""

import json
import threading
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.config import Settings, get_settings
from app.db import get_session
from app.models import Lecture, utcnow

router = APIRouter(prefix="/api/feedback", tags=["feedback"])

_lock = threading.Lock()  # one write at a time, so two ratings can't overwrite each other


class FeedbackIn(BaseModel):
    lecture_id: str = Field(min_length=1, max_length=64)
    rating: int = Field(ge=1, le=3)


class FeedbackOut(FeedbackIn):
    lecture_title: str
    created_at: datetime


def feedback_path(settings: Settings) -> Path:
    return settings.data_dir / "feedback.json"


@router.post("", status_code=status.HTTP_201_CREATED)
def add_feedback(body: FeedbackIn, session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> FeedbackOut:
    lec = session.get(Lecture, body.lecture_id)
    if lec is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lecture not found")
    entry = FeedbackOut(lecture_id=lec.id, lecture_title=lec.title, rating=body.rating, created_at=utcnow())

    path = feedback_path(settings)
    with _lock:
        entries = json.loads(path.read_text("utf-8")) if path.exists() else []
        entries.append(entry.model_dump(mode="json"))
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(entries, indent=2, ensure_ascii=False), "utf-8")
        tmp.replace(path)  # never leaves a half-written file
    return entry

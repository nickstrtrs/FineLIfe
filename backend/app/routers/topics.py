"""Topic routes: Learn It Your Way (re-explain a topic through the student's interest)."""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from app import adapt
from app.config import Settings, get_settings
from app.db import get_engine, get_session
from app.llm.schemas import AdaptedTopic
from app.routers.settings import load_settings
from app.translate import Lang

router = APIRouter(prefix="/api/topics", tags=["topics"])


class AdaptIn(BaseModel):
    """Options left out are taken from the saved settings."""

    interest: str | None = Field(default=None, max_length=200)
    literal: bool | None = None
    step_by_step: bool | None = None
    regenerate: bool = False  # skip the cache and write a new explanation
    lang: Lang | None = None  # the language to write in (the UI language)


class AdaptOut(AdaptedTopic):
    topic_id: int
    interest: str
    literal: bool
    step_by_step: bool
    cached: bool
    created_at: datetime


@router.post("/{topic_id}/adapt")
def adapt_topic(
    topic_id: int,
    body: AdaptIn,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> AdaptOut:
    """Return the cached explanation for these options, or write one (one or two AI calls)."""
    saved = load_settings(session)
    opts = adapt.AdaptOptions(
        interest=body.interest if body.interest is not None else saved.interest,
        literal=body.literal if body.literal is not None else saved.literal,
        step_by_step=body.step_by_step if body.step_by_step is not None else saved.step_by_step,
        lang=body.lang,
    )
    session.close()  # don't hold a database connection during the AI call
    try:
        result = adapt.adapt_topic(settings, get_engine(), topic_id, opts, regenerate=body.regenerate)
    except adapt.AdaptError as e:
        raise HTTPException(e.status, str(e)) from e
    row = result.row
    return AdaptOut(
        **result.adapted.model_dump(),
        topic_id=row.topic_id,
        interest=row.interest,
        literal=row.literal,
        step_by_step=row.step_by_step,
        cached=result.cached,
        created_at=row.created_at,
    )

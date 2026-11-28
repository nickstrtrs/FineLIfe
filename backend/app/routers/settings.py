"""Learn It Your Way settings: one row, read and replaced as a whole."""

from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlmodel import Session

from app.adapt import MAX_INTEREST_CHARS
from app.db import get_session
from app.models import UserSettings, utcnow

router = APIRouter(prefix="/api/settings", tags=["settings"])

FONT_SIZES = (100, 115, 130, 150)


class SettingsIn(BaseModel):
    interest: str = Field(default="", max_length=200)  # trimmed, then checked against MAX_INTEREST_CHARS
    literal: bool = True
    step_by_step: bool = True
    dyslexia: bool = False
    font_size: int = 100
    tts_rate: float = Field(default=1.0, ge=0.5, le=2.0)

    @field_validator("interest")
    @classmethod
    def _interest(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) > MAX_INTEREST_CHARS:
            raise ValueError(f"Keep the interest to {MAX_INTEREST_CHARS} characters or fewer.")
        return v

    @field_validator("font_size")
    @classmethod
    def _font_size(cls, v: int) -> int:
        if v not in FONT_SIZES:
            raise ValueError(f"Text size must be one of {', '.join(map(str, FONT_SIZES))} (percent).")
        return v


class SettingsOut(SettingsIn):
    updated_at: datetime


def load_settings(session: Session) -> UserSettings:
    return session.get(UserSettings, 1) or UserSettings()


@router.get("")
def get_settings_route(session: Session = Depends(get_session)) -> SettingsOut:
    return SettingsOut.model_validate(load_settings(session), from_attributes=True)


@router.put("")
def put_settings(body: SettingsIn, session: Session = Depends(get_session)) -> SettingsOut:
    row = session.get(UserSettings, 1) or UserSettings(id=1)
    for field, value in body.model_dump().items():
        setattr(row, field, value)
    row.updated_at = utcnow()
    session.add(row)
    session.commit()
    session.refresh(row)
    return SettingsOut.model_validate(row, from_attributes=True)

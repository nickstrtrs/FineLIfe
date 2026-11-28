"""Small AI helpers for the profile page.

- /interest: what the student said about an interest -> one word.
- /accessibility: the student's own description of what makes studying hard -> display
  settings. This text is sensitive (it can be health information): it is sent to the AI
  model only for this request and is never stored or logged here.
"""

import json
import re

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.config import Settings, get_settings
from app.db import get_engine
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import A11ySuggestion, InterestWord
from app.translate import LANGUAGE_NAMES, Lang

router = APIRouter(prefix="/api/assist", tags=["assist"])


class InterestIn(BaseModel):
    said: str = Field(min_length=1, max_length=500)
    lang: Lang = "el"


class InterestOut(BaseModel):
    interest: str  # empty if what was said doesn't name an interest


class A11yIn(BaseModel):
    said: str = Field(min_length=1, max_length=2000)
    lang: Lang = "el"
    current: dict[str, float | bool | str] = Field(default_factory=dict, description="The student's current settings")


def _call(settings: Settings, prompt_name: str, schema, purpose: str, **values):
    try:
        client = llm.get_llm(settings, get_engine(), interactive=True)
        return client.structured(
            llm.Prompt(prompts.load("assist_system"), "",
                       prompts.render(prompt_name, **values)),
            schema, purpose=purpose, lecture_id=None, effort="low", max_tokens=4000,
        )
    except llm.LLMError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e


@router.post("/interest")
def interest_word(body: InterestIn, settings: Settings = Depends(get_settings)) -> InterestOut:
    said = " ".join(body.said.split())
    result = _call(settings, "interest", InterestWord, "assist:interest", said=said, language=LANGUAGE_NAMES[body.lang])
    word = re.sub(r"[\"“”«».,;:!?()\[\]{}<>]", "", result.interest).strip()
    return InterestOut(interest=" ".join(word.split()[:3])[:40])


def _clamp(v: float, lo: float, hi: float) -> float:
    return round(min(hi, max(lo, v)), 2)


@router.post("/accessibility")
def accessibility_settings(body: A11yIn, settings: Settings = Depends(get_settings)) -> A11ySuggestion:
    said = " ".join(body.said.split())
    current = json.dumps(body.current, ensure_ascii=False)[:2000]
    s = _call(settings, "a11y", A11ySuggestion, "assist:accessibility", said=said, current=current, language=LANGUAGE_NAMES[body.lang])
    return s.model_copy(update={
        "text_scale": _clamp(s.text_scale, 1, 2),
        "line_height": _clamp(s.line_height, 1.5, 2.5),
        "letter_spacing": _clamp(s.letter_spacing, 0, 0.2),
        "word_spacing": _clamp(s.word_spacing, 0, 0.3),
        "paragraph_spacing": _clamp(s.paragraph_spacing, 1, 2.5),
        "tts_rate": _clamp(s.tts_rate, 0.5, 2),
        "summary": " ".join(s.summary.split())[:400],
    })

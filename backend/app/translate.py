"""Showing a lecture's text in the student's UI language (Greek or English).

Notes, transcript, slides and chat are written in the lecture's own language. When the
UI language differs, texts are translated by the AI model in batches and cached per
lecture (`TextTranslation`), so each text is translated once. Line numbers, times and
all structure stay as they are; only the strings change.

Failures never hide content: untranslated texts are returned as they were and the
caller reports the problem.
"""

import hashlib
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.config import Settings
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import Translations
from app.models import TextTranslation

log = logging.getLogger(__name__)

Lang = Literal["el", "en"]
LANGUAGE_NAMES: dict[str, str] = {"el": "Greek", "en": "English"}
MAX_BATCH_ITEMS = 40  # smaller batches: fewer dropped or merged items
MAX_BATCH_CHARS = 6000
MISALIGNED = "The AI model's translation didn't line up with the original."


def greek_share(text: str) -> float:
    """Share of letters that are Greek (0..1)."""
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return 0.0
    return sum(1 for c in letters if "Ͱ" <= c <= "Ͽ" or "ἀ" <= c <= "῿") / len(letters)


def source_language(known: str | None, sample: list[str]) -> str:
    """The lecture's language: Whisper's guess for recordings, a Greek-letter check otherwise."""
    if known:
        return known
    text = " ".join(sample)[:4000]
    return "el" if greek_share(text) > 0.3 else "other"


def _hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _needs_translation(text: str, lang: str, source: str) -> bool:
    """Decided per text, not per lecture: generated notes can mix languages (a Greek lecture's
    card written in English, an English lecture's term in Greek), and every text must end up
    in the UI language."""
    if not any(c.isalpha() for c in text):
        return False  # numbers, formulas, symbols
    share = greek_share(text)
    if lang == "el":
        if share > 0.5:
            return False  # already Greek
        # In a Greek lecture, a short Latin-script text is usually a term or acronym ("TCP", "Three-way handshake").
        return not (source == "el" and len(text.split()) < 3)
    # English UI
    if share > 0.2:
        return True  # Greek text
    return source not in ("en", "el")  # an unknown or other language: let the model decide (it returns English unchanged)


@dataclass
class TranslationResult:
    texts: list[str]
    error: str | None = None  # set if some texts couldn't be translated


def translate_texts(settings: Settings, engine: Engine, lecture_id: str, texts: list[str], lang: str, source: str) -> TranslationResult:
    """`texts` in `lang`, same length and order. Cached; never raises for AI failures."""
    out = list(texts)
    todo = sorted({t for t in texts if _needs_translation(t, lang, source)})
    if not todo:
        return TranslationResult(out)

    by_hash = {_hash(t): t for t in todo}
    done: dict[str, str] = {}
    with Session(engine) as s:
        rows = s.exec(
            select(TextTranslation).where(
                TextTranslation.lecture_id == lecture_id,
                TextTranslation.lang == lang,
                col(TextTranslation.source_hash).in_(list(by_hash)),
            )
        ).all()
    for r in rows:
        done[by_hash[r.source_hash]] = r.text

    missing = [t for t in todo if t not in done]
    error = None
    if missing:
        batches: list[list[str]] = [[]]
        size = 0
        for t in missing:
            if batches[-1] and (len(batches[-1]) >= MAX_BATCH_ITEMS or size + len(t) > MAX_BATCH_CHARS):
                batches.append([])
                size = 0
            batches[-1].append(t)
            size += len(t)
        try:
            client = llm.get_llm(settings, engine, interactive=True)
        except llm.LLMError as e:
            return TranslationResult(out, str(e))

        def call(batch: list[str]) -> list[str] | str:
            task = prompts.render(
                "translate", language=LANGUAGE_NAMES[lang], count=len(batch), items=json.dumps(batch, ensure_ascii=False)
            )
            try:
                result = client.structured(
                    llm.Prompt(prompts.load("translate_system"), "", task), Translations,
                    purpose=f"translate:{lang}", lecture_id=lecture_id, effort="low", max_tokens=16_000,
                )
            except llm.LLMError as e:
                return str(e)
            if len(result.items) != len(batch):
                log.warning("Translation returned %d items for %d", len(result.items), len(batch))
                return MISALIGNED
            return [x.strip() or orig for x, orig in zip(result.items, batch, strict=True)]

        def run(batch: list[str]) -> list[str | None] | str:
            """Translated items (None where one couldn't be), or the error if none could.
            A misaligned answer is retried in halves, so one dropped item doesn't leave the
            whole batch (and the page) half in another language."""
            result = call(batch)
            if not isinstance(result, str):
                return list(result)
            if result != MISALIGNED or len(batch) == 1:
                return result
            mid = len(batch) // 2
            parts = [run(batch[:mid]), run(batch[mid:])]
            if all(isinstance(p, str) for p in parts):
                return MISALIGNED
            out: list[str | None] = []
            for part, half in zip(parts, (batch[:mid], batch[mid:]), strict=True):
                out += [None] * len(half) if isinstance(part, str) else part
            return out

        with ThreadPoolExecutor(max_workers=max(1, settings.parallel_calls)) as pool:
            results = list(pool.map(run, batches))
        new_rows = []
        for batch, result in zip(batches, results, strict=True):
            if isinstance(result, str):
                error = result
                continue
            for orig, translated in zip(batch, result, strict=True):
                if translated is None:
                    error = MISALIGNED
                    continue
                done[orig] = translated
                new_rows.append(TextTranslation(lecture_id=lecture_id, source_hash=_hash(orig), lang=lang, text=translated))
        if new_rows:
            try:
                with Session(engine) as s:
                    s.add_all(new_rows)
                    s.commit()
            except Exception:  # lecture deleted meanwhile, etc.: the translation is still returned
                log.exception("Could not cache translations")

    return TranslationResult([done.get(t, t) for t in texts], error)

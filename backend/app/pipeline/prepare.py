"""Stages 1-2: make the media browser-playable, then extract Whisper-ready audio."""

from pathlib import Path

from app.jobs import StageContext, StageError
from app.media import MediaError, extract_audio, make_playable, needs_transcode, probe
from app.models import Lecture

AUDIO_FILE = "audio.wav"


def _original(folder: Path) -> Path:
    found = sorted(folder.glob("original.*"))
    if not found:
        raise StageError("The uploaded file is missing. Please delete this lecture and upload it again.")
    return found[0]


def _lecture(ctx: StageContext) -> Lecture:
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            raise StageError("Lecture not found")
        return lec


def prepare_media(ctx: StageContext) -> None:
    """Probe the original; transcode to MP4/M4A only if browsers can't play it."""
    original = _original(ctx.dir)
    for old in ctx.dir.glob("playable.*"):  # idempotent re-runs
        old.unlink()
    try:
        info = probe(original)
        playable = make_playable(original, ctx.dir, info, ctx.report) if needs_transcode(info, original.suffix) else original
    except MediaError as e:
        raise StageError(str(e)) from e

    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            return
        lec.media_path = f"{ctx.lecture_id}/{playable.name}"
        lec.duration_s = info.duration_s
        s.add(lec)
        s.commit()


def extract_lecture_audio(ctx: StageContext) -> None:
    lec = _lecture(ctx)
    try:
        extract_audio(_original(ctx.dir), ctx.dir / AUDIO_FILE, lec.duration_s, ctx.report)
    except MediaError as e:
        raise StageError(str(e)) from e

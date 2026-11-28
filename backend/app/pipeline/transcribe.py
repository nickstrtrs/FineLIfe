"""Stage 3: Whisper transcription -> cleaned `Segment` rows."""

import json
import wave
from dataclasses import replace
from pathlib import Path

import numpy as np
from sqlmodel import delete

from app.jobs import StageContext, StageError
from app.models import Lecture, Segment
from app.pipeline.prepare import AUDIO_FILE
from app.transcribe import TranscriptSegment, get_transcriber

MAX_REPEATS = 2  # identical consecutive lines kept; more is a Whisper repetition loop
MIN_SEGMENT_S = 0.05
# Whisper invents text ("Thank you.") over silence. A segment whose loudest 50 ms
# stays below this level contains no speech. Speech peaks well above -30 dBFS;
# quiet room tone sits around -50 to -60 dBFS.
SILENCE_DBFS = -45.0
ENERGY_WINDOW_S = 0.05


def _norm(text: str) -> str:
    return text.lower().strip(" .,!?…-\"'")


def clean_segments(segments: list[TranscriptSegment], duration_s: float) -> list[TranscriptSegment]:
    """Drop empty, zero-length and runaway-repeated segments; clamp times to the
    recording and keep starts in order."""
    out: list[TranscriptSegment] = []
    repeats = 0
    for seg in segments:
        text = " ".join(seg.text.split())
        if not _norm(text):
            continue
        start = min(max(seg.start, 0.0), duration_s)
        if out and start < out[-1].start:
            start = out[-1].start
        end = min(max(seg.end, start), duration_s)
        if end - start < MIN_SEGMENT_S:
            continue
        if out and _norm(text) == _norm(out[-1].text):
            repeats += 1
            if repeats >= MAX_REPEATS:
                continue
        else:
            repeats = 0
        out.append(replace(seg, start=start, end=end, text=text))
    return out


def peak_dbfs(wav: wave.Wave_read, start_s: float, end_s: float) -> float:
    """Loudest 50 ms RMS level (dBFS) of a 16-bit mono WAV between two times."""
    rate = wav.getframerate()
    first = max(0, int(start_s * rate))
    count = max(0, min(wav.getnframes(), int(end_s * rate)) - first)
    if count == 0:
        return float("-inf")
    wav.setpos(first)
    samples = np.frombuffer(wav.readframes(count), dtype=np.int16).astype(np.float32) / 32768.0
    win = max(1, int(ENERGY_WINDOW_S * rate))
    usable = len(samples) // win * win
    windows = samples[:usable].reshape(-1, win) if usable else samples.reshape(1, -1)
    rms = float(np.sqrt((windows**2).mean(axis=1)).max())
    return 20 * np.log10(rms) if rms > 0 else float("-inf")


def drop_silent_segments(segments: list[TranscriptSegment], audio: Path) -> list[TranscriptSegment]:
    """Remove segments whose audio is silent: Whisper hallucinations."""
    with wave.open(str(audio), "rb") as wav:
        if wav.getsampwidth() != 2 or wav.getnchannels() != 1:
            return segments  # not our 16-bit mono WAV; skip the check rather than guess
        return [s for s in segments if peak_dbfs(wav, s.start, s.end) > SILENCE_DBFS]


def transcribe_lecture(ctx: StageContext) -> None:
    audio = ctx.dir / AUDIO_FILE
    if not audio.is_file():
        raise StageError("Audio file is missing; retry to extract it again.")
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            return
        duration = lec.duration_s

    result = get_transcriber(ctx.settings.whisper_model).transcribe(audio, ctx.report)
    segments = drop_silent_segments(clean_segments(result.segments, duration), audio)
    if not segments:
        raise StageError("No speech was found in this recording.")

    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            return
        s.exec(delete(Segment).where(Segment.lecture_id == ctx.lecture_id))  # idempotent re-runs
        s.add_all(
            Segment(
                lecture_id=ctx.lecture_id,
                idx=i,
                start_s=round(seg.start, 3),
                end_s=round(seg.end, 3),
                text=seg.text,
                words_json=json.dumps([[w.text.strip(), round(w.start, 3), round(w.end, 3)] for w in seg.words]),
            )
            for i, seg in enumerate(segments)
        )
        lec.language = result.language
        s.add(lec)
        s.commit()

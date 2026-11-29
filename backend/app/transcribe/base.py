"""Speech-to-text interface. Implementations: `mlx.MlxWhisperTranscriber` (Apple Silicon), `faster.FasterWhisperTranscriber` (everywhere)."""

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol


@dataclass(frozen=True)
class Word:
    text: str
    start: float
    end: float


@dataclass(frozen=True)
class TranscriptSegment:
    start: float
    end: float
    text: str
    words: tuple[Word, ...] = field(default=())


@dataclass(frozen=True)
class Transcript:
    language: str | None
    segments: list[TranscriptSegment]


class Transcriber(Protocol):
    def transcribe(self, audio: Path, on_progress: Callable[[float], None]) -> Transcript:
        """Transcribe a 16 kHz mono WAV. `on_progress(0..1)` may raise to abort."""
        ...

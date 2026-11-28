"""Local Whisper on Apple Silicon via mlx-whisper.

The first run downloads the model from Hugging Face (~1.6 GB for large-v3-turbo)
into ~/.cache/huggingface; later runs load it from disk.
"""

import importlib
import threading
from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from app.transcribe.base import Transcript, TranscriptSegment, Word

# mlx_whisper reports progress through a module-level `tqdm` bar. We swap in a
# shim for the duration of a call; the lock keeps concurrent calls from clashing.
_patch_lock = threading.Lock()


class _ProgressBar:
    """Stands in for `tqdm.tqdm(total=frames, ...)` and forwards progress."""

    def __init__(self, on_progress: Callable[[float], None], total: int | None = None, **_: Any):
        self.on_progress = on_progress
        self.total = total or 0
        self.n = 0

    def __enter__(self) -> "_ProgressBar":
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def update(self, n: int = 1) -> None:
        self.n += n
        if self.total:
            self.on_progress(min(1.0, self.n / self.total))  # may raise -> aborts transcription


class MlxWhisperTranscriber:
    def __init__(self, model: str):
        self.model = model

    def transcribe(self, audio: Path, on_progress: Callable[[float], None]) -> Transcript:
        mod = importlib.import_module("mlx_whisper.transcribe")
        shim = SimpleNamespace(tqdm=lambda *a, **kw: _ProgressBar(on_progress, *a, **kw))
        with _patch_lock:
            original = mod.tqdm
            mod.tqdm = shim
            try:
                result = mod.transcribe(
                    str(audio),
                    path_or_hf_repo=self.model,
                    word_timestamps=True,
                    # Each 30 s window is decoded on its own: avoids runaway repetition loops.
                    condition_on_previous_text=False,
                    # Skip silent stretches where Whisper tends to invent text (needs word timestamps).
                    hallucination_silence_threshold=2.0,
                    verbose=None,
                )
            finally:
                mod.tqdm = original
        return _to_transcript(result)


def _to_transcript(result: dict[str, Any]) -> Transcript:
    segments = [
        TranscriptSegment(
            start=float(s["start"]),
            end=float(s["end"]),
            text=str(s["text"]),
            words=tuple(Word(str(w["word"]), float(w["start"]), float(w["end"])) for w in s.get("words", [])),
        )
        for s in result.get("segments", [])
    ]
    return Transcript(language=result.get("language"), segments=segments)

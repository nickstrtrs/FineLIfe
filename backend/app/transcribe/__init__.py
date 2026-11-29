"""Picks the Whisper implementation for this machine.

- `mlx`: mlx-whisper on the Apple Silicon GPU. Only installed on Apple Silicon Macs.
- `faster-whisper`: CTranslate2 on an NVIDIA GPU or the CPU. Works everywhere.
`auto` (the default) uses mlx where it is installed, faster-whisper otherwise.
"""

import importlib.util
import platform
import sys
from functools import lru_cache

from app.transcribe.base import Transcriber, Transcript, TranscriptSegment, Word

__all__ = ["Transcriber", "Transcript", "TranscriptSegment", "Word", "get_transcriber", "resolve_backend"]

DEFAULT_MODELS = {
    "mlx": "mlx-community/whisper-large-v3-turbo",
    "faster-whisper": "large-v3-turbo",  # faster-whisper's alias for mobiuslabsgmbh/faster-whisper-large-v3-turbo
}


def _mlx_supported() -> bool:
    return sys.platform == "darwin" and platform.machine() == "arm64" and importlib.util.find_spec("mlx_whisper") is not None


def resolve_backend(backend: str) -> str:
    if backend == "auto":
        return "mlx" if _mlx_supported() else "faster-whisper"
    if backend == "mlx" and not _mlx_supported():
        raise RuntimeError("WHISPER_BACKEND=mlx needs an Apple Silicon Mac. Use WHISPER_BACKEND=faster-whisper (or auto).")
    return backend


@lru_cache
def get_transcriber(backend: str = "auto", model: str | None = None, device: str = "auto") -> Transcriber:
    """`model` None uses the backend's default. `device` only applies to faster-whisper."""
    backend = resolve_backend(backend)
    model = model or DEFAULT_MODELS[backend]
    if backend == "mlx":
        from app.transcribe.mlx import MlxWhisperTranscriber  # imported lazily: pulls in mlx

        return MlxWhisperTranscriber(model)
    from app.transcribe.faster import FasterWhisperTranscriber

    return FasterWhisperTranscriber(model, device)  # type: ignore[arg-type]

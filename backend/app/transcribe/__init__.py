from functools import lru_cache

from app.transcribe.base import Transcriber, Transcript, TranscriptSegment, Word

__all__ = ["Transcriber", "Transcript", "TranscriptSegment", "Word", "get_transcriber"]


@lru_cache
def get_transcriber(model: str) -> Transcriber:
    from app.transcribe.mlx import MlxWhisperTranscriber  # imported lazily: pulls in mlx

    return MlxWhisperTranscriber(model)

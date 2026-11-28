"""The processing pipeline, in order. Phase 8 appends slides."""

from app.jobs import Stage
from app.pipeline.notes import notes_for_lecture
from app.pipeline.outline import outline_lecture
from app.pipeline.prepare import extract_lecture_audio, prepare_media
from app.pipeline.transcribe import transcribe_lecture

PIPELINE: list[Stage] = [
    Stage("probe", "Preparing media", prepare_media),
    Stage("extract_audio", "Extracting audio", extract_lecture_audio),
    Stage("transcribe", "Transcribing", transcribe_lecture),
    Stage("outline", "Finding topics", outline_lecture),
    Stage("notes", "Writing notes", notes_for_lecture),
]

"""The processing pipeline, in order. Later phases append outline, notes, slides."""

from app.jobs import Stage
from app.pipeline.prepare import extract_lecture_audio, prepare_media
from app.pipeline.transcribe import transcribe_lecture

PIPELINE: list[Stage] = [
    Stage("probe", "Preparing media", prepare_media),
    Stage("extract_audio", "Extracting audio", extract_lecture_audio),
    Stage("transcribe", "Transcribing", transcribe_lecture),
]

"""The processing pipeline, in order. Slides come before the AI stages so notes can use them."""

from app.jobs import Stage
from app.pipeline.notes import notes_for_lecture
from app.pipeline.outline import outline_lecture
from app.pipeline.prepare import extract_lecture_audio, prepare_media
from app.pipeline.slides import read_slides
from app.pipeline.transcribe import transcribe_lecture

PIPELINE: list[Stage] = [
    Stage("probe", "Preparing media", prepare_media),
    Stage("extract_audio", "Extracting audio", extract_lecture_audio),
    Stage("transcribe", "Transcribing", transcribe_lecture),
    Stage("slides", "Reading slides", read_slides),
    Stage("outline", "Finding topics", outline_lecture),
    Stage("notes", "Writing notes", notes_for_lecture),
]

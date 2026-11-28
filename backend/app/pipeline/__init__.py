"""The processing pipeline, in order. Slides come before the AI stages so notes can use them.
Each stage says which lecture kinds it runs for: recordings are transcribed, PDFs are read."""

from app.jobs import Stage
from app.models import MediaKind
from app.pipeline.document import read_pdf
from app.pipeline.notes import notes_for_lecture
from app.pipeline.outline import outline_lecture
from app.pipeline.prepare import extract_lecture_audio, prepare_media
from app.pipeline.slides import read_slides
from app.pipeline.transcribe import transcribe_lecture

RECORDINGS = frozenset({MediaKind.video, MediaKind.audio})
DOCUMENTS = frozenset({MediaKind.document})

PIPELINE: list[Stage] = [
    Stage("probe", "Preparing media", prepare_media, RECORDINGS),
    Stage("extract_audio", "Extracting audio", extract_lecture_audio, RECORDINGS),
    Stage("transcribe", "Transcribing", transcribe_lecture, RECORDINGS),
    Stage("slides", "Reading slides", read_slides, frozenset({MediaKind.video})),
    Stage("read_pdf", "Reading the PDF", read_pdf, DOCUMENTS),
    Stage("outline", "Finding topics", outline_lecture),
    Stage("notes", "Writing notes", notes_for_lecture),
]

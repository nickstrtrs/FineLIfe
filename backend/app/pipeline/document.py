"""Stage: read a PDF lecture (the PDF counterpart of extract_audio + transcribe).

1. Render every page to an image (the Study page shows them) and extract its text.
2. Pages with (almost) no text, such as scans or slides saved as pictures, are read
   with the AI model's vision, the same way as video slides. If that fails, the
   lecture continues with the pages that do have text.
3. The text becomes transcript lines (`Segment`), position = page number.
"""

import logging
import shutil

from sqlmodel import delete

from app.document import MIN_PAGE_CHARS, DocumentError, page_image_name, read_pages, split_page_text
from app.jobs import StageContext, StageError
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import SlideBatch
from app.models import Lecture, Segment

log = logging.getLogger(__name__)

PAGES_DIR = "pages"
VISION_BATCH = 6


def read_pdf(ctx: StageContext) -> None:
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            raise StageError("Lecture not found")
        source = ctx.settings.lectures_dir / lec.media_path

    out_dir = ctx.dir / PAGES_DIR
    shutil.rmtree(out_dir, ignore_errors=True)
    out_dir.mkdir(parents=True)
    try:
        texts = read_pages(source, out_dir, ctx.settings.max_pdf_pages, lambda done, total: ctx.report(0.5 * done / total))
    except DocumentError as e:
        raise StageError(str(e)) from e

    lines_by_page = [split_page_text(t) if len(t.strip()) >= MIN_PAGE_CHARS else [] for t in texts]
    picture_pages = [i for i, lines in enumerate(lines_by_page) if not lines][: ctx.settings.max_slides]
    warning = None
    if picture_pages:
        warning = _read_picture_pages(ctx, out_dir, picture_pages, lines_by_page)
    ctx.report(0.95)

    if not any(lines_by_page):
        raise StageError(warning or "No text could be found in this PDF.")

    segments: list[Segment] = []
    for page, lines in enumerate(lines_by_page):
        for text in lines:
            segments.append(Segment(lecture_id=ctx.lecture_id, idx=len(segments), start_s=float(page), end_s=float(page), text=text))
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            return
        s.exec(delete(Segment).where(Segment.lecture_id == ctx.lecture_id))  # idempotent re-runs
        s.add_all(segments)
        lec.pages = len(texts)
        s.add(lec)
        s.commit()
    if warning:
        ctx.warn(warning)
    log.info("Lecture %s: %d page(s), %d line(s), %d read by vision", ctx.lecture_id, len(texts), len(segments), len(picture_pages))


def _read_picture_pages(ctx: StageContext, out_dir, pages: list[int], lines_by_page: list[list[str]]) -> str | None:
    """Fill in `lines_by_page` for pages without a text layer. Returns a warning on failure."""
    try:
        client = llm.get_llm(ctx.settings, ctx.engine)
    except llm.LLMError as e:
        return f"{len(pages)} page(s) have no text layer and couldn't be read: {e}"
    system = prompts.load("slide_system")
    batches = [pages[i : i + VISION_BATCH] for i in range(0, len(pages), VISION_BATCH)]
    for b, batch in enumerate(batches):
        images = tuple((out_dir / page_image_name(p)).read_bytes() for p in batch)
        try:
            result = client.structured(
                llm.Prompt(system, "", prompts.render("slide", count=len(batch)), images=images),
                SlideBatch, purpose=f"pdf-pages:{b}", lecture_id=ctx.lecture_id, effort="low", max_tokens=8000,
            )
        except llm.LLMError as e:
            return f"Some pages are pictures without text and couldn't be read ({e})."
        by_number = {r.image: r for r in result.slides}
        for n, page in enumerate(batch, start=1):
            r = by_number.get(n)
            if r and r.is_slide:
                # Vision already gives one line per title/bullet: keep them apart (blank lines = separate blocks).
                rows = [r.title.strip(), *(row.strip() for row in r.text.splitlines())]
                lines_by_page[page] = split_page_text("\n\n".join(x for x in rows if x))
        ctx.report(0.5 + 0.45 * (b + 1) / len(batches))
    return None

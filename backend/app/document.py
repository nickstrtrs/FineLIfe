"""PDF lectures (slides, notes, readings): check, render pages, extract text.

Uses pypdfium2 (Google's PDFium). The text of each page is split into short
lines, like a transcript's sentences, so the rest of the app (notes, Ask, Learn
It Your Way) works on PDFs unchanged. For a PDF, a line's position is its page:
`Segment.start_s` holds the 0-based page number (see SPEC: positions).
"""

import re
import unicodedata
from collections.abc import Callable
from pathlib import Path

import pypdfium2 as pdfium

PAGE_IMAGE_WIDTH = 1400  # px; sharp enough to read slides on a laptop, small enough to load fast
MIN_LINE_WORDS = 8  # sentences shorter than this are joined with the next one (as for transcripts)
MAX_LINE_WORDS = 40
MIN_PAGE_CHARS = 20  # less text than this: probably a scanned page or a picture of a slide

_BULLET = re.compile(r"^\s*(?:[•●▪◦‣∙·○■□➢➤►▶✓✔\-–—*]|\(?\d{1,2}[.)]|\(?[a-zA-Z][.)])\s+")
_SENTENCE_END = re.compile(r"(?<=[.!?…])[\"”’)\]]*\s+(?=[\"“‘(\[]?[A-Z0-9À-Ý])")


class DocumentError(Exception):
    """A problem with the PDF, written for the student."""


def _open(path: Path) -> pdfium.PdfDocument:
    try:
        return pdfium.PdfDocument(path)
    except pdfium.PdfiumError as e:
        if "password" in str(e).lower():
            raise DocumentError("This PDF is password-protected. Remove the password, then upload it again.") from e
        raise DocumentError("This file isn't a readable PDF.") from e


def page_count(path: Path) -> int:
    pdf = _open(path)
    try:
        n = len(pdf)
    finally:
        pdf.close()
    if n == 0:
        raise DocumentError("This PDF has no pages.")
    return n


def read_pages(
    path: Path, out_dir: Path, max_pages: int, on_page: Callable[[int, int], None] | None = None
) -> list[str]:
    """Render each page to `out_dir/NNN.jpg` and return each page's text (up to `max_pages`)."""
    pdf = _open(path)
    texts: list[str] = []
    try:
        n = min(len(pdf), max_pages)
        for i in range(n):
            page = pdf[i]
            try:
                textpage = page.get_textpage()
                texts.append(textpage.get_text_range())
                textpage.close()
                scale = min(4.0, PAGE_IMAGE_WIDTH / max(1.0, page.get_width()))
                image = page.render(scale=scale).to_pil().convert("RGB")
                image.save(out_dir / page_image_name(i), "JPEG", quality=82, optimize=True)
            finally:
                page.close()
            if on_page:
                on_page(i + 1, n)
    finally:
        pdf.close()
    return texts


def page_image_name(page: int) -> str:
    return f"{page:03d}.jpg"


def _clean(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)  # ligatures (ﬁ -> fi), full-width characters
    return text.replace("­", "").replace("\r\n", "\n").replace("\r", "\n").replace("\x0c", "\n")


def _join_lines(lines: list[str]) -> str:
    """Join a block's visual lines into running text, mending words hyphenated across lines."""
    out = ""
    for line in lines:
        if out.endswith("-") and line[:1].islower():
            out = out[:-1] + line
        else:
            out = f"{out} {line}" if out else line
    return " ".join(out.split())


def split_page_text(text: str) -> list[str]:
    """A page's text as short lines: one per bullet point, heading or sentence group."""
    blocks: list[list[str]] = []
    current: list[str] = []
    for raw in _clean(text).split("\n"):
        line = raw.strip()
        if not line:
            if current:
                blocks.append(current)
                current = []
            continue
        if _BULLET.match(line) and current:  # each bullet point starts a new block
            blocks.append(current)
            current = []
        current.append(line)
    if current:
        blocks.append(current)

    chunks: list[str] = []
    for block in blocks:
        joined = _join_lines(block)
        group: list[str] = []
        for sentence in _SENTENCE_END.split(joined):
            words = sentence.split()
            while len(words) > MAX_LINE_WORDS:  # a run-on "sentence" (e.g. a table): cut it
                if group:
                    chunks.append(" ".join(group))
                    group = []
                chunks.append(" ".join(words[:MAX_LINE_WORDS]))
                words = words[MAX_LINE_WORDS:]
            if group and len(" ".join(group).split()) + len(words) > MAX_LINE_WORDS:
                chunks.append(" ".join(group))
                group = []
            group += words
            if len(group) >= MIN_LINE_WORDS:
                chunks.append(" ".join(group))
                group = []
        if group:
            chunks.append(" ".join(group))
    return [c for c in chunks if c.strip()]

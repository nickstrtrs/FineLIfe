"""Stage: find the slides in a lecture video and read them (videos only).

1. Scene detection: ffmpeg samples small grayscale frames (1 per second). A slide
   is a stretch where the picture stays the same for at least MIN_SLIDE_S; a
   change in more than CHANGE_FRACTION of the pixels starts a new stretch.
   Measured on real slides: a text-only slide change alters 4-6% of the pixels at
   160x90, one more bullet point about 1.5%, an unchanged slide 0%.
   Pixels that change in more than BUSY_SHARE of all seconds (a webcam inset of
   the lecturer, a clock) are ignored, or they would split every slide.
2. De-duplication, visual: a stretch that looks like the one just before (e.g.
   after the lecturer briefly blocked it) extends it; one that looks like any
   earlier slide (going back to a slide) is dropped.
3. Vision: one full-size frame per slide is read by the AI model, in batches.
   Frames that aren't slides (a person, a room) are dropped.
4. De-duplication, by text: a slide whose text contains the previous slide's
   text is the same slide with more bullet points shown (a "build"), so they
   merge; a slide with the same text as an earlier one is dropped.

Each slide is tied to the transcript line spoken when it appeared (`Slide.line`),
so the notes, Ask and Learn It Your Way can use and cite it like any line.

Slides are a bonus: if reading them fails, the lecture still finishes; the slides
found so far are kept and the stage shows a warning instead of failing.
"""

import logging
import re
import shutil
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np
from sqlmodel import col, delete, select

from app.jobs import StageContext, StageError
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import SlideBatch
from app.media import MediaError, grab_frame, sample_gray_frames
from app.models import Lecture, MediaKind, Segment, Slide

log = logging.getLogger(__name__)

SAMPLE_FPS = 1.0
FRAME_W, FRAME_H = 160, 90
PIXEL_DELTA = 24  # grey levels (0-255) a pixel must change by to count as changed
CHANGE_FRACTION = 0.01  # share of (steady) pixels that changed: "a different picture"
BUSY_SHARE = 0.25  # a pixel changing in more than this share of seconds is video, not slide
MIN_SLIDE_S = 3.0  # shown at least this long, or it's a transition / moving video
VISION_BATCH = 6
SLIDES_DIR = "slides"


@dataclass(frozen=True)
class Run:
    """A stretch of frames [start, end) that look the same. `rep` is the frame used to compare and read it."""

    start: int
    end: int
    rep: int


@dataclass(frozen=True)
class ReadSlide:
    start_s: float
    end_s: float
    image: Path
    title: str = ""
    text: str = ""


def changed_fraction(a: np.ndarray, b: np.ndarray, steady: np.ndarray | None = None) -> float:
    """Share of pixels that changed, counting only `steady` pixels (all, if not given)."""
    diff = np.abs(a.astype(np.int16) - b.astype(np.int16)) > PIXEL_DELTA
    if steady is None:
        return float(diff.mean())
    return float((diff & steady).sum() / max(1, int(steady.sum())))


def steady_pixels(frames: np.ndarray) -> np.ndarray:
    """Pixels that change in at most BUSY_SHARE of consecutive frame pairs."""
    if len(frames) < 2:
        return np.ones(frames.shape[1:], dtype=bool)
    counts = np.zeros(frames.shape[1:], dtype=np.int32)
    for i in range(1, len(frames)):  # a loop, not one big array: long videos stay small in memory
        counts += np.abs(frames[i].astype(np.int16) - frames[i - 1].astype(np.int16)) > PIXEL_DELTA
    return counts <= BUSY_SHARE * (len(frames) - 1)


def find_slide_runs(frames: np.ndarray, fps: float = SAMPLE_FPS) -> list[Run]:
    """Stable stretches of at least MIN_SLIDE_S, visually de-duplicated. `frames` is (n, h, w) uint8."""
    n = len(frames)
    steady = steady_pixels(frames)
    runs: list[Run] = []
    start = 0
    for i in range(1, n + 1):
        if i == n or changed_fraction(frames[i], frames[start], steady) > CHANGE_FRACTION:
            if (i - start) / fps >= MIN_SLIDE_S:
                runs.append(Run(start, i, rep=i - 1))  # the last frame: a slide that builds up is most complete there
            start = i

    kept: list[Run] = []
    for run in runs:
        same = lambda other: changed_fraction(frames[run.rep], frames[other.rep], steady) <= CHANGE_FRACTION  # noqa: E731
        if kept and same(kept[-1]):
            kept[-1] = Run(kept[-1].start, run.end, rep=run.rep)  # the same slide continues
        elif any(same(k) for k in kept):
            continue  # going back to an earlier slide
        else:
            kept.append(run)
    return kept


def _norm(text: str) -> str:
    return " ".join(re.sub(r"[^\w\s]", " ", text.lower()).split())


def merge_by_text(slides: list[ReadSlide]) -> list[ReadSlide]:
    """Merge build-ups into their fullest version and drop slides already seen (same text)."""
    out: list[ReadSlide] = []
    for s in slides:
        n = _norm(s.text)
        if not n:
            out.append(s)  # unread (vision failed): keep the picture
            continue
        prev = _norm(out[-1].text) if out else ""
        if prev and prev in n:
            out[-1] = replace(s, start_s=out[-1].start_s)  # same slide, more shown
        elif any(_norm(o.text) == n for o in out):
            continue
        else:
            out.append(s)
    return out


def anchor_line(start_s: float, segs: list[Segment]) -> int:
    """The transcript line spoken when the slide appeared (the next one to start), else the last line."""
    for seg in segs:
        if seg.start_s >= start_s - 0.5 or seg.end_s > start_s + 0.5:
            return seg.idx
    return segs[-1].idx if segs else 0


def read_slides(ctx: StageContext) -> None:
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            raise StageError("Lecture not found")
        s.exec(delete(Slide).where(Slide.lecture_id == ctx.lecture_id))  # idempotent re-runs
        s.commit()
        kind, media_path, duration = lec.kind, lec.media_path, lec.duration_s
        segs = list(s.exec(select(Segment).where(Segment.lecture_id == ctx.lecture_id).order_by(col(Segment.idx))))
    out_dir = ctx.dir / SLIDES_DIR
    shutil.rmtree(out_dir, ignore_errors=True)
    if kind != MediaKind.video or not ctx.settings.slides_enabled:
        return
    out_dir.mkdir(parents=True)
    media = ctx.settings.lectures_dir / media_path

    # 1-2. scene detection and visual de-duplication (0-40%)
    raw = out_dir / "frames.gray"
    try:
        sample_gray_frames(media, raw, duration, FRAME_W, FRAME_H, SAMPLE_FPS, lambda f: ctx.report(0.4 * f))
        data = np.fromfile(raw, dtype=np.uint8)
    except MediaError as e:
        raise StageError(f"Couldn't look for slides in the video: {e}") from e
    finally:
        raw.unlink(missing_ok=True)
    frames = data[: len(data) // (FRAME_W * FRAME_H) * FRAME_W * FRAME_H].reshape(-1, FRAME_H, FRAME_W)
    runs = find_slide_runs(frames)
    if len(runs) > ctx.settings.max_slides:  # keep the slides shown longest
        longest = sorted(runs, key=lambda r: r.end - r.start, reverse=True)[: ctx.settings.max_slides]
        runs = sorted(longest, key=lambda r: r.start)

    found: list[ReadSlide] = []
    for i, run in enumerate(runs):
        image = out_dir / f"{i:03d}.jpg"
        try:
            grab_frame(media, (run.rep + 0.5) / SAMPLE_FPS, image)
        except MediaError as e:
            log.warning("Couldn't grab slide frame %s: %s", i, e)
            continue
        found.append(ReadSlide(start_s=run.start / SAMPLE_FPS, end_s=min(duration, run.end / SAMPLE_FPS), image=image))
        ctx.report(0.4 + 0.1 * (i + 1) / len(runs))

    # 3. vision (50-100%)
    read, warning = _read_with_vision(ctx, found)

    # 4. text de-duplication, then save
    slides = merge_by_text(read)
    kept_images = {sl.image for sl in slides}
    for f in out_dir.glob("*.jpg"):
        if f not in kept_images:
            f.unlink()
    with ctx.session() as s:
        if s.get(Lecture, ctx.lecture_id) is None:
            return
        s.add_all(
            Slide(
                lecture_id=ctx.lecture_id, idx=i, start_s=round(sl.start_s, 2), end_s=round(sl.end_s, 2),
                line=anchor_line(sl.start_s, segs), title=sl.title, text=sl.text, image=sl.image.name,
            )
            for i, sl in enumerate(slides)
        )
        s.commit()
    if warning:
        ctx.warn(warning)
    log.info("Lecture %s: %d slide(s) from %d candidate(s)", ctx.lecture_id, len(slides), len(found))


def _read_with_vision(ctx: StageContext, found: list[ReadSlide]) -> tuple[list[ReadSlide], str | None]:
    """Text for each frame; frames that aren't slides are dropped. On failure, unread frames are kept."""
    if not found:
        ctx.report(1.0)
        return [], None
    try:
        client = llm.get_llm(ctx.settings, ctx.engine)
    except llm.LLMError as e:
        return found, f"Slides were found but not read: {e}"

    system = prompts.load("slide_system")
    out: list[ReadSlide] = []
    batches = [found[i : i + VISION_BATCH] for i in range(0, len(found), VISION_BATCH)]
    for b, batch in enumerate(batches):
        try:
            result = client.structured(
                llm.Prompt(system, "", prompts.render("slide", count=len(batch)), images=tuple(sl.image.read_bytes() for sl in batch)),
                SlideBatch, purpose=f"slides:{b}", lecture_id=ctx.lecture_id, effort="low", max_tokens=8000,
            )
        except llm.LLMError as e:
            rest = [sl for later in batches[b:] for sl in later]
            return out + rest, f"Some slides couldn't be read ({e}). Their pictures are still shown."
        by_number = {r.image: r for r in result.slides}
        for n, sl in enumerate(batch, start=1):
            r = by_number.get(n)
            if r is None:
                out.append(sl)  # not answered: keep the picture
            elif r.is_slide:
                out.append(replace(sl, title=" ".join(r.title.split())[:200], text=r.text.strip()[:4000]))
        ctx.report(0.5 + 0.5 * (b + 1) / len(batches))
    return out, None

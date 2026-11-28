"""Stage 4: split the transcript into topics (one AI call)."""

from sqlmodel import col, delete, select

from app.jobs import StageContext, StageError
from app.llm import client as llm
from app.llm import prompts
from app.llm.render import clock, render_transcript
from app.llm.schemas import Outline
from app.models import Lecture, MediaKind, Segment, Slide, Topic
from app.pipeline.validate import InvalidOutput, repair_outline


# An outline is a short list; the cap (thinking included) stops a model that gets
# stuck repeating itself within a minute or two instead of generating for many minutes.
OUTLINE_MAX_TOKENS = 12_000


def topic_range(minutes: float) -> str:
    lo, hi = max(1, round(minutes / 5)), max(1, round(minutes / 3))
    return str(lo) if lo == hi else f"{lo}-{hi}"


def load_transcript(ctx: StageContext) -> tuple[Lecture, list[Segment]]:
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        if lec is None:
            raise StageError("Lecture not found")
        segs = list(s.exec(select(Segment).where(Segment.lecture_id == ctx.lecture_id).order_by(col(Segment.idx))))
    if not segs:
        raise StageError("There is no transcript yet; retry transcription first.")
    return lec, segs


def stage_prompt_parts(ctx: StageContext, segs: list[Segment]) -> tuple[str, str]:
    with ctx.session() as s:
        lec = s.get(Lecture, ctx.lecture_id)
        kind = lec.kind if lec else MediaKind.video
        return lecture_prompt_parts(segs, load_slides(s, ctx.lecture_id), kind)


def lecture_extent(lec: Lecture, segs: list[Segment]) -> tuple[str, float]:
    """How long the lecture is, in words for the prompt, and in (spoken-equivalent) minutes."""
    if lec.kind == MediaKind.document:
        words = sum(len(s.text.split()) for s in segs)
        pages = lec.pages or int(segs[-1].start_s) + 1
        return f"comes from a {pages}-page PDF (about {words} words)", words / 130  # ~130 spoken words a minute
    return f"lasts {clock(lec.duration_s)}", lec.duration_s / 60


def lecture_prompt_parts(segs: list[Segment], slides: list[Slide] | None = None, kind: str = MediaKind.video) -> tuple[str, str]:
    """(system, context): identical for every call on this lecture, so the cache hits."""
    pages = kind == MediaKind.document
    return prompts.load("system"), "<transcript>\n" + render_transcript(segs, slides or [], pages=pages) + "\n</transcript>"


def load_slides(session, lecture_id: str) -> list[Slide]:
    return list(session.exec(select(Slide).where(Slide.lecture_id == lecture_id).order_by(col(Slide.idx))))


def outline_lecture(ctx: StageContext) -> None:
    lec, segs = load_transcript(ctx)
    system, context = stage_prompt_parts(ctx, segs)
    extent, minutes = lecture_extent(lec, segs)
    task = prompts.render(
        "outline",
        last_line=segs[-1].idx,
        extent=extent,
        topic_range=topic_range(minutes),
    )
    ctx.report(0.05)
    try:
        client = llm.get_llm(ctx.settings, ctx.engine)
        outline = client.structured(llm.Prompt(system, context, task), Outline, purpose="outline", lecture_id=lec.id, effort="medium", max_tokens=OUTLINE_MAX_TOKENS)
        topics = repair_outline(outline, len(segs))
    except (llm.LLMError, InvalidOutput) as e:
        raise StageError(str(e)) from e
    ctx.report(0.95)

    with ctx.session() as s:
        if s.get(Lecture, ctx.lecture_id) is None:
            return
        s.exec(delete(Topic).where(Topic.lecture_id == ctx.lecture_id))  # idempotent; also clears old notes
        s.add_all(
            Topic(lecture_id=ctx.lecture_id, idx=i, title=t.title, one_line=t.one_line, start_seg=t.start, end_seg=t.end)
            for i, t in enumerate(topics)
        )
        s.commit()

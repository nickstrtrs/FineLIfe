"""Stage 5: notes for each topic (one AI call per topic, run in parallel).

Topics that already have notes are skipped, so Retry only redoes the ones
that failed. Every call starts with the same prefix (system + transcript),
which the outline call has just sent, so the provider can serve it from cache.
"""

import logging
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait

from sqlmodel import col, select

from app.jobs import Cancelled, StageContext, StageError
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import TopicNotes
from app.models import Lecture, Topic
from app.pipeline.outline import load_transcript, stage_prompt_parts
from app.pipeline.validate import dedupe_glossary, repair_notes

log = logging.getLogger(__name__)


NOTES_MAX_TOKENS = 16_000  # one topic's notes, thinking included; see OUTLINE_MAX_TOKENS


def notes_for_lecture(ctx: StageContext) -> None:
    lec, segs = load_transcript(ctx)
    with ctx.session() as s:
        topics = list(s.exec(select(Topic).where(Topic.lecture_id == ctx.lecture_id).order_by(col(Topic.idx))))
    if not topics:
        raise StageError("There are no topics yet; retry the outline step first.")

    todo = [t for t in topics if t.notes_json is None]
    total = len(topics)
    done = total - len(todo)
    ctx.report(done / total)

    if todo:
        try:
            client = llm.get_llm(ctx.settings, ctx.engine)
        except llm.LLMError as e:
            raise StageError(str(e)) from e
        system, context = stage_prompt_parts(ctx, segs)
        failures: list[tuple[Topic, str]] = []

        def generate(topic: Topic) -> TopicNotes:
            task = prompts.render(
                "notes",
                topic_number=topic.idx + 1,
                topic_count=total,
                title=topic.title,
                one_line=topic.one_line,
                start=topic.start_seg,
                end=topic.end_seg,
            )
            raw = client.structured(llm.Prompt(system, context, task), TopicNotes, purpose=f"notes:{topic.idx}", lecture_id=lec.id, max_tokens=NOTES_MAX_TOKENS)
            return repair_notes(raw, topic.start_seg, topic.end_seg)

        pool = ThreadPoolExecutor(max_workers=ctx.settings.parallel_calls, thread_name_prefix="notes")
        try:
            pending: dict[Future[TopicNotes], Topic] = {pool.submit(generate, t): t for t in todo}
            while pending:
                finished, _ = wait(pending, return_when=FIRST_COMPLETED)
                for fut in finished:
                    topic = pending.pop(fut)
                    try:
                        notes = fut.result()
                    except llm.LLMError as e:
                        failures.append((topic, str(e)))
                    except Exception as e:  # keep the other topics going
                        log.exception("Notes failed for topic %s", topic.idx)
                        failures.append((topic, f"{type(e).__name__}: {e}"))
                    else:
                        _save(ctx, topic.id, notes)
                    done += 1
                    ctx.report(done / total)  # raises Cancelled if the lecture was deleted
        except Cancelled:
            pool.shutdown(wait=False, cancel_futures=True)
            raise
        pool.shutdown(wait=True)

        if failures:
            first = failures[0][1]
            which = ", ".join(f'"{t.title}"' for t, _ in failures[:3]) + ("…" if len(failures) > 3 else "")
            raise StageError(
                f"Notes failed for {len(failures)} of {total} topics ({which}): {first} "
                "The other topics are saved; Retry finishes the rest."
            )

    _dedupe_glossary(ctx)


def _save(ctx: StageContext, topic_id: int | None, notes: TopicNotes) -> None:
    with ctx.session() as s:
        topic = s.get(Topic, topic_id)
        if topic is None:
            return
        topic.notes_json = notes.model_dump_json()
        s.add(topic)
        s.commit()


def _dedupe_glossary(ctx: StageContext) -> None:
    """Topics were written in parallel, so the same term can appear twice; keep the earliest."""
    with ctx.session() as s:
        if s.get(Lecture, ctx.lecture_id) is None:
            return
        topics = list(s.exec(select(Topic).where(Topic.lecture_id == ctx.lecture_id).order_by(col(Topic.idx))))
        parsed = [TopicNotes.model_validate_json(t.notes_json) for t in topics if t.notes_json]
        if len(parsed) != len(topics):
            return
        for topic, notes in zip(topics, dedupe_glossary(parsed), strict=True):
            topic.notes_json = notes.model_dump_json()
            s.add(topic)
        s.commit()

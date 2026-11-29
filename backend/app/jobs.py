"""Background pipeline runner.

One worker thread processes one lecture at a time (Whisper uses the whole GPU or CPU).
Each pipeline stage has a `Job` row per lecture, so progress is visible to the
API, a failed stage can be retried without redoing earlier stages, and work
interrupted by a restart resumes where it stopped.
"""

import logging
import queue
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import Engine
from sqlmodel import Session, select

from app.config import Settings
from app.models import Job, JobStatus, Lecture, LectureStatus, utcnow

log = logging.getLogger(__name__)

PROGRESS_WRITE_INTERVAL_S = 0.5


class Cancelled(Exception):
    """Raised inside a stage (via `report`) when its lecture was deleted."""


class StageError(Exception):
    """An expected failure; the message is shown to the user as-is."""


@dataclass
class StageContext:
    lecture_id: str
    settings: Settings
    engine: Engine
    _report: Callable[[float], None]
    job_id: int | None = None

    @property
    def dir(self) -> Path:
        return self.settings.lectures_dir / self.lecture_id

    def session(self) -> Session:
        return Session(self.engine)

    def report(self, fraction: float) -> None:
        """Record progress (0..1). Also the cancellation point: raises `Cancelled`."""
        self._report(fraction)

    def warn(self, message: str) -> None:
        """Finish normally but show `message` on the stage (for optional stages that partly failed)."""
        if self.job_id is None:
            return
        with self.session() as s:
            job = s.get(Job, self.job_id)
            if job is not None:
                job.error = message[:500]
                s.add(job)
                s.commit()


@dataclass(frozen=True)
class Stage:
    name: str
    label: str
    run: Callable[[StageContext], None]
    kinds: frozenset[str] | None = None  # lecture kinds this stage runs for; None = all

    def applies_to(self, kind: str) -> bool:
        return self.kinds is None or kind in self.kinds


class Worker:
    def __init__(self, settings: Settings, engine: Engine, stages: Sequence[Stage]):
        self.settings = settings
        self.engine = engine
        self.stages = list(stages)
        self._queue: queue.Queue[str | None] = queue.Queue()
        self._cancelled: set[str] = set()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    # ---------- lifecycle ----------

    def start(self) -> None:
        self._resume_interrupted()
        self._thread = threading.Thread(target=self._loop, name="pipeline-worker", daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 5) -> None:
        if self._thread is None:
            return
        self._queue.put(None)
        self._thread.join(timeout)
        self._thread = None

    def _loop(self) -> None:
        while (lecture_id := self._queue.get()) is not None:
            try:
                self.run_pipeline(lecture_id)
            except Exception:  # never let one lecture kill the worker
                log.exception("Pipeline crashed for lecture %s", lecture_id)

    def _resume_interrupted(self) -> None:
        """After a restart: re-queue lectures that were mid-pipeline."""
        with Session(self.engine) as s:
            lectures = s.exec(select(Lecture).where(Lecture.status == LectureStatus.processing)).all()
            for lec in lectures:
                for job in s.exec(select(Job).where(Job.lecture_id == lec.id, Job.status == JobStatus.running)):
                    job.status = JobStatus.pending
                    job.progress = 0.0
                    s.add(job)
            s.commit()
            for lec in lectures:
                log.info("Resuming lecture %s", lec.id)
                self._queue.put(lec.id)

    # ---------- commands (called from API threads) ----------

    def enqueue(self, lecture_id: str) -> None:
        """Start the full pipeline for a new lecture."""
        with Session(self.engine) as s:
            lec = s.get(Lecture, lecture_id)
            if lec is None:
                raise KeyError(lecture_id)
            for old in s.exec(select(Job).where(Job.lecture_id == lecture_id)):
                s.delete(old)
            stages = [st for st in self.stages if st.applies_to(lec.kind)]
            for stage in stages:
                s.add(Job(lecture_id=lecture_id, stage=stage.name))
            lec.status, lec.stage, lec.error = LectureStatus.processing, stages[0].name, None
            s.add(lec)
            s.commit()
        self._queue.put(lecture_id)

    def retry(self, lecture_id: str) -> None:
        """Re-run from the failed stage; stages that finished are kept."""
        with Session(self.engine) as s:
            lec = s.get(Lecture, lecture_id)
            if lec is None:
                raise KeyError(lecture_id)
            for job in s.exec(select(Job).where(Job.lecture_id == lecture_id, Job.status != JobStatus.done)):
                job.status, job.progress, job.error = JobStatus.pending, 0.0, None
                job.started_at = job.finished_at = None
                s.add(job)
            lec.status, lec.error = LectureStatus.processing, None
            s.add(lec)
            s.commit()
        self._queue.put(lecture_id)

    def cancel(self, lecture_id: str) -> None:
        """Ask a running pipeline to stop at its next progress report (used on delete)."""
        with self._lock:
            self._cancelled.add(lecture_id)

    def _is_cancelled(self, lecture_id: str) -> bool:
        with self._lock:
            return lecture_id in self._cancelled

    # ---------- running ----------

    def run_pipeline(self, lecture_id: str) -> None:
        """Run every unfinished stage in order. Synchronous; the worker thread calls this."""
        try:
            with Session(self.engine) as s:
                lec = s.get(Lecture, lecture_id)
                if lec is None:
                    return
                kind = lec.kind
            for stage in self.stages:
                if not stage.applies_to(kind):  # e.g. no transcription for a PDF
                    continue
                job_id = self._begin(lecture_id, stage)
                if job_id is None:  # lecture deleted
                    return
                if job_id == -1:  # stage already done
                    continue
                ctx = StageContext(lecture_id, self.settings, self.engine, self._reporter(lecture_id, job_id), job_id)
                try:
                    stage.run(ctx)
                    if self._is_cancelled(lecture_id):
                        raise Cancelled
                except Cancelled:
                    log.info("Lecture %s cancelled during %s", lecture_id, stage.name)
                    return
                except StageError as e:
                    self._fail(lecture_id, job_id, str(e))
                    return
                except Exception as e:
                    log.exception("Stage %s failed for lecture %s", stage.name, lecture_id)
                    self._fail(lecture_id, job_id, f"{stage.label} failed unexpectedly ({type(e).__name__}: {e})"[:500])
                    return
                self._finish_job(job_id)
            self._mark_ready(lecture_id)
        finally:
            with self._lock:
                self._cancelled.discard(lecture_id)

    def _begin(self, lecture_id: str, stage: Stage) -> int | None:
        """Mark the stage's job running. Returns job id, -1 if already done, None if lecture is gone."""
        with Session(self.engine) as s:
            lec = s.get(Lecture, lecture_id)
            if lec is None:
                return None
            job = s.exec(select(Job).where(Job.lecture_id == lecture_id, Job.stage == stage.name)).first()
            if job is None:  # a stage added to the pipeline after this lecture was queued
                job = Job(lecture_id=lecture_id, stage=stage.name)
            if job.status == JobStatus.done:
                return -1
            job.status, job.progress, job.error = JobStatus.running, 0.0, None
            job.started_at, job.finished_at = utcnow(), None
            lec.status, lec.stage, lec.error = LectureStatus.processing, stage.name, None
            s.add_all([job, lec])
            s.commit()
            return job.id

    def _reporter(self, lecture_id: str, job_id: int) -> Callable[[float], None]:
        last_write = 0.0

        def report(fraction: float) -> None:
            nonlocal last_write
            if self._is_cancelled(lecture_id):
                raise Cancelled
            now = time.monotonic()
            if fraction < 1 and now - last_write < PROGRESS_WRITE_INTERVAL_S:
                return
            last_write = now
            with Session(self.engine) as s:
                job = s.get(Job, job_id)
                if job is None:
                    raise Cancelled
                job.progress = max(0.0, min(1.0, fraction))
                s.add(job)
                s.commit()

        return report

    def _finish_job(self, job_id: int) -> None:
        with Session(self.engine) as s:
            job = s.get(Job, job_id)
            if job is None:
                return
            job.status, job.progress, job.finished_at = JobStatus.done, 1.0, utcnow()
            s.add(job)
            s.commit()

    def _fail(self, lecture_id: str, job_id: int, message: str) -> None:
        with Session(self.engine) as s:
            job, lec = s.get(Job, job_id), s.get(Lecture, lecture_id)
            if job is None or lec is None:
                return
            job.status, job.error, job.finished_at = JobStatus.failed, message, utcnow()
            lec.status, lec.error = LectureStatus.failed, message  # lec.stage stays = failed stage
            s.add_all([job, lec])
            s.commit()

    def _mark_ready(self, lecture_id: str) -> None:
        with Session(self.engine) as s:
            lec = s.get(Lecture, lecture_id)
            if lec is None:
                return
            lec.status, lec.stage, lec.error = LectureStatus.ready, None, None
            s.add(lec)
            s.commit()

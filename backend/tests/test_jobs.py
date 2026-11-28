import threading
import time

import pytest
from sqlmodel import Session, select

from app.db import init_db
from app.jobs import Stage, StageContext, StageError, Worker
from app.models import Job, JobStatus, Lecture, LectureStatus, MediaKind


@pytest.fixture
def engine(tmp_path):
    return init_db(tmp_path / "jobs.db")


@pytest.fixture
def lecture_id(engine):
    with Session(engine) as s:
        lec = Lecture(title="t", original_filename="t.mp4", media_path="x", kind=MediaKind.video, duration_s=1, size_bytes=1)
        s.add(lec)
        s.commit()
        return lec.id


class Recorder:
    """Dummy stages that record calls; `fail_once` makes a stage fail on its first run."""

    def __init__(self, fail_once: str | None = None, crash: str | None = None):
        self.calls: list[str] = []
        self.fail_once = fail_once
        self.crash = crash

    def stage(self, name: str) -> Stage:
        def run(ctx: StageContext) -> None:
            self.calls.append(name)
            ctx.report(0.5)
            if name == self.fail_once:
                self.fail_once = None
                raise StageError(f"{name} broke")
            if name == self.crash:
                raise ValueError("boom")
            ctx.report(1.0)

        return Stage(name, name.title(), run)

    def stages(self) -> list[Stage]:
        return [self.stage(n) for n in ("one", "two", "three")]


def state(engine, lecture_id):
    with Session(engine) as s:
        lec = s.get(Lecture, lecture_id)
        jobs = {j.stage: j for j in s.exec(select(Job).where(Job.lecture_id == lecture_id))}
        return lec, jobs


def test_runs_all_stages_and_marks_ready(settings, engine, lecture_id):
    rec = Recorder()
    w = Worker(settings, engine, rec.stages())
    w.enqueue(lecture_id)
    lec, _ = state(engine, lecture_id)
    assert lec.status is LectureStatus.processing

    w.run_pipeline(lecture_id)

    lec, jobs = state(engine, lecture_id)
    assert rec.calls == ["one", "two", "three"]
    assert lec.status is LectureStatus.ready and lec.stage is None
    assert all(j.status is JobStatus.done and j.progress == 1.0 for j in jobs.values())


def test_failure_stops_pipeline_with_message(settings, engine, lecture_id):
    rec = Recorder(fail_once="two")
    w = Worker(settings, engine, rec.stages())
    w.enqueue(lecture_id)
    w.run_pipeline(lecture_id)

    lec, jobs = state(engine, lecture_id)
    assert rec.calls == ["one", "two"]
    assert lec.status is LectureStatus.failed
    assert lec.stage == "two"
    assert lec.error == "two broke"
    assert jobs["one"].status is JobStatus.done
    assert jobs["two"].status is JobStatus.failed
    assert jobs["three"].status is JobStatus.pending


def test_retry_resumes_from_failed_stage(settings, engine, lecture_id):
    rec = Recorder(fail_once="two")
    w = Worker(settings, engine, rec.stages())
    w.enqueue(lecture_id)
    w.run_pipeline(lecture_id)

    w.retry(lecture_id)
    w.run_pipeline(lecture_id)

    lec, _ = state(engine, lecture_id)
    assert rec.calls == ["one", "two", "two", "three"]  # "one" not repeated
    assert lec.status is LectureStatus.ready and lec.error is None


def test_unexpected_exception_is_reported(settings, engine, lecture_id):
    w = Worker(settings, engine, Recorder(crash="one").stages())
    w.enqueue(lecture_id)
    w.run_pipeline(lecture_id)
    lec, _ = state(engine, lecture_id)
    assert lec.status is LectureStatus.failed
    assert "One failed unexpectedly" in lec.error and "ValueError: boom" in lec.error


def test_cancel_stops_at_next_progress_report(settings, engine, lecture_id):
    calls: list[str] = []
    w: Worker

    def first(ctx: StageContext) -> None:
        calls.append("first")
        w.cancel(lecture_id)
        ctx.report(0.5)  # raises Cancelled
        calls.append("unreachable")

    w = Worker(settings, engine, [Stage("first", "First", first), Stage("second", "Second", lambda c: calls.append("second"))])
    w.enqueue(lecture_id)
    w.run_pipeline(lecture_id)
    assert calls == ["first"]


def test_deleted_lecture_is_skipped(settings, engine, lecture_id):
    rec = Recorder()
    w = Worker(settings, engine, rec.stages())
    w.enqueue(lecture_id)
    with Session(engine) as s:
        s.delete(s.get(Lecture, lecture_id))
        s.commit()
    w.run_pipeline(lecture_id)
    assert rec.calls == []


def wait_for(predicate, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if predicate():
            return True
        time.sleep(0.02)
    return False


def test_worker_thread_processes_queue(settings, engine, lecture_id):
    w = Worker(settings, engine, Recorder().stages())
    w.start()
    try:
        w.enqueue(lecture_id)
        assert wait_for(lambda: state(engine, lecture_id)[0].status is LectureStatus.ready)
    finally:
        w.stop()


def test_restart_resumes_interrupted_lecture(settings, engine, lecture_id):
    # Simulate a crash: stage "one" finished, "two" was running when the process died.
    w1 = Worker(settings, engine, Recorder().stages())
    w1.enqueue(lecture_id)
    with Session(engine) as s:
        for j in s.exec(select(Job).where(Job.lecture_id == lecture_id)):
            j.status = {"one": JobStatus.done, "two": JobStatus.running}.get(j.stage, JobStatus.pending)
            s.add(j)
        s.commit()

    rec = Recorder()
    w2 = Worker(settings, engine, rec.stages())
    w2.start()
    try:
        assert wait_for(lambda: state(engine, lecture_id)[0].status is LectureStatus.ready)
    finally:
        w2.stop()
    assert rec.calls == ["two", "three"]


def test_progress_is_written(settings, engine, lecture_id):
    seen = threading.Event()

    def slow(ctx: StageContext) -> None:
        ctx.report(0.42)
        seen.set()

    w = Worker(settings, engine, [Stage("slow", "Slow", slow)])
    w.enqueue(lecture_id)
    # Intercept the final "done" so we can see the mid-stage value.
    w._finish_job = lambda job_id: None  # type: ignore[method-assign]
    w.run_pipeline(lecture_id)
    assert seen.is_set()
    assert state(engine, lecture_id)[1]["slow"].progress == pytest.approx(0.42)

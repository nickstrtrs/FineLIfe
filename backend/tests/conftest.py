import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.transcribe import Transcript, TranscriptSegment, Word


@pytest.fixture
def settings(tmp_path, monkeypatch) -> Settings:
    """Isolated settings: a temp data dir, no real .env, no API key."""
    for var in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "LLM_PROVIDER"):
        monkeypatch.delenv(var, raising=False)
    s = Settings(_env_file=None, data_dir=tmp_path / "data")
    s.ensure_dirs()
    monkeypatch.setattr("app.main.get_settings", lambda: s)
    return s


class FakeTranscriber:
    """Stands in for Whisper: one segment per second of audio, or a configured error."""

    def __init__(self) -> None:
        self.error: Exception | None = None
        self.calls = 0

    def transcribe(self, audio: Path, on_progress) -> Transcript:
        self.calls += 1
        on_progress(0.5)
        if self.error:
            raise self.error
        segs = []
        for i in range(2):
            words = (Word(" Sentence", i, i + 0.4), Word(" number", i + 0.4, i + 0.7), Word(f" {i}.", i + 0.7, i + 0.9))
            segs.append(TranscriptSegment(i, i + 0.9, f"Sentence number {i}.", words))
        on_progress(1.0)
        return Transcript(language="en", segments=segs)


@pytest.fixture
def fake_transcriber(monkeypatch) -> FakeTranscriber:
    fake = FakeTranscriber()
    monkeypatch.setattr("app.pipeline.transcribe.get_transcriber", lambda model: fake)
    return fake


class FakeLLM:
    """Stands in for Claude. Answers from the line ranges in the task text:
    the outline splits the transcript into two topics; notes cite the topic's lines."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.fail: dict[str, Exception] = {}  # purpose -> error to raise (once)

    def structured(self, prompt, schema, *, purpose, lecture_id, effort="medium", max_tokens=0):
        import re

        from app.llm.schemas import Flashcard, GlossaryTerm, KeyPoint, Outline, OutlineTopic, QuizQuestion, TopicNotes

        self.calls.append(purpose)
        if purpose in self.fail:
            raise self.fail.pop(purpose)
        if schema is Outline:
            last = int(re.search(r"lines L0 to L(\d+)", prompt.task).group(1))
            mid = last // 2
            ranges = [(0, mid), (mid + 1, last)] if last >= 1 else [(0, 0)]
            return Outline(topics=[OutlineTopic(title=f"Topic {i}", one_line="About it.", start_line=a, end_line=b) for i, (a, b) in enumerate(ranges)])
        a, b = map(int, re.search(r"covers lines L(\d+) to L(\d+)", prompt.task).groups())
        return TopicNotes(
            summary=f"Summary of lines {a}-{b}.",
            key_points=[KeyPoint(text="A key point.", lines=[a])],
            glossary=[GlossaryTerm(term="Packet", definition="A unit of data.", line=a)],  # same term in every topic
            flashcards=[Flashcard(front="Q?", back="A.", line=b)],
            quiz=[QuizQuestion(question="Which?", options=["w", "x", "y", "z"], correct_index=2, explanation="Because.", line=a)],
        )


@pytest.fixture
def fake_llm(monkeypatch) -> FakeLLM:
    fake = FakeLLM()
    monkeypatch.setattr("app.llm.client.get_llm", lambda settings, engine: fake)
    return fake


@pytest.fixture
def client(settings, fake_transcriber, fake_llm):
    """API client wired to isolated settings, a temp database and a fake transcriber.
    The real pipeline worker runs (ffmpeg stages are real; only Whisper is faked)."""
    from app.main import app

    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def wait_for_status(client, lecture_id: str, statuses=("ready", "failed"), timeout: float = 20) -> dict:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        body = client.get(f"/api/lectures/{lecture_id}").json()
        if body["status"] in statuses:
            return body
        time.sleep(0.05)
    raise AssertionError(f"lecture {lecture_id} still {body['status']} after {timeout}s")

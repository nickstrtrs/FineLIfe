import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.transcribe import Transcript, TranscriptSegment, Word


@pytest.fixture
def settings(tmp_path, monkeypatch) -> Settings:
    """Isolated settings: a temp data dir, no real .env, no API key."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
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
        segs = [
            TranscriptSegment(i, i + 0.9, f"Sentence number {i}.", (Word("Sentence", i, i + 0.4),))
            for i in range(2)
        ]
        on_progress(1.0)
        return Transcript(language="en", segments=segs)


@pytest.fixture
def fake_transcriber(monkeypatch) -> FakeTranscriber:
    fake = FakeTranscriber()
    monkeypatch.setattr("app.pipeline.transcribe.get_transcriber", lambda model: fake)
    return fake


@pytest.fixture
def client(settings, fake_transcriber):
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

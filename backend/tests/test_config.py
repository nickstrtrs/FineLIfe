import pytest
from fastapi.testclient import TestClient

from app.config import MissingApiKeyError, Settings


def make_settings(tmp_path, **overrides) -> Settings:
    # _env_file=None: ignore the real .env so tests don't depend on the developer's key.
    return Settings(_env_file=None, data_dir=tmp_path, **overrides)


def test_missing_key_does_not_fail_at_startup(tmp_path, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    s = make_settings(tmp_path)
    assert s.anthropic_api_key is None


def test_missing_key_fails_clearly_when_required(tmp_path, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    s = make_settings(tmp_path)
    with pytest.raises(MissingApiKeyError, match="ANTHROPIC_API_KEY is not set"):
        s.require_api_key()


def test_key_is_returned_when_set(tmp_path):
    s = make_settings(tmp_path, anthropic_api_key="sk-test")
    assert s.require_api_key() == "sk-test"


def test_paths_and_dirs(tmp_path):
    s = make_settings(tmp_path)
    s.ensure_dirs()
    assert s.lectures_dir == tmp_path / "lectures"
    assert s.lectures_dir.is_dir()
    assert s.db_path == tmp_path / "app.db"


def test_app_starts_without_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    from app.main import app

    with TestClient(app) as client:
        assert client.get("/api/health").json() == {"ok": True}

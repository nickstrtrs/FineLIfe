import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings


@pytest.fixture
def settings(tmp_path, monkeypatch) -> Settings:
    """Isolated settings: a temp data dir, no real .env, no API key."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    s = Settings(_env_file=None, data_dir=tmp_path / "data")
    s.ensure_dirs()
    monkeypatch.setattr("app.main.get_settings", lambda: s)
    return s


@pytest.fixture
def client(settings):
    """API client wired to the isolated settings and a temp database."""
    from app.main import app

    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()

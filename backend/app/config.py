"""App settings, read from environment variables and the repo-root `.env` file.

The API key is optional at startup so the app (upload, transcription, playback)
runs without it. Only code that calls Claude asks for it, via `require_api_key()`.
"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class MissingApiKeyError(RuntimeError):
    pass


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Storage
    data_dir: Path = REPO_ROOT / "data"
    max_upload_mb: int = 4096

    # Claude
    anthropic_api_key: str | None = None
    claude_model: str = "claude-opus-5-5"

    # Transcription
    whisper_model: str = "mlx-community/whisper-large-v3-turbo"

    @property
    def lectures_dir(self) -> Path:
        return self.data_dir / "lectures"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    def ensure_dirs(self) -> None:
        self.lectures_dir.mkdir(parents=True, exist_ok=True)

    def require_api_key(self) -> str:
        if not self.anthropic_api_key:
            raise MissingApiKeyError(
                "ANTHROPIC_API_KEY is not set. Add it to the .env file in the "
                "project root (see .env.example) and restart the backend."
            )
        return self.anthropic_api_key


@lru_cache
def get_settings() -> Settings:
    return Settings()

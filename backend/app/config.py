"""App settings, read from environment variables and the repo-root `.env` file.

API keys are optional at startup so the app (upload, transcription, playback)
runs without them. Only code that calls the AI model asks for a key.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class MissingApiKeyError(RuntimeError):
    pass


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,  # `GEMINI_API_KEY=` (blank, as in .env.example) counts as unset
        extra="ignore",
    )

    # Storage
    data_dir: Path = REPO_ROOT / "data"
    max_upload_mb: int = 4096

    # Which AI model writes the notes
    llm_provider: Literal["gemini", "claude"] = "gemini"
    # Parallel notes calls; None = provider default (Gemini's free tier has low per-minute limits)
    llm_parallel_calls: int | None = None

    # Google Gemini (default). Accepts GEMINI_API_KEY or GOOGLE_API_KEY.
    gemini_api_key: str | None = Field(default=None, validation_alias=AliasChoices("GEMINI_API_KEY", "GOOGLE_API_KEY"))
    gemini_model: str = "gemini-3.8-flash"

    # Anthropic Claude (optional alternative: LLM_PROVIDER=claude)
    anthropic_api_key: str | None = None
    claude_model: str = "claude-opus-5-5"

    # Transcription (see app/transcribe/__init__.py)
    whisper_backend: Literal["auto", "mlx", "faster-whisper"] = "auto"  # auto: mlx on Apple Silicon, else faster-whisper
    whisper_model: str | None = None  # None: the backend's default (large-v3-turbo)
    whisper_device: Literal["auto", "cpu", "cuda"] = "auto"  # faster-whisper only; auto falls back to the CPU

    # Slides (videos only): find slide changes and read each slide with the AI model's vision.
    slides_enabled: bool = True  # SLIDES_ENABLED=false skips the stage
    max_slides: int = 60  # per lecture; keeps a long video within free-tier limits
    max_pdf_pages: int = 300  # PDF lectures: pages read (and shown)

    @property
    def lectures_dir(self) -> Path:
        return self.data_dir / "lectures"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def parallel_calls(self) -> int:
        if self.llm_parallel_calls:
            return max(1, self.llm_parallel_calls)
        return 2 if self.llm_provider == "gemini" else 4

    def ensure_dirs(self) -> None:
        self.lectures_dir.mkdir(parents=True, exist_ok=True)

    @classmethod
    def settings_customise_sources(cls, settings_cls, init_settings, env_settings, dotenv_settings, file_secret_settings):
        # The project's .env wins over shell variables: a stale key exported by
        # another tool must not silently shadow the key set for this app.
        return init_settings, dotenv_settings, env_settings, file_secret_settings

    def require_api_key(self) -> str:
        """Anthropic key (used when LLM_PROVIDER=claude)."""
        if not self.anthropic_api_key:
            raise MissingApiKeyError(
                "ANTHROPIC_API_KEY is not set. Add it to the .env file in the "
                "project root (see .env.example) and restart the backend."
            )
        return self.anthropic_api_key

    def require_gemini_key(self) -> str:
        if not self.gemini_api_key:
            raise MissingApiKeyError(
                "GEMINI_API_KEY is not set. Add it to the .env file in the "
                "project root (see .env.example) and restart the backend."
            )
        return self.gemini_api_key


@lru_cache
def get_settings() -> Settings:
    return Settings()

"""The one place that talks to the AI model.

`get_llm()` returns the provider chosen by LLM_PROVIDER: Gemini (default,
app/llm/gemini.py) or Claude (`ClaudeClient` below). Both implement `LLM`, so
the pipeline doesn't care which one runs.

Claude calls:
- sends the same system prompt + transcript first, with a cache breakpoint on
  the transcript, so later calls for the same lecture read it from cache;
- asks for structured output validated against a Pydantic model;
- streams (long outputs can't hit HTTP timeouts) and waits for the final message;
- opts into server-side refusal fallbacks;
- checks `stop_reason` before trusting the output;
- logs token usage and cost to the `LlmCall` table.
"""

import base64
import logging
import time
from dataclasses import dataclass
from typing import Literal, Protocol, TypeVar

import anthropic
from pydantic import BaseModel, ValidationError
from sqlalchemy import Engine
from sqlmodel import Session

from app.config import MissingApiKeyError, Settings
from app.models import LlmCall

log = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)
Effort = Literal["low", "medium", "high", "xhigh", "max"]

FALLBACK_BETA = "server-side-fallback-2026-07-01"
DEFAULT_MAX_TOKENS = 32000

# USD per million tokens: input, output, cache read, cache write.
# Paid-tier list prices; on Gemini's free tier the real cost is $0.
PRICING: dict[str, tuple[float, float, float, float]] = {
    "claude-opus-5-5": (4.00, 20.00, 0.20, 5.00),
    "claude-sonnet-5-5": (2.00, 10.00, 0.10, 2.50),
    "gemini-3.8-flash": (0.75, 3.75, 0.075, 0.0),  # until 2026-12-31; doubles from 2027-01-01
}


class LLMError(Exception):
    """An AI call failed; the message is written for the student to read."""


@dataclass(frozen=True)
class Prompt:
    system: str  # shared rules; identical across a lecture's calls
    context: str  # the transcript; identical across a lecture's calls (cached). May be empty.
    task: str  # what this call should do; varies
    images: tuple[bytes, ...] = ()  # JPEG images, sent before the task (slides)


class LLM(Protocol):
    def structured(
        self,
        prompt: Prompt,
        schema: type[T],
        *,
        purpose: str,
        lecture_id: str | None,
        effort: Effort = "medium",
        max_tokens: int = DEFAULT_MAX_TOKENS,
    ) -> T: ...


def cost_usd(model: str, input_tokens: int, output_tokens: int, cache_read: int, cache_write: int) -> float:
    p = PRICING.get(model)
    if p is None:
        return 0.0
    return (input_tokens * p[0] + output_tokens * p[1] + cache_read * p[2] + cache_write * p[3]) / 1_000_000


class ClaudeClient:
    def __init__(
        self, settings: Settings, engine: Engine, client: anthropic.Anthropic | None = None, *, interactive: bool = False
    ):
        self.model = settings.claude_model
        self.engine = engine
        try:
            self._client = client or anthropic.Anthropic(
                api_key=settings.require_api_key(),
                max_retries=1 if interactive else 3,
                timeout=90.0 if interactive else 600.0,
            )
        except MissingApiKeyError as e:
            raise LLMError(
                "No Anthropic API key is set, so notes and Ask can't work yet. Add ANTHROPIC_API_KEY to the "
                ".env file in the project folder, restart the backend, then try again."
            ) from e

    def structured(
        self,
        prompt: Prompt,
        schema: type[T],
        *,
        purpose: str,
        lecture_id: str | None,
        effort: Effort = "medium",
        max_tokens: int = DEFAULT_MAX_TOKENS,
    ) -> T:
        started = time.monotonic()
        try:
            with self._client.beta.messages.stream(
                model=self.model,
                max_tokens=max_tokens,
                system=[{"type": "text", "text": prompt.system}],
                messages=[{"role": "user", "content": _claude_content(prompt)}],
                output_format=schema,
                output_config={"effort": effort},
                betas=[FALLBACK_BETA],
                fallbacks="default",
            ) as stream:
                message = stream.get_final_message()
        except (ValidationError, ValueError) as e:
            log.warning("Claude output failed validation for %s: %s", purpose, e)
            raise LLMError("Claude returned notes in an unexpected format. Retry usually fixes this.") from e
        except anthropic.APIError as e:
            raise _friendly(e) from e

        self._log(message, purpose, lecture_id, time.monotonic() - started)

        if message.stop_reason == "refusal":
            raise LLMError("Claude declined to answer this request.")
        if message.stop_reason == "max_tokens":
            raise LLMError("Claude's answer was cut off because it was too long. Retry, or split the lecture.")
        parsed = message.parsed_output
        if parsed is None:
            raise LLMError("Claude returned an empty answer. Retry usually fixes this.")
        return parsed

    def _log(self, message: object, purpose: str, lecture_id: str | None, duration_s: float) -> None:
        usage = getattr(message, "usage", None)
        read = lambda name: int(getattr(usage, name, 0) or 0)  # noqa: E731
        record_usage(
            self.engine,
            lecture_id=lecture_id,
            purpose=purpose,
            model=getattr(message, "model", None) or self.model,
            input_tokens=read("input_tokens"),
            output_tokens=read("output_tokens"),
            cache_read=read("cache_read_input_tokens"),
            cache_write=read("cache_creation_input_tokens"),
            duration_s=duration_s,
            stop_reason=getattr(message, "stop_reason", None),
            request_id=getattr(message, "_request_id", None),
        )


def _claude_content(prompt: Prompt) -> list[dict]:
    content: list[dict] = []
    if prompt.context:
        content.append({"type": "text", "text": prompt.context, "cache_control": {"type": "ephemeral"}})
    content += [
        {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(img).decode()}}
        for img in prompt.images
    ]
    content.append({"type": "text", "text": prompt.task})
    return content


def record_usage(
    engine: Engine,
    *,
    lecture_id: str | None,
    purpose: str,
    model: str,
    input_tokens: int,
    output_tokens: int,
    cache_read: int,
    cache_write: int,
    duration_s: float,
    stop_reason: str | None,
    request_id: str | None,
) -> None:
    """Log one call's tokens and (paid-tier) cost to the LlmCall table. Never raises."""
    row = LlmCall(
        lecture_id=lecture_id,
        purpose=purpose,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cache_read_tokens=cache_read,
        cache_write_tokens=cache_write,
        cost_usd=cost_usd(model, input_tokens, output_tokens, cache_read, cache_write),
        duration_s=round(duration_s, 2),
        stop_reason=stop_reason,
        request_id=request_id,
    )
    log.info(
        "%s %s: in=%d out=%d cache_read=%d cache_write=%d $%.4f %.1fs",
        model, purpose, input_tokens, output_tokens, cache_read, cache_write, row.cost_usd, duration_s,
    )
    try:
        with Session(engine) as s:
            s.add(row)
            s.commit()
    except Exception:  # logging must never fail the stage (e.g. lecture deleted meanwhile)
        log.exception("Could not record LLM usage")


def _friendly(e: anthropic.APIError) -> LLMError:
    if isinstance(e, anthropic.AuthenticationError):
        return LLMError("The Anthropic API key was rejected. Check ANTHROPIC_API_KEY in .env, restart, then Retry.")
    if isinstance(e, anthropic.PermissionDeniedError):
        return LLMError("This API key isn't allowed to use the Claude model. Check your Anthropic account.")
    if isinstance(e, anthropic.RateLimitError):
        return LLMError("The Claude API rate limit was reached. Wait a minute, then Retry.")
    if isinstance(e, anthropic.BadRequestError):
        return LLMError(f"The Claude API rejected the request: {e.message}")
    if isinstance(e, anthropic.APIConnectionError):
        return LLMError("Couldn't reach the Claude API. Check your internet connection, then Retry.")
    if isinstance(e, anthropic.APIStatusError) and e.status_code >= 500:
        return LLMError("The Claude API is temporarily unavailable. Retry in a few minutes.")
    return LLMError(f"Claude API error: {e}")


def get_llm(settings: Settings, engine: Engine, *, interactive: bool = False) -> LLM:
    """`interactive=True` for calls a student is waiting on (Ask): a short timeout and
    few retries, so a slow or rate-limited API fails within about a minute instead
    of leaving the request hanging. Background pipeline calls keep the patient settings."""
    if settings.llm_provider == "claude":
        return ClaudeClient(settings, engine, interactive=interactive)
    from app.llm.gemini import GeminiClient  # imported lazily: only needed for Gemini

    return GeminiClient(settings, engine, interactive=interactive)

_real_get_llm = get_llm  # tests swap get_llm for a fake; this keeps the real one reachable

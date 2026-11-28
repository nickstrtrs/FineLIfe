"""Google Gemini (the default provider), via the google-genai SDK.

Same contract as ClaudeClient (`LLM` in client.py):
- the shared system prompt goes in `system_instruction` and the transcript is the
  first part of the message, so every call for a lecture starts with the same
  prefix; Gemini caches that automatically ("implicit caching", once the prefix
  is ~4k tokens);
- structured output: the Pydantic model's JSON schema, then validated with Pydantic;
- the SDK retries rate limits (429) and server errors with exponential back-off;
  the free tier has low per-minute limits, so this matters;
- blocked or truncated answers are reported, never parsed;
- usage is logged to the LlmCall table.
"""

import logging
import time

from google import genai
from google.genai import errors, types
from pydantic import ValidationError
from sqlalchemy import Engine

from app.config import MissingApiKeyError, Settings
from app.llm.client import DEFAULT_MAX_TOKENS, Effort, LLMError, Prompt, T, record_usage

log = logging.getLogger(__name__)

THINKING: dict[str, types.ThinkingLevel] = {
    "low": types.ThinkingLevel.LOW,
    "medium": types.ThinkingLevel.MEDIUM,
    "high": types.ThinkingLevel.HIGH,
    "xhigh": types.ThinkingLevel.HIGH,  # Flash models top out at HIGH
    "max": types.ThinkingLevel.HIGH,
}

BLOCKED_FINISH = {
    types.FinishReason.SAFETY,
    types.FinishReason.PROHIBITED_CONTENT,
    types.FinishReason.BLOCKLIST,
    types.FinishReason.SPII,
    types.FinishReason.RECITATION,
    types.FinishReason.MODEL_ARMOR,
}

RETRY = types.HttpRetryOptions(
    attempts=4,  # 1 try + 3 retries
    initial_delay=2.0,
    max_delay=60.0,
    exp_base=2.0,
    jitter=1.0,
    http_status_codes=[408, 429, 500, 502, 503, 504],
)
# Per attempt. Even a 2-hour lecture's outline or notes take well under this; a call
# that runs longer is stuck, and failing lets Retry try again instead of waiting silently.
TIMEOUT_MS = 3 * 60 * 1000

# A student is waiting (Ask): fail within about a minute and a half rather than retry for long.
INTERACTIVE_RETRY = types.HttpRetryOptions(
    attempts=3,
    initial_delay=2.0,
    max_delay=10.0,
    exp_base=2.0,
    jitter=1.0,
    http_status_codes=[408, 429, 500, 502, 503, 504],
)
INTERACTIVE_TIMEOUT_MS = 90 * 1000


class GeminiClient:
    def __init__(self, settings: Settings, engine: Engine, client: genai.Client | None = None, *, interactive: bool = False):
        self.model = settings.gemini_model
        self.engine = engine
        if client is not None:
            self._client = client
            return
        try:
            key = settings.require_gemini_key()
        except MissingApiKeyError as e:
            raise LLMError(
                "No Gemini API key is set, so notes and Ask can't work yet. Get a free key at "
                "https://aistudio.google.com/apikey, add GEMINI_API_KEY=<your key> to the .env file "
                "in the project folder, restart the backend, then try again."
            ) from e
        self._client = genai.Client(
            api_key=key,
            http_options=types.HttpOptions(
                timeout=INTERACTIVE_TIMEOUT_MS if interactive else TIMEOUT_MS,
                retry_options=INTERACTIVE_RETRY if interactive else RETRY,
            ),
        )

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
        config = types.GenerateContentConfig(
            system_instruction=prompt.system,
            response_mime_type="application/json",
            response_json_schema=schema.model_json_schema(),
            thinking_config=types.ThinkingConfig(thinking_level=THINKING[effort]),
            max_output_tokens=max_tokens,
        )
        parts = [types.Part(text=prompt.context)] if prompt.context else []  # shared prefix first
        parts += [types.Part.from_bytes(data=img, mime_type="image/jpeg") for img in prompt.images]
        parts.append(types.Part(text=prompt.task))
        contents = [types.Content(role="user", parts=parts)]
        started = time.monotonic()
        log.info(
            "Gemini %s: request sent to %s (prompt about %d tokens, thinking %s); waiting for the answer...",
            purpose, self.model, (len(prompt.system) + len(prompt.context) + len(prompt.task)) // 4, effort,
        )
        try:
            response = self._client.models.generate_content(model=self.model, contents=contents, config=config)
        except errors.APIError as e:
            log.warning("Gemini %s failed after %.0fs: %s %s", purpose, time.monotonic() - started, e.code, e.message)
            raise _friendly(e) from e
        except Exception as e:  # network/transport errors from the HTTP layer
            waited = time.monotonic() - started
            if "timeout" in type(e).__name__.lower():
                log.warning("Gemini %s: no answer after %.0fs (%s)", purpose, waited, type(e).__name__)
                raise LLMError(
                    f"Gemini didn't answer in time (waited {waited / 60:.0f} min over several tries). "
                    "It may be overloaded: try again in a few minutes."
                ) from e
            log.exception("Gemini request failed for %s", purpose)
            raise LLMError("Couldn't reach the Gemini API. Check your internet connection, then Retry.") from e

        candidates = response.candidates or []
        finish = candidates[0].finish_reason if candidates else None
        blocked = response.prompt_feedback.block_reason if response.prompt_feedback else None
        self._log(response, purpose, lecture_id, time.monotonic() - started, finish or blocked)

        if blocked:
            raise LLMError(f"Gemini declined to answer this request (blocked: {_name(blocked)}).")
        if finish in BLOCKED_FINISH:
            raise LLMError(f"Gemini declined to answer this request ({_name(finish)}).")
        if finish == types.FinishReason.MAX_TOKENS:
            raise LLMError("Gemini's answer was cut off because it was too long. Retry, or split the lecture.")
        text = (response.text or "").strip() if candidates else ""
        if not text:
            raise LLMError("Gemini returned an empty answer. Retry usually fixes this.")
        try:
            return schema.model_validate_json(text)
        except ValidationError as e:
            log.warning("Gemini output failed validation for %s: %s", purpose, e)
            raise LLMError("Gemini returned an answer in an unexpected format. Trying again usually fixes this.") from e

    def _log(self, response: object, purpose: str, lecture_id: str | None, duration_s: float, stop: object) -> None:
        usage = getattr(response, "usage_metadata", None)
        read = lambda name: int(getattr(usage, name, 0) or 0)  # noqa: E731
        cached = read("cached_content_token_count")
        record_usage(
            self.engine,
            lecture_id=lecture_id,
            purpose=purpose,
            model=self.model,
            input_tokens=max(0, read("prompt_token_count") - cached),  # prompt count includes cached tokens
            output_tokens=read("candidates_token_count") + read("thoughts_token_count"),  # thinking is billed as output
            cache_read=cached,
            cache_write=0,  # implicit caching has no write charge
            duration_s=duration_s,
            stop_reason=_name(stop) if stop else None,
            request_id=getattr(response, "response_id", None),
        )


def _name(value: object) -> str:
    return str(getattr(value, "name", value))


def _friendly(e: errors.APIError) -> LLMError:
    code = e.code or 0
    message = e.message or str(e)
    lower = message.lower()
    if "api key" in lower or "api_key" in lower:
        return LLMError("The Gemini API key was rejected. Check GEMINI_API_KEY in .env, restart, then Retry.")
    if code == 429:
        return LLMError(
            "Gemini's free-tier limit was reached. Wait a minute and press Retry; "
            "if it keeps happening, the daily limit is used up, so try again tomorrow."
        )
    if code == 404:
        return LLMError(f"The Gemini model wasn't found ({message}). Check GEMINI_MODEL in .env.")
    if code in (401, 403):
        return LLMError(f"This Gemini API key isn't allowed to use the model: {message}")
    if "location" in lower and "not supported" in lower:
        return LLMError("The Gemini API isn't available in your region.")
    if code >= 500:
        return LLMError("The Gemini API is temporarily unavailable. Retry in a few minutes.")
    return LLMError(f"The Gemini API rejected the request: {message}")

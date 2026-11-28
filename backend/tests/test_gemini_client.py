"""GeminiClient with the network call stubbed: request shape, finish/block reasons, errors, usage logging."""

from types import SimpleNamespace

import pytest
from google.genai import errors, types
from pydantic import BaseModel
from sqlmodel import Session, select

from app.config import Settings
from app.db import init_db
from app.llm.client import LLMError, Prompt, get_llm
from app.llm.gemini import GeminiClient
from app.llm.schemas import TopicNotes
from app.models import LlmCall


class Answer(BaseModel):
    value: str


def response(text='{"value": "ok"}', finish=types.FinishReason.STOP, block=None, prompt=1000, cached=0, out=200, thoughts=300):
    return SimpleNamespace(
        text=text,
        candidates=[SimpleNamespace(finish_reason=finish)] if finish is not None else [],
        prompt_feedback=SimpleNamespace(block_reason=block) if block else None,
        usage_metadata=SimpleNamespace(
            prompt_token_count=prompt, cached_content_token_count=cached, candidates_token_count=out, thoughts_token_count=thoughts
        ),
        response_id="resp_1",
    )


class FakeGenAI:
    def __init__(self, result=None, error=None):
        self.calls: list[dict] = []
        outer = self

        class Models:
            def generate_content(self, **kw):
                outer.calls.append(kw)
                if error:
                    raise error
                return result

        self.models = Models()


PROMPT = Prompt(system="rules", context="<transcript>L0 [0:00] hello</transcript>", task="do it")


@pytest.fixture
def engine(tmp_path):
    return init_db(tmp_path / "gem.db")


def make(settings, engine, fake):
    return GeminiClient(settings, engine, client=fake)


def test_request_shape(settings, engine):
    fake = FakeGenAI(response())
    out = make(settings, engine, fake).structured(PROMPT, Answer, purpose="t", lecture_id=None, effort="low")
    assert out == Answer(value="ok")
    kw = fake.calls[0]
    assert kw["model"] == "gemini-3.8-flash"
    cfg: types.GenerateContentConfig = kw["config"]
    assert cfg.system_instruction == "rules"
    assert cfg.response_mime_type == "application/json"
    assert cfg.response_json_schema == Answer.model_json_schema()
    assert cfg.thinking_config.thinking_level == types.ThinkingLevel.LOW
    # shared prefix (transcript) first, varying task last -> implicit cache can hit
    parts = kw["contents"][0].parts
    assert [p.text for p in parts] == [PROMPT.context, PROMPT.task]


def test_nested_schema_is_sent_for_notes(settings, engine):
    notes = TopicNotes(summary="s", key_points=[], glossary=[], flashcards=[], quiz=[])
    fake = FakeGenAI(response(text=notes.model_dump_json()))
    assert make(settings, engine, fake).structured(PROMPT, TopicNotes, purpose="t", lecture_id=None) == notes
    assert "$defs" in fake.calls[0]["config"].response_json_schema


def test_usage_logged_cached_tokens_split_out(settings, engine):
    make(settings, engine, FakeGenAI(response(prompt=10_000, cached=8_000, out=500, thoughts=1_500))).structured(
        PROMPT, Answer, purpose="notes:2", lecture_id=None
    )
    with Session(engine) as s:
        row = s.exec(select(LlmCall)).one()
    assert (row.input_tokens, row.cache_read_tokens, row.output_tokens) == (2_000, 8_000, 2_000)
    assert row.model == "gemini-3.8-flash" and row.stop_reason == "STOP" and row.request_id == "resp_1"
    assert row.cost_usd == pytest.approx((2_000 * 0.75 + 2_000 * 3.75 + 8_000 * 0.075) / 1e6)  # paid-tier equivalent


@pytest.mark.parametrize(
    "resp,expected",
    [
        (response(block=types.BlockedReason.SAFETY, finish=None), "declined"),
        (response(finish=types.FinishReason.SAFETY), "declined"),
        (response(finish=types.FinishReason.RECITATION), "declined"),
        (response(finish=types.FinishReason.MAX_TOKENS), "cut off"),
        (response(text=""), "empty answer"),
        (response(finish=None), "empty answer"),
        (response(text='{"wrong": 1}'), "unexpected format"),
        (response(text="not json"), "unexpected format"),
    ],
)
def test_bad_responses_raise_friendly_errors(settings, engine, resp, expected):
    with pytest.raises(LLMError, match=expected):
        make(settings, engine, FakeGenAI(resp)).structured(PROMPT, Answer, purpose="t", lecture_id=None)


def _err(cls, code, message, status):
    return cls(code, {"error": {"code": code, "message": message, "status": status}})


@pytest.mark.parametrize(
    "error,expected",
    [
        (_err(errors.ClientError, 400, "API key not valid. Please pass a valid API key.", "INVALID_ARGUMENT"), "key was rejected"),
        (_err(errors.ClientError, 429, "Resource has been exhausted (e.g. check quota).", "RESOURCE_EXHAUSTED"), "free-tier limit"),
        (_err(errors.ClientError, 404, "models/gemini-x is not found", "NOT_FOUND"), "GEMINI_MODEL"),
        (_err(errors.ClientError, 400, "User location is not supported for the API use.", "FAILED_PRECONDITION"), "region"),
        (_err(errors.ServerError, 503, "The model is overloaded.", "UNAVAILABLE"), "temporarily unavailable"),
        (_err(errors.ClientError, 400, "Invalid JSON schema", "INVALID_ARGUMENT"), "rejected the request: Invalid JSON schema"),
        (ConnectionError("dns failure"), "Couldn't reach"),
    ],
)
def test_api_errors_become_friendly(settings, engine, error, expected):
    with pytest.raises(LLMError, match=expected):
        make(settings, engine, FakeGenAI(error=error)).structured(PROMPT, Answer, purpose="t", lecture_id=None)


def test_missing_key_is_a_friendly_error(settings, engine):
    with pytest.raises(LLMError, match="No Gemini API key.*aistudio.google.com/apikey"):
        GeminiClient(settings, engine)


def test_provider_switch(settings, engine, monkeypatch):
    from app.llm.client import ClaudeClient

    g = Settings(_env_file=None, data_dir=settings.data_dir, gemini_api_key="g-key")
    assert isinstance(get_llm(g, engine), GeminiClient)
    c = Settings(_env_file=None, data_dir=settings.data_dir, llm_provider="claude", anthropic_api_key="a-key")
    assert isinstance(get_llm(c, engine), ClaudeClient)
    assert (g.parallel_calls, c.parallel_calls) == (2, 4)


def test_google_api_key_alias(tmp_path, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("GOOGLE_API_KEY", "from-google-var")
    assert Settings(_env_file=None, data_dir=tmp_path).gemini_api_key == "from-google-var"


def test_interactive_calls_fail_fast(settings, engine, monkeypatch):
    """Ask (a student is waiting) gets a short timeout and few retries; the pipeline stays patient."""
    from app.llm import gemini

    made = []
    monkeypatch.setattr(gemini.genai, "Client", lambda **kw: made.append(kw["http_options"]) or object())
    g = Settings(_env_file=None, data_dir=settings.data_dir, gemini_api_key="g-key")
    get_llm(g, engine)
    get_llm(g, engine, interactive=True)
    background, interactive = made
    assert (background.timeout, background.retry_options.attempts) == (3 * 60 * 1000, 4)
    assert (interactive.timeout, interactive.retry_options.attempts) == (90_000, 3)
    assert interactive.retry_options.http_status_codes == background.retry_options.http_status_codes


def test_timeout_is_a_clear_error(settings, engine):
    class ReadTimeout(Exception):  # the HTTP layer's timeout exception, by name
        pass

    with pytest.raises(LLMError, match="didn't answer in time"):
        make(settings, engine, FakeGenAI(error=ReadTimeout("timed out"))).structured(PROMPT, Answer, purpose="t", lecture_id=None)


def test_images_are_sent_between_context_and_task(settings, engine):
    fake = FakeGenAI(response())
    make(settings, engine, fake).structured(Prompt("sys", "", "read these", images=(b"\xff\xd8one", b"\xff\xd8two")), Answer, purpose="slides:0", lecture_id=None)
    parts = fake.calls[0]["contents"][0].parts
    assert [p.text for p in parts] == [None, None, "read these"]  # no empty context part
    assert [(p.inline_data.mime_type, p.inline_data.data) for p in parts[:2]] == [("image/jpeg", b"\xff\xd8one"), ("image/jpeg", b"\xff\xd8two")]

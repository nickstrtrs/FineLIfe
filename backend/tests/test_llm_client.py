"""ClaudeClient with the Anthropic SDK stubbed out: request shape, stop reasons, errors, usage logging."""

from types import SimpleNamespace

import anthropic
import httpx2
import pytest
from pydantic import BaseModel
from sqlmodel import Session, select

from app.db import init_db
from app.llm.client import FALLBACK_BETA, ClaudeClient, LLMError, Prompt, cost_usd
from app.models import LlmCall


class Answer(BaseModel):
    value: str


class FakeStream:
    def __init__(self, message=None, error=None):
        self.message, self.error = message, error

    def __enter__(self):
        if self.error:
            raise self.error
        return self

    def __exit__(self, *a):
        return False

    def get_final_message(self):
        return self.message


class FakeSDK:
    def __init__(self, message=None, error=None):
        self.calls: list[dict] = []
        outer = self

        class Msgs:
            def stream(self, **kw):
                outer.calls.append(kw)
                return FakeStream(message, error)

        self.beta = SimpleNamespace(messages=Msgs())


def message(stop_reason="end_turn", parsed=Answer(value="ok"), **usage):
    u = dict(input_tokens=100, output_tokens=50, cache_read_input_tokens=0, cache_creation_input_tokens=0) | usage
    return SimpleNamespace(stop_reason=stop_reason, parsed_output=parsed, usage=SimpleNamespace(**u), model="claude-opus-5-5", _request_id="req_1")


PROMPT = Prompt(system="rules", context="L0 [0:00] hello", task="do it")


@pytest.fixture
def engine(tmp_path):
    return init_db(tmp_path / "llm.db")


def make(settings, engine, sdk):
    return ClaudeClient(settings, engine, client=sdk)


def test_request_shape(settings, engine):
    sdk = FakeSDK(message())
    out = make(settings, engine, sdk).structured(PROMPT, Answer, purpose="t", lecture_id=None, effort="low")
    assert out == Answer(value="ok")
    kw = sdk.calls[0]
    assert kw["model"] == "claude-opus-5-5"
    assert kw["output_format"] is Answer
    assert kw["output_config"] == {"effort": "low"}
    assert kw["betas"] == [FALLBACK_BETA] and kw["fallbacks"] == "default"
    assert kw["system"] == [{"type": "text", "text": "rules"}]
    context, task = kw["messages"][0]["content"]
    assert context == {"type": "text", "text": "L0 [0:00] hello", "cache_control": {"type": "ephemeral"}}
    assert task == {"type": "text", "text": "do it"}  # varying part comes after the cache breakpoint


def test_usage_is_logged_with_cost(settings, engine):
    sdk = FakeSDK(message(input_tokens=1000, output_tokens=2000, cache_read_input_tokens=10000, cache_creation_input_tokens=0))
    make(settings, engine, sdk).structured(PROMPT, Answer, purpose="notes:1", lecture_id=None)
    with Session(engine) as s:
        row = s.exec(select(LlmCall)).one()
    assert (row.purpose, row.input_tokens, row.output_tokens, row.cache_read_tokens) == ("notes:1", 1000, 2000, 10000)
    assert row.cost_usd == pytest.approx((1000 * 4 + 2000 * 20 + 10000 * 0.2) / 1e6)
    assert row.request_id == "req_1"


@pytest.mark.parametrize(
    "stop,parsed,expected",
    [("refusal", None, "declined"), ("max_tokens", Answer(value="x"), "cut off"), ("end_turn", None, "empty answer")],
)
def test_bad_stop_reasons_raise_friendly_errors(settings, engine, stop, parsed, expected):
    with pytest.raises(LLMError, match=expected):
        make(settings, engine, FakeSDK(message(stop_reason=stop, parsed=parsed))).structured(PROMPT, Answer, purpose="t", lecture_id=None)


def _resp(code):
    return httpx2.Response(code, request=httpx2.Request("POST", "https://api.anthropic.com/v1/messages"))


@pytest.mark.parametrize(
    "error,expected",
    [
        (anthropic.AuthenticationError("bad key", response=_resp(401), body=None), "key was rejected"),
        (anthropic.RateLimitError("slow down", response=_resp(429), body=None), "rate limit"),
        (anthropic.InternalServerError("boom", response=_resp(500), body=None), "temporarily unavailable"),
        (anthropic.APIConnectionError(request=httpx2.Request("POST", "https://x")), "Couldn't reach"),
    ],
)
def test_api_errors_become_friendly(settings, engine, error, expected):
    with pytest.raises(LLMError, match=expected):
        make(settings, engine, FakeSDK(error=error)).structured(PROMPT, Answer, purpose="t", lecture_id=None)


def test_missing_key_is_a_friendly_error(settings, engine):
    with pytest.raises(LLMError, match="No Anthropic API key"):
        ClaudeClient(settings, engine)  # settings fixture has no key


def test_cost_unknown_model_is_zero():
    assert cost_usd("some-other-model", 1, 1, 1, 1) == 0.0

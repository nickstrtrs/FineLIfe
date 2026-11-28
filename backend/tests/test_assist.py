"""Profile helpers: one word for an interest; settings from the student's description."""

from app.llm.client import LLMError


def test_interest_becomes_one_clean_word(client, fake_llm):
    r = client.post("/api/assist/interest", json={"said": "I really love watching formula", "lang": "en"})
    assert r.status_code == 200 and r.json() == {"interest": "Formula"}  # quotes and "!" removed
    assert "in English" in fake_llm.prompts[-1].task and "<said>\nI really love watching formula\n</said>" in fake_llm.prompts[-1].task


def test_interest_needs_text(client):
    assert client.post("/api/assist/interest", json={"said": "", "lang": "el"}).status_code == 422


def test_accessibility_settings_from_a_description(client, fake_llm):
    r = client.post("/api/assist/accessibility", json={"said": "I have dyslexia and low vision", "lang": "el", "current": {"textScale": 1}})
    body = r.json()
    assert r.status_code == 200
    assert body["font"] == "dyslexia" and body["read_aloud"] is True and body["text_scale"] == 2  # 3 clamped to 2
    task = fake_llm.prompts[-1].task
    assert "<said>\nI have dyslexia and low vision\n</said>" in task and '"textScale": 1' in task and "in Greek" in task


def test_accessibility_ai_error(client, fake_llm):
    fake_llm.fail["assist:accessibility"] = LLMError("Gemini is temporarily unavailable.")
    r = client.post("/api/assist/accessibility", json={"said": "ADHD", "lang": "en"})
    assert r.status_code == 502 and "unavailable" in r.json()["detail"]


def test_description_is_not_stored(client, fake_llm):
    from sqlmodel import Session, select

    from app.db import get_engine
    from app.models import LlmCall

    client.post("/api/assist/accessibility", json={"said": "my private words", "lang": "en"})
    with Session(get_engine()) as s:
        rows = s.exec(select(LlmCall)).all()
    assert all("private" not in (r.purpose + (r.stop_reason or "")) for r in rows)

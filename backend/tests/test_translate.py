"""Lecture text in the UI language: translation on request, cached, structure unchanged."""

import pytest
from sqlmodel import Session, select

from app.db import get_engine
from app.llm.client import LLMError
from app.models import TextTranslation
from app.translate import greek_share, source_language
from tests.conftest import wait_for_status
from tests.media_fixtures import make_audio, make_pdf


@pytest.fixture
def lecture_id(client, tmp_path):
    """A processed recording; the fake transcriber says it is English."""
    with make_audio(tmp_path / "lecture.mp3").open("rb") as f:
        lid = client.post("/api/lectures", files={"file": ("lecture.mp3", f)}).json()["id"]
    assert wait_for_status(client, lid)["status"] == "ready"
    return lid


def test_notes_in_greek(client, fake_llm, lecture_id):
    plain = client.get(f"/api/lectures/{lecture_id}/notes").json()
    el = client.get(f"/api/lectures/{lecture_id}/notes?lang=el").json()
    assert el["translation_error"] is None
    t0, p0 = el["topics"][0], plain["topics"][0]
    assert t0["title"] == f"[el] {p0['title']}" and t0["notes"]["summary"] == f"[el] {p0['notes']['summary']}"
    q, pq = t0["notes"]["quiz"][0], p0["notes"]["quiz"][0]
    assert q["options"] == [f"[el] {o}" for o in pq["options"]] and q["correct_index"] == pq["correct_index"] and q["line"] == pq["line"]
    assert (t0["start_seg"], t0["start_s"]) == (p0["start_seg"], p0["start_s"])  # structure and times unchanged


def test_english_lecture_needs_no_english_translation(client, fake_llm, lecture_id):
    n = len(fake_llm.calls)
    assert client.get(f"/api/lectures/{lecture_id}/notes?lang=en").json()["topics"][0]["title"] == "Topic 0"
    assert len(fake_llm.calls) == n


def test_translations_are_cached(client, fake_llm, lecture_id):
    client.get(f"/api/lectures/{lecture_id}/transcript?lang=el")
    n = fake_llm.calls.count("translate:el")
    segs = client.get(f"/api/lectures/{lecture_id}/transcript?lang=el").json()["segments"]
    assert fake_llm.calls.count("translate:el") == n
    assert segs[0]["text"] == "[el] Sentence number 0." and segs[0]["start_s"] == 0


def test_translation_failure_keeps_the_original(client, fake_llm, lecture_id):
    fake_llm.fail["translate:el"] = LLMError("Gemini's free-tier limit was reached.")
    body = client.get(f"/api/lectures/{lecture_id}/transcript?lang=el").json()
    assert body["segments"][0]["text"] == "Sentence number 0."
    assert "free-tier" in body["translation_error"]


def test_misaligned_translation_is_not_used(client, fake_llm, lecture_id):
    fake_llm.translation_drop_one = True
    body = client.get(f"/api/lectures/{lecture_id}/notes?lang=el").json()
    assert body["topics"][0]["title"] == "Topic 0" and body["translation_error"]
    with Session(get_engine()) as s:
        assert s.exec(select(TextTranslation)).all() == []


def test_greek_pdf_shown_in_english(client, fake_llm, tmp_path):
    pdf = make_pdf(tmp_path / "greek.pdf", [["Transport", "(greek page)"]])
    lid = client.post("/api/lectures", files={"file": ("greek.pdf", pdf.open("rb"))}).json()["id"]
    assert wait_for_status(client, lid)["status"] == "ready"
    segs = client.get(f"/api/lectures/{lid}/transcript?lang=en").json()["segments"]
    assert segs[0]["text"] == "[en] Transport (greek page)"  # language unknown: translated (the model returns English unchanged)


def test_ask_and_adapt_use_the_ui_language(client, fake_llm, lecture_id):
    client.post(f"/api/lectures/{lecture_id}/ask", json={"question": "What?", "lang": "el"})
    assert "- Answer in Greek." in fake_llm.prompts[-1].task
    client.post(f"/api/lectures/{lecture_id}/ask", json={"question": "What?"})
    assert "Answer in the language the student asks in." in fake_llm.prompts[-1].task
    topic = client.get(f"/api/lectures/{lecture_id}/notes").json()["topics"][0]
    client.post(f"/api/topics/{topic['id']}/adapt", json={"interest": "trains", "lang": "el"})
    assert "- Write in Greek. Use short" in fake_llm.prompts[-1].task
    n = len(fake_llm.calls)
    assert client.post(f"/api/topics/{topic['id']}/adapt", json={"interest": "trains", "lang": "en"}).json()["cached"] is False
    assert len(fake_llm.calls) == n + 1  # another language is another cache entry


def test_chat_history_in_another_language(client, fake_llm, lecture_id):
    client.post(f"/api/lectures/{lecture_id}/ask", json={"question": "What?"})
    chat = client.get(f"/api/lectures/{lecture_id}/chat?lang=el").json()
    assert chat[0]["text"] == "[el] What?" and chat[1]["parts"][0]["text"].startswith("[el] ") and chat[1]["parts"][0]["lines"] == [0, 1]


def test_language_detection():
    assert greek_share("Γεια σου κόσμε") == 1 and greek_share("TCP") == 0
    assert source_language("en", []) == "en"
    assert source_language(None, ["Το πρωτόκολλο TCP"]) == "el"
    assert source_language(None, ["Bonjour"]) == "other"


def test_mixed_language_notes_are_all_translated():
    """Per text, not per lecture: an English card in a Greek lecture is translated for a Greek UI, and the reverse."""
    from app.translate import _needs_translation

    assert _needs_translation("What does the SYN flag start?", "el", "el")  # English card, Greek lecture
    assert not _needs_translation("TCP", "el", "el") and not _needs_translation("Τι κάνει το SYN;", "el", "el")
    assert _needs_translation("Τι κάνει το SYN;", "en", "en")  # Greek card, English lecture
    assert not _needs_translation("What does SYN do?", "en", "en") and not _needs_translation("42 + 1", "en", "other")


def test_one_dropped_item_is_retried(client, fake_llm, lecture_id):
    calls = {"n": 0}
    real = fake_llm.structured

    def flaky(prompt, schema, **kw):
        calls["n"] += 1
        out = real(prompt, schema, **kw)
        if kw["purpose"].startswith("translate") and calls["n"] == 1:
            out.items = out.items[:-1]  # the first, big batch comes back one short
        return out

    fake_llm.structured = flaky
    body = client.get(f"/api/lectures/{lecture_id}/notes?lang=el").json()
    assert body["translation_error"] is None
    assert body["topics"][0]["title"].startswith("[el] ") and calls["n"] >= 3  # the big batch, then its two halves

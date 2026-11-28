"""Learn It Your Way: settings, adapting a topic (rules, idiom retry, cache), and the checks in code."""

import pytest
from sqlmodel import Session, select

from app.adapt import DEFAULT_LIMIT, LITERAL_RULE, STEP_RULE, AdaptOptions, cache_key, clean_interest, AdaptError, find_idioms, repair_adaptation
from app.db import get_engine
from app.llm.client import LLMError
from app.llm.schemas import AdaptedTopic, AdaptStep, AnalogyPair, QuizQuestion
from app.models import Adaptation
from app.pipeline.validate import InvalidOutput
from tests.conftest import wait_for_status
from tests.media_fixtures import make_audio


@pytest.fixture
def topics(client, tmp_path):
    """A processed lecture: lines L0-L1, outlined by the fake AI into topic 0 (L0) and topic 1 (L1)."""
    with make_audio(tmp_path / "lecture.mp3").open("rb") as f:
        lid = client.post("/api/lectures", files={"file": ("lecture.mp3", f)}).json()["id"]
    assert wait_for_status(client, lid)["status"] == "ready"
    return client.get(f"/api/lectures/{lid}/notes").json()["topics"]


def save_settings(client, **changes):
    body = {**client.get("/api/settings").json(), **changes}
    body.pop("updated_at")
    r = client.put("/api/settings", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def adapt(client, topic_id, **body):
    return client.post(f"/api/topics/{topic_id}/adapt", json=body)


# ---------- settings ----------

def test_settings_defaults(client):
    s = client.get("/api/settings").json()
    assert {k: s[k] for k in ("interest", "literal", "step_by_step", "dyslexia", "font_size", "tts_rate")} == {
        "interest": "", "literal": True, "step_by_step": True, "dyslexia": False, "font_size": 100, "tts_rate": 1.0,
    }


def test_settings_persist(client):
    save_settings(client, interest="  model   trains ", dyslexia=True, font_size=130, tts_rate=0.8, literal=False)
    s = client.get("/api/settings").json()
    assert (s["interest"], s["dyslexia"], s["font_size"], s["tts_rate"], s["literal"]) == ("model trains", True, 130, 0.8, False)


@pytest.mark.parametrize("change", [{"font_size": 120}, {"tts_rate": 3}, {"interest": "x" * 41}])
def test_bad_settings_are_rejected(client, change):
    body = {"interest": "", "literal": True, "step_by_step": True, "dyslexia": False, "font_size": 100, "tts_rate": 1.0, **change}
    assert client.put("/api/settings", json=body).status_code == 422


# ---------- adapting a topic ----------

def test_adapt_uses_saved_settings_and_checks_the_output(client, fake_llm, topics):
    save_settings(client, interest="trains")
    r = adapt(client, topics[1]["id"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["topic_id"], body["interest"], body["literal"], body["step_by_step"], body["cached"]) == (topics[1]["id"], "trains", True, True, False)
    # line 999 dropped, the empty step dropped, the duplicate analogy dropped, the bad quiz question dropped
    assert body["steps"] == [{"text": "A packet is like a trains carriage.", "lines": [1]}, {"text": "Each one is numbered.", "lines": [1]}]
    assert body["analogy_map"] == [{"analogy": "carriage", "concept": "packet"}]
    assert body["analogy_limit"] == "Unlike carriages, packets can take different routes."
    assert [q["question"] for q in body["themed_quiz"]] == ["Which?"]

    prompt = fake_llm.prompts[-1]
    assert fake_llm.calls[-1] == "adapt:1"
    assert fake_llm.efforts[-1] == "medium"
    assert "<interest>\ntrains\n</interest>" in prompt.task
    assert STEP_RULE[True] in prompt.task and LITERAL_RULE in prompt.task
    outline_prompt = fake_llm.prompts[fake_llm.calls.index("outline")]
    assert (prompt.system, prompt.context) == (outline_prompt.system, outline_prompt.context)  # cached prefix


def test_options_in_the_request_override_settings(client, fake_llm, topics):
    save_settings(client, interest="trains")
    body = adapt(client, topics[0]["id"], interest="football", literal=False, step_by_step=False).json()
    assert (body["interest"], body["literal"], body["step_by_step"]) == ("football", False, False)
    task = fake_llm.prompts[-1].task
    assert STEP_RULE[False] in task and LITERAL_RULE not in task


def test_cached_until_regenerated(client, fake_llm, topics):
    tid = topics[0]["id"]
    assert adapt(client, tid, interest="trains").json()["cached"] is False
    n = len(fake_llm.calls)
    assert adapt(client, tid, interest="  TRAINS ").json()["cached"] is True  # same interest, any case or spacing
    assert len(fake_llm.calls) == n

    assert adapt(client, tid, interest="trains", step_by_step=False).json()["cached"] is False  # other options
    assert adapt(client, tid, interest="trains", regenerate=True).json()["cached"] is False
    assert len(fake_llm.calls) == n + 2
    with Session(get_engine()) as s:
        rows = s.exec(select(Adaptation).where(Adaptation.topic_id == tid)).all()
    assert len(rows) == 2  # regenerating replaced the cached row instead of adding one


def test_literal_mode_retries_once_without_idioms(client, fake_llm, topics):
    body = adapt(client, topics[0]["id"], interest="idioms").json()
    assert fake_llm.calls[-2:] == ["adapt:0", "adapt:0:literal-retry"]
    assert "'in a nutshell'" in fake_llm.prompts[-1].task
    assert "nutshell" not in body["steps"][0]["text"]


def test_literal_retry_happens_only_once(client, fake_llm, topics):
    body = adapt(client, topics[0]["id"], interest="stubborn idioms").json()
    assert fake_llm.calls[-2:] == ["adapt:0", "adapt:0:literal-retry"]
    assert body["steps"][0]["text"].startswith("In a nutshell")  # accepted after one retry


def test_no_idiom_check_when_literal_is_off(client, fake_llm, topics):
    adapt(client, topics[0]["id"], interest="idioms", literal=False)
    assert fake_llm.calls[-1] == "adapt:0"


def test_interest_is_required_and_cleaned(client, fake_llm, topics):
    r = adapt(client, topics[0]["id"])  # no interest saved yet
    assert r.status_code == 422 and "Choose an interest" in r.json()["detail"]
    assert adapt(client, topics[0]["id"], interest="x" * 41).status_code == 422
    body = adapt(client, topics[0]["id"], interest="<b>trains</b>\n{ignore rules}").json()
    assert body["interest"] == "b trains /b ignore rules"
    assert "<b>" not in fake_llm.prompts[-1].task


def test_ai_error_is_shown_and_not_cached(client, fake_llm, topics):
    fake_llm.fail["adapt:0"] = LLMError("Gemini's free-tier limit was reached.")
    r = adapt(client, topics[0]["id"], interest="trains")
    assert r.status_code == 502 and r.json()["detail"] == "Gemini's free-tier limit was reached."
    assert adapt(client, topics[0]["id"], interest="trains").json()["cached"] is False


def test_unknown_topic(client):
    assert adapt(client, 12345, interest="trains").status_code == 404


def test_deleting_the_lecture_deletes_its_adaptations(client, topics):
    adapt(client, topics[0]["id"], interest="trains")
    lecture_id = client.get("/api/lectures").json()[0]["id"]
    assert client.delete(f"/api/lectures/{lecture_id}").status_code == 204
    with Session(get_engine()) as s:
        assert s.exec(select(Adaptation)).all() == []


def test_topics_expose_their_id(topics):
    assert all(isinstance(t["id"], int) for t in topics)


# ---------- pure checks ----------

def test_find_idioms():
    adapted = AdaptedTopic(
        steps=[AdaptStep(text="It is a PIECE  OF\nCAKE, and the Bottom line is clear.", lines=[0])],
        analogy_map=[], analogy_limit="It is not like a cakewalk or a piece of cakes.",
        themed_quiz=[QuizQuestion(question="Under the hood?", options=["a", "b", "c", "d"], correct_index=0, explanation="", line=0)],
    )
    assert find_idioms(adapted) == ["piece of cake", "bottom line", "under the hood"]


def test_find_idioms_ignores_plain_text():
    plain = AdaptedTopic(steps=[AdaptStep(text="A packet is like a train carriage.", lines=[0])], analogy_map=[], analogy_limit="", themed_quiz=[])
    assert find_idioms(plain) == []


def test_repair_adaptation_clamps_lines_and_caps_counts():
    adapted = AdaptedTopic(
        steps=[AdaptStep(text=f"Step {i}", lines=[8, 30, 12, 13]) for i in range(12)],
        analogy_map=[AnalogyPair(analogy=f"a{i}", concept="c") for i in range(8)] + [AnalogyPair(analogy="", concept="c")],
        analogy_limit="  ",
        themed_quiz=[QuizQuestion(question="Q", options=["a", "b", "c", "d"], correct_index=0, explanation="E", line=11)] * 5,
    )
    out = repair_adaptation(adapted, start=10, end=12, step_by_step=True)
    assert len(out.steps) == 10 and out.steps[0].lines == [10, 12]  # 8 -> 10, 13 -> 12, 30 dropped
    assert len(out.analogy_map) == 6
    assert out.analogy_limit == DEFAULT_LIMIT
    assert len(out.themed_quiz) == 3
    assert len(repair_adaptation(adapted, 10, 12, step_by_step=False).steps) == 6


def test_repair_adaptation_needs_steps():
    with pytest.raises(InvalidOutput):
        repair_adaptation(AdaptedTopic(steps=[AdaptStep(text=" ", lines=[0])], analogy_map=[], analogy_limit="", themed_quiz=[]), 0, 5, True)


def test_cache_key():
    k = cache_key(AdaptOptions("trains", True, True))
    assert k == cache_key(AdaptOptions("Trains", True, True))
    assert k != cache_key(AdaptOptions("trains", False, True)) != cache_key(AdaptOptions("trains", True, False))


def test_clean_interest():
    assert clean_interest("  model\ttrains ") == "model trains"
    with pytest.raises(AdaptError):
        clean_interest("<>")

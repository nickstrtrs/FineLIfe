import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.transcribe import Transcript, TranscriptSegment, Word


@pytest.fixture
def settings(tmp_path, monkeypatch) -> Settings:
    """Isolated settings: a temp data dir, no real .env, no API key."""
    for var in ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "LLM_PROVIDER"):
        monkeypatch.delenv(var, raising=False)
    s = Settings(_env_file=None, data_dir=tmp_path / "data")
    s.ensure_dirs()
    monkeypatch.setattr("app.main.get_settings", lambda: s)
    return s


class FakeTranscriber:
    """Stands in for Whisper: one segment per second of audio, or a configured error."""

    def __init__(self) -> None:
        self.error: Exception | None = None
        self.calls = 0

    def transcribe(self, audio: Path, on_progress) -> Transcript:
        self.calls += 1
        on_progress(0.5)
        if self.error:
            raise self.error
        segs = []
        for i in range(2):
            words = (Word(" Sentence", i, i + 0.4), Word(" number", i + 0.4, i + 0.7), Word(f" {i}.", i + 0.7, i + 0.9))
            segs.append(TranscriptSegment(i, i + 0.9, f"Sentence number {i}.", words))
        on_progress(1.0)
        return Transcript(language="en", segments=segs)


@pytest.fixture
def fake_transcriber(monkeypatch) -> FakeTranscriber:
    fake = FakeTranscriber()
    monkeypatch.setattr("app.pipeline.transcribe.get_transcriber", lambda *a, **kw: fake)
    return fake


class FakeLLM:
    """Stands in for the AI model. Answers from the line ranges in the task text:
    the outline splits the transcript into two topics; notes cite the topic's lines.
    Ask: a question mentioning "pizza" isn't covered; one mentioning "made-up" cites
    a line that doesn't exist; anything else is answered citing lines 0 and 1.
    Set `answer` to return a specific `Answer` instead."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.prompts: list = []  # every Prompt received, in order
        self.efforts: list[str] = []
        self.fail: dict[str, Exception] = {}  # purpose -> error to raise (once)
        self.answer = None
        self.slides_read = 0
        self.translation_drop_one = False
        self.slide_reader = None

    def structured(self, prompt, schema, *, purpose, lecture_id, effort="medium", max_tokens=0):
        import re

        from app.llm.schemas import A11ySuggestion, AdaptedTopic, Answer, AnswerPart, Flashcard, InterestWord, SlideBatch, Translations, GlossaryTerm, KeyPoint, Outline, OutlineTopic, QuizQuestion, TopicNotes

        self.calls.append(purpose)
        self.prompts.append(prompt)
        self.efforts.append(effort)
        if purpose in self.fail:
            raise self.fail.pop(purpose)
        if schema is Translations:
            import json as _json

            items = _json.loads(re.search(r"<items>\n(.*)\n</items>", prompt.task, re.S).group(1))
            lang = "el" if "into Greek" in prompt.task else "en"
            if self.translation_drop_one:
                items = items[:-1]
            return Translations(items=[f"[{lang}] {x}" for x in items])
        if schema is InterestWord:
            said = re.search(r"<said>\n(.*)\n</said>", prompt.task, re.S).group(1)
            return InterestWord(interest=f"«{said.split()[-1].title()}»!")
        if schema is A11ySuggestion:
            said = re.search(r"<said>\n(.*)\n</said>", prompt.task, re.S).group(1).lower()
            dys = "dyslexia" in said
            return A11ySuggestion(
                text_scale=3 if "vision" in said else 1, font="dyslexia" if dys else "default", line_height=1.9 if dys else 1.6,
                letter_spacing=0.08 if dys else 0, word_spacing=0.12 if dys else 0, paragraph_spacing=1.75 if dys else 1,
                theme="system", strong_focus=False, calm="adhd" in said, focus_mode="adhd" in said, large_targets=False,
                no_drag=False, read_aloud=dys, tts_rate=1, literal=True, summary="I made the text easier to read.",
            )
        if schema is SlideBatch:
            return self._slides(prompt)
        if schema is AdaptedTopic:
            return self._adapt(prompt, purpose)
        if schema is Answer:
            if self.answer is not None:
                return self.answer
            question = re.search(r"<question>\n(.*)\n</question>", prompt.task, re.S).group(1)
            if "pizza" in question:
                return Answer(covered=False, parts=[AnswerPart(text="The lecture doesn't cover pizza.", lines=[])])
            if "made-up" in question:
                return Answer(covered=True, parts=[AnswerPart(text="An invented fact.", lines=[9999])])
            return Answer(covered=True, parts=[AnswerPart(text="It is said here.", lines=[1, 0, 1]), AnswerPart(text="And here.", lines=[1])])
        if schema is Outline:
            last = int(re.search(r"lines L0 to L(\d+)", prompt.task).group(1))
            mid = last // 2
            ranges = [(0, mid), (mid + 1, last)] if last >= 1 else [(0, 0)]
            return Outline(topics=[OutlineTopic(title=f"Topic {i}", one_line="About it.", start_line=a, end_line=b) for i, (a, b) in enumerate(ranges)])
        a, b = map(int, re.search(r"covers lines L(\d+) to L(\d+)", prompt.task).groups())
        return TopicNotes(
            summary=f"Summary of lines {a}-{b}.",
            key_points=[KeyPoint(text="A key point.", lines=[a])],
            glossary=[GlossaryTerm(term="Packet", definition="A unit of data.", line=a)],  # same term in every topic
            flashcards=[Flashcard(front="Q?", back="A.", line=b)],
            quiz=[QuizQuestion(question="Which?", options=["w", "x", "y", "z"], correct_index=2, explanation="Because.", line=a)],
        )


    def _slides(self, prompt):
        """Reads every image as a slide with unique text, unless `slide_reader` is set:
        a function (image number in this batch, overall count so far) -> SlideReading."""
        from app.llm.schemas import SlideBatch, SlideReading

        readings = []
        for n in range(1, len(prompt.images) + 1):
            self.slides_read += 1
            if self.slide_reader:
                readings.append(self.slide_reader(n, self.slides_read))
            else:
                readings.append(SlideReading(image=n, is_slide=True, title=f"Slide {self.slides_read}", text=f"Fact number {self.slides_read}"))
        return SlideBatch(slides=readings)

    def _adapt(self, prompt, purpose):
        """An explanation citing the topic's first line (plus one out-of-range line to be dropped).
        Interest "idioms": idioms on the first try only. Interest "stubborn idioms": on every try."""
        import re

        from app.llm.schemas import AdaptedTopic, AdaptStep, AnalogyPair, QuizQuestion

        a, b = map(int, re.search(r"covers lines L(\d+) to L(\d+)", prompt.task).groups())
        interest = re.search(r"<interest>\n(.*)\n</interest>", prompt.task, re.S).group(1)
        idiom = "stubborn" in interest or ("idioms" in interest and not purpose.endswith("literal-retry"))
        first = "In a nutshell, a packet is like a carriage." if idiom else f"A packet is like a {interest} carriage."
        return AdaptedTopic(
            steps=[AdaptStep(text=first, lines=[a, 999]), AdaptStep(text="  ", lines=[a]), AdaptStep(text="Each one is numbered.", lines=[b])],
            analogy_map=[AnalogyPair(analogy="carriage", concept="packet"), AnalogyPair(analogy="Carriage", concept="dup")],
            analogy_limit="Unlike carriages, packets can take different routes.",
            themed_quiz=[
                QuizQuestion(question="Which?", options=["w", "x", "y", "z"], correct_index=1, explanation="Because.", line=a),
                QuizQuestion(question="Bad", options=["w", "w", "y", "z"], correct_index=0, explanation="Dup options.", line=a),
            ],
        )


@pytest.fixture
def fake_llm(monkeypatch) -> FakeLLM:
    fake = FakeLLM()
    monkeypatch.setattr("app.llm.client.get_llm", lambda settings, engine, **kw: fake)
    return fake


@pytest.fixture
def client(settings, fake_transcriber, fake_llm):
    """API client wired to isolated settings, a temp database and a fake transcriber.
    The real pipeline worker runs (ffmpeg stages are real; only Whisper is faked)."""
    from app.main import app

    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def wait_for_status(client, lecture_id: str, statuses=("ready", "failed"), timeout: float = 20) -> dict:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        body = client.get(f"/api/lectures/{lecture_id}").json()
        if body["status"] in statuses:
            return body
        time.sleep(0.05)
    raise AssertionError(f"lecture {lecture_id} still {body['status']} after {timeout}s")

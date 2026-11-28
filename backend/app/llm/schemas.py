"""Shapes the AI model must return (structured outputs). Line numbers are transcript
line numbers (`L42` -> 42). Counts and ranges are checked in code
(pipeline/validate.py), not in the schema, so the schema stays simple."""

from typing import Literal

from pydantic import BaseModel, Field


# ---------- outline ----------

class OutlineTopic(BaseModel):
    title: str = Field(description="2-6 words, specific, e.g. 'TCP three-way handshake'")
    one_line: str = Field(description="One sentence: what this topic covers")
    start_line: int = Field(description="First transcript line number of the topic")
    end_line: int = Field(description="Last transcript line number of the topic (inclusive)")


class Outline(BaseModel):
    topics: list[OutlineTopic]


# ---------- notes for one topic ----------

class KeyPoint(BaseModel):
    text: str
    lines: list[int] = Field(description="1-3 line numbers where this point is said")


class GlossaryTerm(BaseModel):
    term: str
    definition: str
    line: int = Field(description="Line where the term is explained or first used")


class Flashcard(BaseModel):
    front: str
    back: str
    line: int


class QuizQuestion(BaseModel):
    question: str
    options: list[str] = Field(description="Exactly 4 options")
    correct_index: int = Field(description="0-3: position of the correct option")
    explanation: str
    line: int = Field(description="Line where the answer is said")


class TopicNotes(BaseModel):
    summary: str
    key_points: list[KeyPoint]
    glossary: list[GlossaryTerm]
    flashcards: list[Flashcard]
    quiz: list[QuizQuestion]


# ---------- Ask the lecture ----------

class AnswerPart(BaseModel):
    text: str = Field(description="One or two sentences of the answer")
    lines: list[int] = Field(description="1-3 transcript line numbers this part comes from; empty only for a sentence saying what the lecture does not cover")


class Answer(BaseModel):
    covered: bool = Field(description="True only if the transcript answers the question")
    parts: list[AnswerPart]


# ---------- Learn It Your Way: one topic re-explained through an interest ----------

class AdaptStep(BaseModel):
    text: str = Field(description="One idea in 1-3 sentences; names the lecture's real term")
    lines: list[int] = Field(description="1-3 transcript line numbers where the lecturer says what this step explains")


class AnalogyPair(BaseModel):
    analogy: str = Field(description="The thing from the student's interest, e.g. 'a train carriage'")
    concept: str = Field(description="The lecture's concept it stands for, e.g. 'a data packet'")


class AdaptedTopic(BaseModel):
    steps: list[AdaptStep]
    analogy_map: list[AnalogyPair]
    analogy_limit: str = Field(description="One sentence: where the analogy stops matching the real concept")
    themed_quiz: list[QuizQuestion]


# ---------- slides: what a batch of video frames shows ----------

class SlideReading(BaseModel):
    image: int = Field(description="The image's number, 1 to N, in the order given")
    is_slide: bool = Field(description="True if it shows a slide, board, document or screen with readable teaching content")
    title: str = Field(description="The slide's title, or a 2-6 word summary; empty if not a slide")
    text: str = Field(description="All readable text in reading order, one line per bullet; charts and pictures described in [brackets]; empty if not a slide")


class SlideBatch(BaseModel):
    slides: list[SlideReading]


# ---------- translating lecture text into the UI language ----------

class Translations(BaseModel):
    items: list[str] = Field(description="The translated items, same number and order as given")


# ---------- the student's profile: one word for an interest ----------

class InterestWord(BaseModel):
    interest: str = Field(description="One word (or a short proper name such as 'Formula 1') naming the interest")


# ---------- accessibility settings suggested from the student's own description ----------

class A11ySuggestion(BaseModel):
    text_scale: float = Field(description="Text size, 1.0 to 2.0 (1.0 = normal)")
    font: Literal["default", "dyslexia"]
    line_height: float = Field(description="1.5 to 2.5")
    letter_spacing: float = Field(description="em, 0 to 0.2")
    word_spacing: float = Field(description="em, 0 to 0.3")
    paragraph_spacing: float = Field(description="em, 1 to 2.5")
    theme: Literal["system", "light", "dark", "contrast"]
    strong_focus: bool
    calm: bool = Field(description="No animations, sounds, timers or lives")
    focus_mode: bool = Field(description="One item at a time, smaller pieces")
    large_targets: bool
    no_drag: bool
    read_aloud: bool
    tts_rate: float = Field(description="Reading speed, 0.5 to 2")
    literal: bool = Field(description="Explanations without idioms or figures of speech")
    summary: str = Field(description="1-2 friendly sentences to the student saying what was changed and why")

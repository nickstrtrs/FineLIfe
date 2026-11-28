"""Shapes the AI model must return (structured outputs). Line numbers are transcript
line numbers (`L42` -> 42). Counts and ranges are checked in code
(pipeline/validate.py), not in the schema, so the schema stays simple."""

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

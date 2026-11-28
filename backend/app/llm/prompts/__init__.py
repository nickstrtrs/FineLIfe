"""Prompt templates. Kept as markdown files so they're easy to read and edit."""

from functools import cache
from pathlib import Path

_DIR = Path(__file__).parent


@cache
def load(name: str) -> str:
    return (_DIR / f"{name}.md").read_text(encoding="utf-8").strip()


def render(name: str, **values: object) -> str:
    """Fill `{placeholders}`. Only names passed in are replaced; other braces are left alone."""
    text = load(name)
    for key, value in values.items():
        text = text.replace("{" + key + "}", str(value))
    return text

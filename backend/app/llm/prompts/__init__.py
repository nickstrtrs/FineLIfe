"""Prompt templates. Kept as markdown files so they're easy to read and edit."""

import re
from functools import cache
from pathlib import Path

_DIR = Path(__file__).parent


@cache
def load(name: str) -> str:
    return (_DIR / f"{name}.md").read_text(encoding="utf-8").strip()


def render(name: str, **values: object) -> str:
    """Fill `{placeholders}`. Only names passed in are replaced; other braces are left alone.
    One pass, so a value that itself contains `{name}` (e.g. a student's question) stays as typed."""
    if not values:
        return load(name)
    pattern = re.compile("{(" + "|".join(re.escape(k) for k in values) + ")}")
    return pattern.sub(lambda m: str(values[m.group(1)]), load(name))

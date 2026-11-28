"""Learn It Your Way: re-explain one topic through the student's interest.

One AI call per (topic, interest, options), then cached; Regenerate skips the cache.
The model returns `AdaptedTopic` (steps with line numbers, an analogy map, where
the analogy stops matching, and a themed quiz). Code then makes the guarantees:
- every line number falls inside the topic (clamped or dropped, as for notes);
- quiz questions have 4 distinct options and a valid answer;
- in literal mode, a check against a list of idioms retries the call once with
  the idioms it found, so the second answer can avoid them.
"""

import hashlib
import json
import logging
import re
from dataclasses import dataclass

from sqlalchemy import Engine
from sqlmodel import Session, col, delete, select

from app.config import Settings
from app.llm import client as llm
from app.llm import prompts
from app.llm.schemas import AdaptedTopic, AdaptStep, AnalogyPair
from app.models import Adaptation, Lecture, Segment, Topic
from app.pipeline.outline import lecture_prompt_parts, load_slides
from app.pipeline.validate import InvalidOutput, clean_text, fit_lines, repair_quiz
from app.translate import LANGUAGE_NAMES

log = logging.getLogger(__name__)

PROMPT_VERSION = 1  # part of the cache key: bump when the prompt changes meaningfully
MAX_INTEREST_CHARS = 40
MAX_STEPS = 10
MAX_STEPS_COMPACT = 6
MAX_ANALOGIES = 6
MAX_THEMED_QUIZ = 3
MAX_OUTPUT_TOKENS = 16_000
DEFAULT_LIMIT = "Like every analogy, this one only matches part of the idea: check the lecture for the exact details."

STEP_RULE = {
    True: "- Step by step: 5-10 numbered steps, in the order needed to understand the topic. One idea per step, "
    "1-2 sentences each. Do not skip steps or leave anything implied: if a step needs a fact, an earlier step says it.",
    False: "- 3-6 steps, each 1-3 sentences.",
}
LITERAL_RULE = (
    "- Literal language: say exactly what you mean. No idioms, no figures of speech, no sarcasm, no rhetorical "
    'questions and no exaggeration (not "a piece of cake", "under the hood", "in a nutshell", "the big picture"). '
    'The analogy is the only comparison allowed, and it is always stated openly as a comparison ("X is like Y because ...").'
)

# Common English idioms and figures of speech that confuse literal readers. Matched as
# whole phrases, case-insensitively. Kept to phrases that are almost never literal here.
IDIOMS = (
    "a piece of cake", "piece of cake", "under the hood", "in a nutshell", "the big picture", "big picture",
    "bottom line", "the ball is in", "ballpark", "on the same page", "on the fly", "out of the box",
    "think outside the box", "hit the nail on the head", "the tip of the iceberg", "tip of the iceberg",
    "a drop in the ocean", "the elephant in the room", "break the ice", "cut corners", "cutting corners",
    "kill two birds", "the last straw", "a blessing in disguise", "once in a blue moon", "beat around the bush",
    "bite the bullet", "spill the beans", "let the cat out of the bag", "hit the ground running", "up in the air",
    "on the ball", "in the same boat", "the whole nine yards", "go the extra mile", "a no-brainer", "no-brainer",
    "rule of thumb", "learn the ropes", "know the ropes", "back to square one", "back to the drawing board",
    "from scratch", "by the book", "a walk in the park", "walk in the park", "behind the scenes", "game changer",
    "game-changer", "low-hanging fruit", "move the needle", "at the end of the day", "when push comes to shove",
    "a double-edged sword", "double-edged sword", "the heart of the matter", "heart of the matter", "nuts and bolts",
    "bread and butter", "rocket science", "it's not rocket science", "the name of the game", "in the driver's seat",
    "on the tip of my tongue", "red tape", "a red herring", "red herring", "wrap your head around",
    "get your head around", "head around", "the lion's share", "a slippery slope", "slippery slope",
    "the devil is in the details", "devil is in the details", "rings a bell", "ring a bell", "pull the plug",
    "jump the gun", "fall through the cracks", "on thin ice", "a perfect storm", "perfect storm", "boils down to",
    "boil down to", "hands down", "in a heartbeat", "like clockwork", "a dime a dozen", "the real deal",
    "a deep dive", "deep dive", "dive into", "dig into", "digging into", "magic happens", "secret sauce",
    "heavy lifting", "the heavy lifting", "plain sailing", "smooth sailing", "keep an eye on", "a leg up",
    "make or break", "the green light", "green light", "steal the show", "the icing on the cake",
    "icing on the cake", "two sides of the same coin", "sides of the same coin", "set in stone", "in the loop",
    "out of the loop", "touch base", "get the ball rolling", "ball rolling", "call it a day",
)
_IDIOM_RE = re.compile(
    r"(?<![\w'])(" + "|".join(re.escape(i).replace(r"\ ", r"\s+") for i in sorted(IDIOMS, key=len, reverse=True)) + r")(?![\w'])",
    re.IGNORECASE,
)


class AdaptError(Exception):
    """A problem the student should see. `status` is the HTTP status for the API."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class AdaptOptions:
    interest: str
    literal: bool
    step_by_step: bool
    lang: str | None = None  # the language to write in (the UI language); None = the lecture's


@dataclass(frozen=True)
class AdaptResult:
    row: Adaptation
    adapted: AdaptedTopic
    cached: bool


def clean_interest(text: str) -> str:
    """The interest is free text from the student, used only as a theme: one line, no markup."""
    s = re.sub(r"[\x00-\x1f\x7f<>{}\[\]`]", " ", text)
    s = " ".join(s.split())
    if not s:
        raise AdaptError(422, "Choose an interest first, for example trains or football.")
    if len(s) > MAX_INTEREST_CHARS:
        raise AdaptError(422, f"Keep the interest to {MAX_INTEREST_CHARS} characters or fewer.")
    return s


def cache_key(opts: AdaptOptions) -> str:
    raw = json.dumps(
        {"v": PROMPT_VERSION, "interest": opts.interest.casefold(), "literal": opts.literal, "steps": opts.step_by_step, "lang": opts.lang},
        sort_keys=True,
    )
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


def find_idioms(adapted: AdaptedTopic) -> list[str]:
    """Idioms used anywhere in the explanation or quiz, lower-cased, in first-seen order."""
    texts = [s.text for s in adapted.steps]
    texts += [p.analogy for p in adapted.analogy_map] + [p.concept for p in adapted.analogy_map]
    texts.append(adapted.analogy_limit)
    for q in adapted.themed_quiz:
        texts += [q.question, q.explanation, *q.options]
    found: dict[str, None] = {}
    for t in texts:
        for m in _IDIOM_RE.finditer(t):
            phrase = " ".join(m.group(1).lower().split())
            found[re.sub(r"^(a|the) ", "", phrase)] = None
    return list(found)


def repair_adaptation(adapted: AdaptedTopic, start: int, end: int, step_by_step: bool) -> AdaptedTopic:
    """Keep line numbers inside the topic, drop empty items and cap the counts."""
    steps = [
        AdaptStep(text=clean_text(s.text), lines=fit_lines(s.lines, start, end))
        for s in adapted.steps
        if clean_text(s.text)
    ][: MAX_STEPS if step_by_step else MAX_STEPS_COMPACT]
    if not steps:
        raise InvalidOutput("The AI model returned an empty explanation. Try again.")

    pairs: list[AnalogyPair] = []
    seen: set[str] = set()
    for p in adapted.analogy_map:
        analogy, concept = clean_text(p.analogy), clean_text(p.concept)
        if analogy and concept and analogy.lower() not in seen:
            seen.add(analogy.lower())
            pairs.append(AnalogyPair(analogy=analogy, concept=concept))

    return AdaptedTopic(
        steps=steps,
        analogy_map=pairs[:MAX_ANALOGIES],
        analogy_limit=clean_text(adapted.analogy_limit) or DEFAULT_LIMIT,
        themed_quiz=repair_quiz(adapted.themed_quiz, start, end)[:MAX_THEMED_QUIZ],
    )


def adapt_topic(settings: Settings, engine: Engine, topic_id: int, opts: AdaptOptions, *, regenerate: bool = False) -> AdaptResult:
    interest = clean_interest(opts.interest)
    opts = AdaptOptions(interest=interest, literal=opts.literal, step_by_step=opts.step_by_step, lang=opts.lang)
    key = cache_key(opts)

    with Session(engine) as s:
        topic = s.get(Topic, topic_id)
        if topic is None:
            raise AdaptError(404, "Topic not found")
        if not regenerate:
            row = s.exec(
                select(Adaptation).where(Adaptation.topic_id == topic_id, Adaptation.cache_key == key)
                .order_by(col(Adaptation.id).desc())
            ).first()
            if row is not None:
                return AdaptResult(row, AdaptedTopic.model_validate_json(row.payload_json), cached=True)
        lecture_id = topic.lecture_id
        topic_count = len(s.exec(select(Topic.id).where(Topic.lecture_id == lecture_id)).all())
        segs = list(s.exec(select(Segment).where(Segment.lecture_id == lecture_id).order_by(col(Segment.idx))))
        slides = load_slides(s, lecture_id)
        kind = s.get(Lecture, lecture_id).kind
        title, one_line, idx, start, end = topic.title, topic.one_line, topic.idx, topic.start_seg, topic.end_seg
    if not segs:
        raise AdaptError(409, "This lecture has no transcript yet.")

    system, context = lecture_prompt_parts(segs, slides, kind)
    task = prompts.render(
        "adapt",
        topic_number=idx + 1,
        topic_count=topic_count,
        title=title,
        one_line=one_line,
        start=start,
        end=end,
        interest=interest,
        step_rule=STEP_RULE[opts.step_by_step],
        literal_rule=LITERAL_RULE if opts.literal else "",
        language_rule=f"Write in {LANGUAGE_NAMES[opts.lang]}" if opts.lang in LANGUAGE_NAMES else "Write in the language the lecture is given in",
    )

    def call(task_text: str, purpose: str) -> AdaptedTopic:
        raw = client.structured(
            llm.Prompt(system, context, task_text), AdaptedTopic,
            purpose=purpose, lecture_id=lecture_id, effort="medium", max_tokens=MAX_OUTPUT_TOKENS,
        )
        return repair_adaptation(raw, start, end, opts.step_by_step)

    try:
        client = llm.get_llm(settings, engine, interactive=True)
        adapted = call(task, f"adapt:{idx}")
        if opts.literal and (idioms := find_idioms(adapted)):
            log.info("Adaptation for topic %s used idioms %s; retrying once", idx, idioms)
            feedback = (
                "\n\nYour previous answer used these idioms or figures of speech, which a literal reader may "
                f"misunderstand: {', '.join(repr(i) for i in idioms)}. Write the whole answer again without them, "
                "saying exactly what is meant."
            )
            adapted = call(task + feedback, f"adapt:{idx}:literal-retry")  # accepted even if an idiom remains
    except llm.LLMError as e:
        raise AdaptError(502, str(e)) from e
    except InvalidOutput as e:
        raise AdaptError(502, str(e)) from e

    with Session(engine) as s:
        if s.get(Topic, topic_id) is None:  # lecture deleted or re-outlined meanwhile
            raise AdaptError(404, "Topic not found")
        s.exec(delete(Adaptation).where(Adaptation.topic_id == topic_id, Adaptation.cache_key == key))
        row = Adaptation(
            topic_id=topic_id, cache_key=key, interest=interest, literal=opts.literal,
            step_by_step=opts.step_by_step, payload_json=adapted.model_dump_json(),
        )
        s.add(row)
        s.commit()
        s.refresh(row)
    return AdaptResult(row, adapted, cached=False)


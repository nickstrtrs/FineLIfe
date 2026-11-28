"""Slides: scene detection, de-duplication (visual and by text), vision, and slides in the AI context."""

from pathlib import Path

import numpy as np
import pytest

from app.llm.client import LLMError
from app.llm.render import render_transcript
from app.llm.schemas import SlideReading
from app.pipeline.slides import CHANGE_FRACTION, ReadSlide, Run, anchor_line, changed_fraction, find_slide_runs, merge_by_text
from tests.conftest import wait_for_status
from tests.media_fixtures import make_audio, make_slides_video

# red, blue, red again (a revisit: dropped), white for 1 s (too short: dropped), yellow
COLORS = [("red", 5), ("blue", 5), ("red", 5), ("white", 1), ("yellow", 4)]


def upload(client, path: Path) -> str:
    with path.open("rb") as f:
        r = client.post("/api/lectures", files={"file": (path.name, f)})
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture
def slides_video(tmp_path):
    return make_slides_video(tmp_path / "slides.mp4", COLORS)


# ---------- the stage, end to end ----------

def test_finds_reads_and_deduplicates_slides(client, fake_llm, slides_video):
    lid = upload(client, slides_video)
    body = wait_for_status(client, lid, timeout=40)
    assert body["status"] == "ready", body
    assert [j["stage"] for j in body["jobs"]][2:4] == ["transcribe", "slides"]
    assert body["jobs"][3]["label"] == "Reading slides"

    slides = client.get(f"/api/lectures/{lid}/slides").json()
    assert [s["text"] for s in slides] == ["Fact number 1", "Fact number 2", "Fact number 3"]  # red, blue, yellow
    assert [round(s["start_s"]) for s in slides] == [0, 5, 16]
    assert all(s["line"] in (0, 1) for s in slides)  # tied to a transcript line (the fake transcript has 2)

    img = client.get(slides[1]["image_url"])
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg" and img.content[:2] == b"\xff\xd8"
    assert fake_llm.calls.count("slides:0") == 1  # 3 frames, one vision batch

    # the slides are in the transcript every later AI call sees
    outline_prompt = fake_llm.prompts[fake_llm.calls.index("outline")]
    assert "[Slide 2, on screen from 0:05; cite it as line" in outline_prompt.context
    assert "  Fact number 2\n[End of slide 2]" in outline_prompt.context
    assert outline_prompt.images == () and fake_llm.prompts[fake_llm.calls.index("slides:0")].images[0][:2] == b"\xff\xd8"


def test_frames_that_are_not_slides_are_dropped(client, fake_llm, slides_video):
    fake_llm.slide_reader = lambda n, total: SlideReading(image=n, is_slide=total != 2, title="", text=f"Fact {total}" if total != 2 else "")
    lid = upload(client, slides_video)
    assert wait_for_status(client, lid, timeout=40)["status"] == "ready"
    assert len(client.get(f"/api/lectures/{lid}/slides").json()) == 2


def test_vision_failure_keeps_the_pictures_and_only_warns(client, fake_llm, slides_video):
    fake_llm.fail["slides:0"] = LLMError("Gemini's free-tier limit was reached.")
    lid = upload(client, slides_video)
    body = wait_for_status(client, lid, timeout=40)
    assert body["status"] == "ready"  # slides are a bonus: notes still get written
    slides_job = next(j for j in body["jobs"] if j["stage"] == "slides")
    assert slides_job["status"] == "done" and "couldn't be read" in slides_job["error"]
    slides = client.get(f"/api/lectures/{lid}/slides").json()
    assert len(slides) == 3 and all(s["text"] == "" for s in slides)
    assert "[Slide" not in fake_llm.prompts[fake_llm.calls.index("outline")].context  # unread slides add nothing


def test_audio_lectures_have_no_slides(client, fake_llm, tmp_path):
    lid = upload(client, make_audio(tmp_path / "talk.mp3"))
    assert wait_for_status(client, lid)["status"] == "ready"
    assert client.get(f"/api/lectures/{lid}/slides").json() == []
    assert not any(c.startswith("slides") for c in fake_llm.calls)


def test_slides_can_be_turned_off(client, settings, fake_llm, slides_video):
    settings.slides_enabled = False
    lid = upload(client, slides_video)
    assert wait_for_status(client, lid, timeout=40)["status"] == "ready"
    assert client.get(f"/api/lectures/{lid}/slides").json() == []


def test_unknown_slide_image(client, fake_llm, tmp_path):
    lid = upload(client, make_audio(tmp_path / "talk.mp3"))
    assert client.get(f"/api/lectures/{lid}/slides/0/image").status_code == 404


# ---------- scene detection (pure) ----------

def frames_of(*parts: tuple[int, int]) -> np.ndarray:
    """(grey level, seconds) parts -> 1 frame per second, 36x64."""
    return np.concatenate([np.full((secs, 36, 64), level, dtype=np.uint8) for level, secs in parts])


def test_stable_stretches_become_slides():
    runs = find_slide_runs(frames_of((40, 5), (200, 4)))
    assert runs == [Run(0, 5, 4), Run(5, 9, 8)]


def test_short_stretches_are_ignored():
    assert find_slide_runs(frames_of((40, 5), (120, 2), (200, 3))) == [Run(0, 5, 4), Run(7, 10, 9)]


def test_revisited_slide_is_dropped_and_an_interruption_is_bridged():
    frames = frames_of((40, 5), (200, 5), (40, 5), (200, 1), (40, 4))
    # 40 -> 200 -> 40 (revisit: dropped). The final 40 follows a 1 s blip after the revisit -> also dropped.
    assert find_slide_runs(frames) == [Run(0, 5, 4), Run(5, 10, 9)]
    frames = frames_of((40, 5), (200, 1), (40, 5))  # a 1 s interruption: still the same slide
    assert find_slide_runs(frames) == [Run(0, 11, 10)]


def test_small_changes_dont_start_a_new_slide():
    frames = frames_of((40, 8))
    frames[3:, :2, :2] = 255  # a small corner (e.g. a mouse pointer or a video inset) changes
    assert changed_fraction(frames[0], frames[5]) < CHANGE_FRACTION
    assert find_slide_runs(frames) == [Run(0, 8, 7)]


def test_text_only_slide_changes_are_found():
    frames = frames_of((240, 6), (240, 6))
    frames[6:, 20:24, 10:30] = 30  # the second slide differs only by a short line of text (~2% of pixels)
    assert [(r.start, r.end) for r in find_slide_runs(frames)] == [(0, 6), (6, 12)]


def test_a_webcam_inset_doesnt_split_slides():
    rng = np.random.default_rng(1)
    frames = frames_of((240, 10), (60, 10))
    frames[:, :12, :20] = rng.integers(0, 255, size=(20, 12, 20), dtype=np.uint8)  # moving video in a corner (~10%)
    assert [(r.start, r.end) for r in find_slide_runs(frames)] == [(0, 10), (10, 20)]


def test_no_frames():
    assert find_slide_runs(np.zeros((0, 36, 64), dtype=np.uint8)) == []


# ---------- text de-duplication (pure) ----------

def rs(start: float, text: str) -> ReadSlide:
    return ReadSlide(start_s=start, end_s=start + 5, image=Path(f"{start}.jpg"), text=text)


def test_builds_merge_into_the_fullest_version():
    out = merge_by_text([rs(0, "TCP\n- reliable"), rs(5, "TCP\n- reliable\n- ordered"), rs(10, "UDP")])
    assert [(s.start_s, s.text, s.image.name) for s in out] == [(0, "TCP\n- reliable\n- ordered", "5.jpg"), (10, "UDP", "10.jpg")]


def test_same_text_later_is_dropped_but_unread_slides_are_kept():
    out = merge_by_text([rs(0, "TCP!"), rs(5, ""), rs(10, "UDP"), rs(15, "tcp")])
    assert [s.start_s for s in out] == [0, 5, 10]


# ---------- slides in the AI's transcript ----------

class Line:
    def __init__(self, idx, start_s, end_s, text=""):
        self.idx, self.start_s, self.end_s, self.text = idx, start_s, end_s, text


class S:
    def __init__(self, idx, start_s, line, title, text):
        self.idx, self.start_s, self.line, self.title, self.text = idx, start_s, line, title, text


def test_anchor_line_is_the_line_spoken_when_the_slide_appears():
    segs = [Line(0, 0, 4), Line(1, 4, 9), Line(2, 9, 12)]
    assert anchor_line(0, segs) == 0
    assert anchor_line(6, segs) == 1  # appears mid-sentence: that sentence
    assert anchor_line(8.8, segs) == 2  # just before the next line starts
    assert anchor_line(30, segs) == 2  # after the last line: the last line


def test_render_transcript_with_slides():
    lines = [Line(0, 0, 4, "Hello."), Line(1, 65, 70, "Look at this.")]
    slides = [S(0, 64, 1, "TCP header", "Source port\n\n  Destination   port"), S(1, 66, 1, "", "")]
    assert render_transcript(lines, slides) == (
        "L0 [0:00] Hello.\n"
        "[Slide 1, on screen from 1:04; cite it as line 1]\n  Title: TCP header\n  Source port\n  Destination port\n[End of slide 1]\n"
        "L1 [1:05] Look at this."
    )
    assert render_transcript(lines) == "L0 [0:00] Hello.\nL1 [1:05] Look at this."

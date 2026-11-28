"""PDF lectures: upload, reading (text layer and pictures), positions as pages, and the AI features on top."""

import pytest
from sqlmodel import Session, select

from app.db import get_engine
from app.document import split_page_text
from app.llm.client import LLMError
from app.models import Segment
from tests.conftest import wait_for_status
from tests.media_fixtures import make_pdf, make_picture_pdf

PAGES = [
    ["Transport protocols", "- TCP is reliable and keeps packets in order.", "- UDP is fast but makes no promises."],
    ["The three-way handshake opens a connection. The client sends", "a SYN. The server replies with a SYN-ACK and the client sends an ACK."],
]


def upload(client, path):
    with path.open("rb") as f:
        return client.post("/api/lectures", files={"file": (path.name, f)})


@pytest.fixture
def pdf_lecture(client, tmp_path):
    r = upload(client, make_pdf(tmp_path / "Week_4 Transport.pdf", PAGES))
    assert r.status_code == 201, r.text
    body = r.json()
    assert wait_for_status(client, body["id"])["status"] == "ready"
    return body


def test_upload_a_pdf(client, pdf_lecture):
    assert pdf_lecture["kind"] == "document"
    assert pdf_lecture["title"] == "Week 4 Transport"
    assert (pdf_lecture["pages"], pdf_lecture["duration_s"]) == (2, 0)
    lec = client.get(f"/api/lectures/{pdf_lecture['id']}").json()
    assert [(j["stage"], j["label"], j["status"]) for j in lec["jobs"]] == [
        ("read_pdf", "Reading the PDF", "done"), ("outline", "Finding topics", "done"), ("notes", "Writing notes", "done"),
    ]


def test_pdf_text_becomes_lines_positioned_by_page(client, pdf_lecture):
    segs = client.get(f"/api/lectures/{pdf_lecture['id']}/transcript").json()["segments"]
    assert [(s["idx"], s["start_s"], s["text"]) for s in segs] == [
        (0, 0, "Transport protocols"),
        (1, 0, "- TCP is reliable and keeps packets in order."),
        (2, 0, "- UDP is fast but makes no promises."),
        (3, 1, "The three-way handshake opens a connection. The client sends a SYN."),
        (4, 1, "The server replies with a SYN-ACK and the client sends an ACK."),
    ]


def test_the_ai_sees_pages_not_times(client, fake_llm, pdf_lecture):
    prompt = fake_llm.prompts[fake_llm.calls.index("outline")]
    assert "L0 [p. 1] Transport protocols" in prompt.context and "L3 [p. 2] The three-way" in prompt.context
    assert "comes from a 2-page PDF (about" in prompt.task
    assert "For a lecture given as a PDF" in prompt.system
    notes = client.get(f"/api/lectures/{pdf_lecture['id']}/notes").json()["topics"]
    assert [(t["start_s"], t["end_s"]) for t in notes] == [(0, 0), (1, 1)]  # topic positions are pages


def test_page_images_and_the_original_pdf(client, pdf_lecture):
    lid = pdf_lecture["id"]
    img = client.get(f"/api/lectures/{lid}/pages/1/image")
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg" and img.content[:2] == b"\xff\xd8"
    assert client.get(f"/api/lectures/{lid}/pages/2/image").status_code == 404
    original = client.get(f"/api/lectures/{lid}/media")
    assert original.status_code == 200 and original.headers["content-type"] == "application/pdf"
    assert client.get(f"/api/lectures/{lid}/slides").json() == []


def test_ask_and_explain_work_on_a_pdf(client, fake_llm, pdf_lecture):
    answer = client.post(f"/api/lectures/{pdf_lecture['id']}/ask", json={"question": "What does TCP do?"}).json()["answer"]
    assert answer["covered"] is True and answer["parts"][0]["lines"] == [0, 1]
    assert "[p. 1]" in fake_llm.prompts[-1].context
    topic = client.get(f"/api/lectures/{pdf_lecture['id']}/notes").json()["topics"][0]
    r = client.post(f"/api/topics/{topic['id']}/adapt", json={"interest": "trains"})
    assert r.status_code == 200, r.text
    assert "[p. 1]" in fake_llm.prompts[-1].context


def test_picture_pages_are_read_with_vision(client, fake_llm, tmp_path):
    r = upload(client, make_picture_pdf(tmp_path / "scan.pdf", pages=2))
    lid = r.json()["id"]
    assert wait_for_status(client, lid)["status"] == "ready"
    assert "pdf-pages:0" in fake_llm.calls
    segs = client.get(f"/api/lectures/{lid}/transcript").json()["segments"]
    assert [(s["start_s"], s["text"]) for s in segs] == [(0, "Slide 1"), (0, "Fact number 1"), (1, "Slide 2"), (1, "Fact number 2")]


def test_unreadable_picture_pdf_fails_with_a_clear_message(client, fake_llm, tmp_path):
    fake_llm.fail["pdf-pages:0"] = LLMError("Gemini's free-tier limit was reached.")
    lid = upload(client, make_picture_pdf(tmp_path / "scan.pdf")).json()["id"]
    body = wait_for_status(client, lid)
    assert body["status"] == "failed" and body["stage"] == "read_pdf"
    assert "pictures without text" in body["error"] and "free-tier limit" in body["error"]
    # Retry reads it again once the AI is available
    assert client.post(f"/api/lectures/{lid}/retry").status_code == 200
    assert wait_for_status(client, lid)["status"] == "ready"


def test_not_really_a_pdf_is_rejected_and_cleaned_up(client, settings, tmp_path):
    f = tmp_path / "broken.pdf"
    f.write_bytes(b"%PDF-1.4 this is not a real pdf")
    r = upload(client, f)
    assert r.status_code == 422 and "isn't a readable PDF" in r.json()["detail"]
    assert list(settings.lectures_dir.iterdir()) == [settings.lectures_dir / ".gitkeep"] or not any(
        p.is_dir() for p in settings.lectures_dir.iterdir()
    )


def test_deleting_a_pdf_lecture(client, settings, pdf_lecture):
    lid = pdf_lecture["id"]
    assert (settings.lectures_dir / lid / "pages" / "000.jpg").is_file()
    assert client.delete(f"/api/lectures/{lid}").status_code == 204
    assert not (settings.lectures_dir / lid).exists()
    with Session(get_engine()) as s:
        assert s.exec(select(Segment).where(Segment.lecture_id == lid)).all() == []


# ---------- splitting page text (pure) ----------

def test_split_bullets_headings_and_sentences():
    text = "Overview\r\n• First point that is long enough to stand alone\r\n• Second\r\n\r\nA sentence. Another one follows here and it is long enough."
    assert split_page_text(text) == [
        "Overview",
        "• First point that is long enough to stand alone",
        "• Second",
        "A sentence. Another one follows here and it is long enough.",  # short sentences are grouped
    ]


def test_split_mends_hyphenation_and_ligatures():
    assert split_page_text("The congestion win-\ndow grows ﬁrst slowly, then quickly when nothing is lost.") == [
        "The congestion window grows first slowly, then quickly when nothing is lost."
    ]


def test_split_cuts_run_on_text():
    words = " ".join(f"w{i}" for i in range(95))
    chunks = split_page_text(words)
    assert [len(c.split()) for c in chunks] == [40, 40, 15]


def test_split_empty():
    assert split_page_text("  \n\x0c ") == []

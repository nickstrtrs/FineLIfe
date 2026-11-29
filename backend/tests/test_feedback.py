import json

from sqlmodel import Session

from app.db import get_engine
from app.models import Lecture, MediaKind
from app.routers.feedback import feedback_path


def make_lecture() -> str:
    lec = Lecture(title="TCP basics", original_filename="tcp.mp4", media_path="x/original.mp4", kind=MediaKind.video, duration_s=3, size_bytes=1)
    with Session(get_engine()) as s:
        s.add(lec)
        s.commit()
        return lec.id


def test_feedback_appends_to_json(client, settings):
    lid = make_lecture()
    assert client.post("/api/feedback", json={"lecture_id": lid, "rating": 3}).status_code == 201
    r = client.post("/api/feedback", json={"lecture_id": lid, "rating": 1})
    assert r.status_code == 201
    assert r.json()["lecture_title"] == "TCP basics"

    entries = json.loads(feedback_path(settings).read_text("utf-8"))
    assert [(e["lecture_id"], e["rating"]) for e in entries] == [(lid, 3), (lid, 1)]
    assert entries[0]["lecture_title"] == "TCP basics" and entries[0]["created_at"]


def test_feedback_rejects_bad_rating_and_unknown_lecture(client, settings):
    lid = make_lecture()
    for rating in (0, 4):
        assert client.post("/api/feedback", json={"lecture_id": lid, "rating": rating}).status_code == 422
    assert client.post("/api/feedback", json={"lecture_id": "nope", "rating": 2}).status_code == 404
    assert not feedback_path(settings).exists()

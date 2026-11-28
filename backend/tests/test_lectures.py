import pytest

from app.jobs import StageError
from tests.conftest import wait_for_status
from tests.media_fixtures import make_audio, make_silent_video, make_video


def upload(client, path, title=None):
    data = {"title": title} if title is not None else {}
    with path.open("rb") as f:
        return client.post("/api/lectures", files={"file": (path.name, f)}, data=data)


@pytest.fixture
def video(tmp_path):
    return make_video(tmp_path / "Week_3 TCP.mp4", seconds=3)


# ---------- upload ----------

def test_upload_video(client, settings, video):
    r = upload(client, video)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["title"] == "Week 3 TCP"  # from the filename
    assert body["kind"] == "video"
    assert body["status"] in ("processing", "ready")
    assert [j["stage"] for j in body["jobs"]] == ["probe", "extract_audio", "transcribe", "slides", "outline", "notes"]
    assert body["jobs"][0]["label"] == "Preparing media"
    assert body["duration_s"] == pytest.approx(3, abs=0.2)
    assert body["size_bytes"] == video.stat().st_size
    assert body["media_url"] == f"/api/lectures/{body['id']}/media"
    assert (settings.lectures_dir / body["id"] / "original.mp4").is_file()


def test_upload_audio_with_title(client, tmp_path):
    r = upload(client, make_audio(tmp_path / "rec.mp3"), title="  Biology 101  ")
    assert r.status_code == 201
    assert r.json()["kind"] == "audio"
    assert r.json()["title"] == "Biology 101"


def test_rejects_wrong_extension(client, tmp_path):
    f = tmp_path / "essay.docx"
    f.write_bytes(b"PK\x03\x04")
    assert upload(client, f).status_code == 415


def test_rejects_fake_media_and_cleans_up(client, settings, tmp_path):
    f = tmp_path / "fake.mp4"
    f.write_text("not a video")
    r = upload(client, f)
    assert r.status_code == 422
    assert "Not a readable" in r.json()["detail"]
    assert list(settings.lectures_dir.iterdir()) == []


def test_rejects_video_without_audio(client, tmp_path):
    r = upload(client, make_silent_video(tmp_path / "silent.mp4"))
    assert r.status_code == 422
    assert "no audio" in r.json()["detail"]


def test_rejects_too_large(client, settings, video):
    settings.max_upload_mb = 0
    assert upload(client, video).status_code == 413
    assert list(settings.lectures_dir.iterdir()) == []


def test_list_newest_first_and_get(client, tmp_path):
    a = upload(client, make_audio(tmp_path / "a.mp3"), title="First").json()
    upload(client, make_audio(tmp_path / "b.mp3"), title="Second")
    titles = [x["title"] for x in client.get("/api/lectures").json()]
    assert titles == ["Second", "First"]
    assert client.get(f"/api/lectures/{a['id']}").json()["title"] == "First"
    assert client.get("/api/lectures/nope").status_code == 404


# ---------- pipeline end-to-end (real ffmpeg, fake Whisper) ----------

def test_pipeline_produces_transcript(client, settings, video):
    lec = upload(client, video).json()
    done = wait_for_status(client, lec["id"])
    assert done["status"] == "ready", done
    assert done["language"] == "en"
    assert all(j["status"] == "done" and j["progress"] == 1 for j in done["jobs"])
    assert (settings.lectures_dir / lec["id"] / "audio.wav").is_file()

    t = client.get(f"/api/lectures/{lec['id']}/transcript").json()
    assert t["language"] == "en"
    assert [s["idx"] for s in t["segments"]] == [0, 1]
    assert t["segments"][1] == {"idx": 1, "start_s": 1.0, "end_s": 1.9, "text": "Sentence number 1."}


def test_unplayable_upload_is_transcoded(client, settings, tmp_path):
    src = make_video(tmp_path / "phone.mov", vcodec="libx265")
    lec = upload(client, src).json()
    assert wait_for_status(client, lec["id"])["status"] == "ready"
    r = client.get(lec["media_url"])
    assert r.status_code == 200
    assert r.headers["content-type"] == "video/mp4"  # served from playable.mp4
    assert (settings.lectures_dir / lec["id"] / "playable.mp4").is_file()


def test_failed_transcription_then_retry(client, fake_transcriber, video):
    fake_transcriber.error = StageError("Whisper fell over")
    lec = upload(client, video).json()
    failed = wait_for_status(client, lec["id"])
    assert failed["status"] == "failed"
    assert failed["stage"] == "transcribe"
    assert failed["error"] == "Whisper fell over"
    assert [j["status"] for j in failed["jobs"]] == ["done", "done", "failed", "pending", "pending", "pending"]

    fake_transcriber.error = None
    r = client.post(f"/api/lectures/{lec['id']}/retry")
    assert r.status_code == 200
    assert wait_for_status(client, lec["id"])["status"] == "ready"
    assert fake_transcriber.calls == 2


def test_retry_only_when_failed(client, video):
    lec = upload(client, video).json()
    wait_for_status(client, lec["id"])
    assert client.post(f"/api/lectures/{lec['id']}/retry").status_code == 409


def test_transcript_empty_before_transcription(client, tmp_path):
    lec = upload(client, make_audio(tmp_path / "a.mp3")).json()
    t = client.get(f"/api/lectures/{lec['id']}/transcript")
    assert t.status_code == 200
    assert client.get("/api/lectures/nope/transcript").status_code == 404


# ---------- media & delete ----------

def test_media_full_and_range(client, video):
    lec = upload(client, video).json()
    wait_for_status(client, lec["id"])
    size = video.stat().st_size

    full = client.get(lec["media_url"])
    assert full.status_code == 200
    assert full.headers["content-type"] == "video/mp4"
    assert full.headers.get("accept-ranges") == "bytes"
    assert "attachment" not in full.headers.get("content-disposition", "")
    assert len(full.content) == size

    # What the browser sends when seeking: a byte range from the middle of the file.
    part = client.get(lec["media_url"], headers={"Range": f"bytes={size // 2}-{size // 2 + 99}"})
    assert part.status_code == 206
    assert part.headers["content-range"] == f"bytes {size // 2}-{size // 2 + 99}/{size}"
    assert part.content == video.read_bytes()[size // 2 : size // 2 + 100]


def test_delete_removes_row_and_files(client, settings, video):
    lec = upload(client, video).json()
    assert client.delete(f"/api/lectures/{lec['id']}").status_code == 204  # may still be processing
    assert client.get(f"/api/lectures/{lec['id']}").status_code == 404
    assert not (settings.lectures_dir / lec["id"]).exists()
    assert client.delete(f"/api/lectures/{lec['id']}").status_code == 404


# ---------- notes (fake Claude) ----------

def test_pipeline_produces_notes(client, fake_llm, video):
    lec = upload(client, video).json()
    assert wait_for_status(client, lec["id"])["status"] == "ready"
    calls = [c for c in fake_llm.calls if not c.startswith("slides")]  # slide reading comes first, for videos
    assert calls[0] == "outline"  # writes the cache the notes calls then read
    assert sorted(calls[1:]) == ["notes:0", "notes:1"]  # parallel: any order

    n = client.get(f"/api/lectures/{lec['id']}/notes").json()
    assert [(t["start_seg"], t["end_seg"]) for t in n["topics"]] == [(0, 0), (1, 1)]
    assert n["topics"][1]["start_s"] == 1.0 and n["topics"][1]["end_s"] == 1.9
    first, second = (t["notes"] for t in n["topics"])
    assert first["summary"] == "Summary of lines 0-0."
    assert first["quiz"][0]["correct_index"] == 2
    # the same glossary term from both topics is kept only in the first
    assert [g["term"] for g in first["glossary"]] == ["Packet"] and second["glossary"] == []


def test_notes_failure_keeps_finished_topics_and_retry_finishes(client, fake_llm, video):
    from app.llm.client import LLMError

    fake_llm.fail["notes:1"] = LLMError("Claude declined to write notes for part of this lecture.")
    lec = upload(client, video).json()
    failed = wait_for_status(client, lec["id"])
    assert failed["status"] == "failed" and failed["stage"] == "notes"
    assert "Notes failed for 1 of 2 topics" in failed["error"] and "declined" in failed["error"]
    topics = client.get(f"/api/lectures/{lec['id']}/notes").json()["topics"]
    assert topics[0]["notes"] is not None and topics[1]["notes"] is None

    calls_before = list(fake_llm.calls)
    client.post(f"/api/lectures/{lec['id']}/retry")
    assert wait_for_status(client, lec["id"])["status"] == "ready"
    assert fake_llm.calls[len(calls_before):] == ["notes:1"]  # only the missing topic is redone


def test_missing_api_key_fails_at_outline_with_clear_message(client, monkeypatch, video):
    from app.llm import client as llm_client

    monkeypatch.setattr("app.llm.client.get_llm", llm_client.__dict__["_real_get_llm"])
    lec = upload(client, video).json()
    failed = wait_for_status(client, lec["id"])
    assert failed["status"] == "failed" and failed["stage"] == "outline"
    assert "No Gemini API key" in failed["error"] and "aistudio.google.com/apikey" in failed["error"]
    # the transcript is still there to study
    assert client.get(f"/api/lectures/{lec['id']}/transcript").json()["segments"]


def test_usage_endpoint(client, video):
    lec = upload(client, video).json()
    wait_for_status(client, lec["id"])
    u = client.get(f"/api/lectures/{lec['id']}/usage").json()
    assert u == {"calls": 0, "input_tokens": 0, "output_tokens": 0, "cache_read_tokens": 0, "cache_write_tokens": 0, "cost_usd": 0.0}


def test_jobs_report_start_time_in_utc(client, video):
    body = wait_for_status(client, upload(client, video).json()["id"])
    started = [j["started_at"] for j in body["jobs"]]
    assert all(s is not None and (s.endswith("Z") or s.endswith("+00:00")) for s in started), started

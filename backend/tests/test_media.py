import io

import pytest

from app import storage
from app.media import MediaError, needs_transcode, probe
from tests.media_fixtures import make_audio, make_silent_video, make_video


# ---------- probe ----------

def test_probe_mp4_video(tmp_path):
    p = probe(make_video(tmp_path / "v.mp4", seconds=3))
    assert p.kind == "video"
    assert p.video_codec == "h264"
    assert p.audio_codec == "aac"
    assert p.duration_s == pytest.approx(3, abs=0.2)


def test_probe_mp3_audio(tmp_path):
    p = probe(make_audio(tmp_path / "a.mp3", seconds=2))
    assert p.kind == "audio"
    assert p.audio_codec == "mp3"
    assert p.duration_s == pytest.approx(2, abs=0.2)


def test_probe_rejects_non_media(tmp_path):
    f = tmp_path / "notes.mp4"
    f.write_text("this is not a video")
    with pytest.raises(MediaError, match="Not a readable"):
        probe(f)


def test_probe_rejects_video_without_audio(tmp_path):
    with pytest.raises(MediaError, match="no audio"):
        probe(make_silent_video(tmp_path / "silent.mp4"))


# ---------- needs_transcode ----------

def test_h264_mp4_and_mp3_play_as_is(tmp_path):
    assert not needs_transcode(probe(make_video(tmp_path / "v.mp4")), "mp4")
    assert not needs_transcode(probe(make_audio(tmp_path / "a.mp3")), "mp3")


def test_mkv_and_aiff_need_transcode(tmp_path):
    assert needs_transcode(probe(make_video(tmp_path / "v.mkv")), "mkv")
    assert needs_transcode(probe(make_audio(tmp_path / "a.aiff")), "aiff")


def test_hevc_needs_transcode(tmp_path):
    p = probe(make_video(tmp_path / "v.mov", vcodec="libx265"))
    assert p.video_codec == "hevc"
    assert needs_transcode(p, "mov")


# ---------- storage ----------

def test_allowed_extensions():
    assert storage.is_allowed("Lecture 1.MP4")
    assert storage.is_allowed("talk.m4a")
    assert not storage.is_allowed("slides.pdf")
    assert not storage.is_allowed("noext")


def test_save_original_streams_file(tmp_path):
    data = b"x" * (3 * storage.CHUNK + 5)
    path, size = storage.save_original(tmp_path, "abc", io.BytesIO(data), "mp4", max_bytes=10**9)
    assert path == tmp_path / "abc" / "original.mp4"
    assert size == len(data)
    assert path.read_bytes() == data


def test_save_original_too_large_cleans_up(tmp_path):
    with pytest.raises(storage.UploadTooLarge):
        storage.save_original(tmp_path, "big", io.BytesIO(b"x" * 100), "mp4", max_bytes=10)
    assert not (tmp_path / "big").exists()


def test_delete_lecture_files(tmp_path):
    storage.save_original(tmp_path, "gone", io.BytesIO(b"data"), "mp3", max_bytes=100)
    storage.delete_lecture_files(tmp_path, "gone")
    assert not (tmp_path / "gone").exists()
    storage.delete_lecture_files(tmp_path, "never-existed")  # no error

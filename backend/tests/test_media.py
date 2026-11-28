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
    assert storage.is_allowed("slides.PDF")
    assert not storage.is_allowed("essay.docx")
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


# ---------- ffmpeg: extract_audio / make_playable ----------

from app.media import extract_audio, make_playable  # noqa: E402


def test_extract_audio_is_16k_mono_wav(tmp_path):
    src = make_video(tmp_path / "v.mp4", seconds=3)
    seen: list[float] = []
    out = extract_audio(src, tmp_path / "audio.wav", 3, seen.append)
    p = probe(out)
    assert out.name == "audio.wav" and not p.has_video
    assert p.audio_codec == "pcm_s16le"
    assert p.duration_s == pytest.approx(3, abs=0.2)
    assert seen and seen[-1] == 1.0
    assert not list(tmp_path.glob(".partial-*"))

    import subprocess
    rate_ch = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", str(out)],
        capture_output=True, text=True, check=True,
    ).stdout.strip()
    assert rate_ch == "16000,1"


def test_make_playable_hevc_to_h264(tmp_path):
    src = make_video(tmp_path / "v.mov", vcodec="libx265")
    out = make_playable(src, tmp_path, probe(src))
    p = probe(out)
    assert out.name == "playable.mp4"
    assert (p.video_codec, p.audio_codec) == ("h264", "aac")
    assert not needs_transcode(p, "mp4")


def test_make_playable_aiff_to_m4a(tmp_path):
    src = make_audio(tmp_path / "a.aiff")
    out = make_playable(src, tmp_path, probe(src))
    p = probe(out)
    assert out.name == "playable.m4a" and p.kind == "audio" and p.audio_codec == "aac"
    assert not needs_transcode(p, "m4a")


def test_ffmpeg_failure_raises_media_error(tmp_path):
    from app.media import MediaError, run_ffmpeg

    with pytest.raises(MediaError, match="ffmpeg failed"):
        run_ffmpeg(["-i", str(tmp_path / "missing.mp4"), str(tmp_path / "out.wav")], 1)


def test_progress_callback_can_abort(tmp_path):
    src = make_video(tmp_path / "v.mp4", seconds=3)

    class Stop(Exception):
        pass

    def stop(_: float) -> None:
        raise Stop

    with pytest.raises(Stop):
        extract_audio(src, tmp_path / "audio.wav", 3, stop)
    assert not (tmp_path / "audio.wav").exists()
    assert not list(tmp_path.glob(".partial-*"))


def test_watchdog_kills_stalled_ffmpeg(tmp_path):
    """ffmpeg blocked forever (reading a FIFO nobody writes to) is killed, not waited on."""
    import os
    import time as _time

    from app.media import MediaError, run_ffmpeg

    fifo = tmp_path / "never.fifo"
    os.mkfifo(fifo)
    started = _time.monotonic()
    with pytest.raises(MediaError, match="stopped making progress"):
        run_ffmpeg(["-f", "s16le", "-ar", "16000", "-ac", "1", "-i", str(fifo), str(tmp_path / "o.wav")], 10, stall_timeout_s=1)
    assert _time.monotonic() - started < 10


def test_aac_encoder_prefers_audiotoolbox_on_mac():
    import sys

    from app.media import aac_encoder

    assert aac_encoder() in ("aac_at", "aac")
    if sys.platform == "darwin":
        assert aac_encoder() == "aac_at"

import importlib

import pytest

from app.pipeline.transcribe import clean_segments
from app.transcribe import TranscriptSegment


def seg(start, end, text):
    return TranscriptSegment(start, end, text)


# ---------- clean_segments ----------

def test_keeps_normal_segments_and_tidies_whitespace():
    out = clean_segments([seg(0, 2, "  Hello   there. "), seg(2, 4, "TCP is a protocol.")], 10)
    assert [(s.start, s.end, s.text) for s in out] == [(0, 2, "Hello there."), (2, 4, "TCP is a protocol.")]


def test_drops_empty_and_punctuation_only():
    out = clean_segments([seg(0, 1, "   "), seg(1, 2, "..."), seg(2, 3, "Real words.")], 10)
    assert [s.text for s in out] == ["Real words."]


def test_drops_zero_length():
    out = clean_segments([seg(1, 1, "Blip."), seg(2, 3, "Kept.")], 10)
    assert [s.text for s in out] == ["Kept."]


def test_collapses_repetition_loops():
    loop = [seg(i, i + 1, "Thank you.") for i in range(6)]
    out = clean_segments([seg(0, 0.5, "Intro."), *loop, seg(10, 11, "Next topic.")], 20)
    assert [s.text for s in out] == ["Intro.", "Thank you.", "Thank you.", "Next topic."]


def test_clamps_to_recording_length():
    out = clean_segments([seg(-1, 2, "A."), seg(9, 12, "B."), seg(11, 13, "Past the end.")], 10)
    assert [(s.start, s.end, s.text) for s in out] == [(0, 2, "A."), (9, 10, "B.")]


def test_end_before_start_is_dropped():
    out = clean_segments([seg(5, 4, "Backwards."), seg(6, 7, "Fine.")], 10)
    assert [s.text for s in out] == ["Fine."]


def test_starts_never_go_backwards():
    out = clean_segments([seg(5, 6, "X."), seg(4, 7, "Y.")], 10)
    assert [(s.start, s.end) for s in out] == [(5, 6), (5, 7)]


# ---------- mlx progress shim (no model needed) ----------

def test_mlx_progress_shim_forwards_and_restores(monkeypatch, tmp_path):
    from app.transcribe.mlx import MlxWhisperTranscriber

    mod = importlib.import_module("mlx_whisper.transcribe")
    real_tqdm = mod.tqdm

    def fake_transcribe(audio, **kwargs):
        # Mirrors the real loop: tqdm.tqdm(total=frames, ...) then pbar.update(n)
        assert kwargs["word_timestamps"] is True
        with mod.tqdm.tqdm(total=100, unit="frames", disable=True) as pbar:
            for _ in range(4):
                pbar.update(25)
        return {
            "language": "en",
            "segments": [{"start": 0.0, "end": 1.5, "text": " Hi.", "words": [{"word": " Hi.", "start": 0.1, "end": 0.5}]}],
        }

    monkeypatch.setattr(mod, "transcribe", fake_transcribe)
    seen: list[float] = []
    result = MlxWhisperTranscriber("any-model").transcribe(tmp_path / "a.wav", seen.append)

    assert seen == [0.25, 0.5, 0.75, 1.0]
    assert result.language == "en"
    assert result.segments[0].text == " Hi." and result.segments[0].words[0].start == 0.1
    assert mod.tqdm is real_tqdm  # restored


def test_mlx_progress_can_abort(monkeypatch, tmp_path):
    from app.transcribe.mlx import MlxWhisperTranscriber

    mod = importlib.import_module("mlx_whisper.transcribe")
    real_tqdm = mod.tqdm

    def fake_transcribe(audio, **kwargs):
        with mod.tqdm.tqdm(total=10) as pbar:
            pbar.update(5)
        raise AssertionError("should have been aborted")

    class Stop(Exception):
        pass

    def stop(_):
        raise Stop

    monkeypatch.setattr(mod, "transcribe", fake_transcribe)
    with pytest.raises(Stop):
        MlxWhisperTranscriber("m").transcribe(tmp_path / "a.wav", stop)
    assert mod.tqdm is real_tqdm


# ---------- silence check (Whisper "Thank you." over silence) ----------

from app.pipeline.transcribe import drop_silent_segments  # noqa: E402
from tests.media_fixtures import ffmpeg  # noqa: E402


def test_drops_segments_over_silence_keeps_speechlike_audio(tmp_path):
    # 0-2 s digital silence, 2-4 s a loud tone (stands in for speech), 4-6 s faint room noise
    wav = tmp_path / "audio.wav"
    ffmpeg(
        "-f", "lavfi", "-i", "aevalsrc=0:d=2:s=16000",
        "-f", "lavfi", "-i", "sine=frequency=300:duration=2:sample_rate=16000",
        "-f", "lavfi", "-i", "anoisesrc=d=2:a=0.001:r=16000",
        "-filter_complex", "[0:a][1:a][2:a]concat=n=3:v=0:a=1[o]",
        "-map", "[o]", "-ac", "1", "-c:a", "pcm_s16le", str(wav),
    )
    segs = [seg(0.2, 1.8, "Thank you."), seg(2.2, 3.8, "Real speech."), seg(4.2, 5.8, "Ghost words.")]
    assert [s.text for s in drop_silent_segments(segs, wav)] == ["Real speech."]

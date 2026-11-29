import importlib
import importlib.util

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

needs_mlx = pytest.mark.skipif(importlib.util.find_spec("mlx_whisper") is None, reason="mlx-whisper is Apple Silicon only")


@needs_mlx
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


@needs_mlx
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


# ---------- faster-whisper (fake model, no download) ----------

from types import SimpleNamespace as NS  # noqa: E402

from tests.media_fixtures import ffmpeg  # noqa: E402

import numpy as np  # noqa: E402

import app.transcribe.faster as faster  # noqa: E402
from app.transcribe.faster import FasterWhisperTranscriber  # noqa: E402


class FakeWhisperModel:
    """Stands in for faster_whisper.WhisperModel: a lazy segment generator plus info."""

    loads: list[str] = []
    fail_on: dict[str, Exception] = {}

    def __init__(self, name, device, compute_type, cpu_threads):
        self.device = device
        FakeWhisperModel.loads.append(device)

    def transcribe(self, audio, **kwargs):
        assert audio.dtype == np.float32 and len(audio) == 16000  # samples, not a path
        assert kwargs["word_timestamps"] is True and kwargs["condition_on_previous_text"] is False

        def gen():
            if self.device in self.fail_on:
                raise self.fail_on[self.device]
            for i in range(4):
                yield NS(start=i * 2.5, end=(i + 1) * 2.5, text=f" Line {i}.", words=[NS(word=f" Line {i}.", start=i * 2.5, end=i * 2.5 + 1)])

        return gen(), NS(language="el", duration=10.0)


@pytest.fixture
def wav(tmp_path):
    path = tmp_path / "a.wav"
    ffmpeg("-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "1", "-c:a", "pcm_s16le", str(path))
    return path


@pytest.fixture
def fake_fw(monkeypatch):
    import faster_whisper

    FakeWhisperModel.loads = []
    FakeWhisperModel.fail_on = {}
    monkeypatch.setattr(faster_whisper, "WhisperModel", FakeWhisperModel)
    return FakeWhisperModel


def test_faster_whisper_maps_segments_and_reports_progress(fake_fw, wav):
    seen: list[float] = []
    result = FasterWhisperTranscriber("m", "cpu").transcribe(wav, seen.append)
    assert seen == [0.25, 0.5, 0.75, 1.0, 1.0]
    assert result.language == "el"
    assert [s.text for s in result.segments] == [" Line 0.", " Line 1.", " Line 2.", " Line 3."]
    assert result.segments[1].words[0].start == 2.5


def test_faster_whisper_progress_can_abort(fake_fw, wav):
    class Stop(Exception):
        pass

    def stop(p):
        if p >= 0.5:
            raise Stop

    with pytest.raises(Stop):
        FasterWhisperTranscriber("m", "cpu").transcribe(wav, stop)


def test_faster_whisper_falls_back_to_cpu_when_cuda_libs_are_missing(fake_fw, monkeypatch, wav):
    monkeypatch.setattr(faster, "_cuda_available", lambda: True)
    fake_fw.fail_on = {"cuda": RuntimeError("Library cublas64_12.dll is not found or cannot be loaded")}
    t = FasterWhisperTranscriber("m", "auto")
    assert len(t.transcribe(wav, lambda p: None).segments) == 4
    assert fake_fw.loads == ["cuda", "cpu"]
    t.transcribe(wav, lambda p: None)
    assert fake_fw.loads == ["cuda", "cpu"]  # remembered: the GPU isn't tried again


def test_faster_whisper_other_errors_are_not_hidden_by_fallback(fake_fw, monkeypatch, wav):
    monkeypatch.setattr(faster, "_cuda_available", lambda: True)
    fake_fw.fail_on = {"cuda": ValueError("bad audio")}
    with pytest.raises(ValueError):
        FasterWhisperTranscriber("m", "auto").transcribe(wav, lambda p: None)


def test_faster_whisper_rejects_audio_in_the_wrong_format(fake_fw, tmp_path):
    path = tmp_path / "stereo.wav"
    ffmpeg("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "1", "-c:a", "pcm_s16le", str(path))
    with pytest.raises(ValueError, match="16 kHz mono"):
        FasterWhisperTranscriber("m", "cpu").transcribe(path, lambda p: None)


def test_explicit_cuda_does_not_fall_back(fake_fw, wav):
    fake_fw.fail_on = {"cuda": RuntimeError("CUDA driver version is insufficient")}
    with pytest.raises(RuntimeError):
        FasterWhisperTranscriber("m", "cuda").transcribe(wav, lambda p: None)
    assert fake_fw.loads == ["cuda"]


# ---------- backend choice ----------

def test_auto_backend_matches_the_machine(monkeypatch):
    import app.transcribe as tr

    monkeypatch.setattr(tr, "_mlx_supported", lambda: True)
    assert tr.resolve_backend("auto") == "mlx"
    monkeypatch.setattr(tr, "_mlx_supported", lambda: False)
    assert tr.resolve_backend("auto") == "faster-whisper"
    assert tr.resolve_backend("faster-whisper") == "faster-whisper"
    with pytest.raises(RuntimeError, match="Apple Silicon"):
        tr.resolve_backend("mlx")


def test_default_model_follows_the_backend(monkeypatch):
    import app.transcribe as tr

    monkeypatch.setattr(tr, "_mlx_supported", lambda: False)
    tr.get_transcriber.cache_clear()
    t = tr.get_transcriber("auto", None, "cpu")
    assert isinstance(t, FasterWhisperTranscriber) and t.model_name == "large-v3-turbo"
    assert tr.get_transcriber("faster-whisper", "small", "cpu").model_name == "small"
    tr.get_transcriber.cache_clear()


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


# ---------- sentence lines ----------

from app.pipeline.transcribe import MAX_LINE_WORDS, sentence_lines  # noqa: E402
from app.transcribe import Word  # noqa: E402


def words_seg(text: str, start: float, step: float = 0.3) -> TranscriptSegment:
    """A Whisper-style segment: words carry a leading space, evenly timed."""
    ws = tuple(Word(f" {w}", start + i * step, start + i * step + 0.25) for i, w in enumerate(text.split()))
    return TranscriptSegment(ws[0].start, ws[-1].end, text, ws)


def texts(lines):
    return [line.text for line in lines]


def test_rejoins_sentences_split_across_whisper_segments():
    segs = [
        words_seg("Routers read that address to decide", 0),
        words_seg("where a packet goes next. But IP makes no promises.", 3),
    ]
    out = sentence_lines(segs)
    assert texts(out) == ["Routers read that address to decide where a packet goes next.", "But IP makes no promises."]
    assert out[0].start == 0 and out[0].end == segs[1].words[4].end  # "next." ends line 1
    assert out[1].start == segs[1].words[5].start  # "But"


def test_questions_and_exclamations_end_lines():
    assert texts(sentence_lines([words_seg("Why does it matter? Because packets get lost! Right.", 0)])) == [
        "Why does it matter?", "Because packets get lost!", "Right."]


def test_abbreviations_and_initials_do_not_end_lines():
    out = sentence_lines([words_seg("Protocols, e.g. TCP, were designed by Vint G. Cerf in the U.S. long ago.", 0)])
    assert texts(out) == ["Protocols, e.g. TCP, were designed by Vint G. Cerf in the U.S. long ago."]


def test_long_pause_ends_a_line_without_punctuation():
    segs = [words_seg("so that is the first part", 0), words_seg("now the second part.", 10)]
    assert texts(sentence_lines(segs)) == ["so that is the first part", "now the second part."]


def test_very_long_sentence_splits_at_a_comma():
    long = " ".join(f"w{i}," if i == 30 else f"w{i}" for i in range(60)) + "."
    out = sentence_lines([words_seg(long, 0)])
    assert len(out) == 2
    assert out[0].text.endswith("w30,") and len(out[0].words) == 31
    assert all(len(line.words) <= MAX_LINE_WORDS for line in out)


def test_very_long_sentence_without_commas_hard_splits():
    out = sentence_lines([words_seg(" ".join(f"w{i}" for i in range(100)) + ".", 0)])
    assert [len(line.words) for line in out] == [40, 40, 20]


def test_segments_without_word_timings_are_kept():
    plain = TranscriptSegment(5, 7, "No word timings here.")
    out = sentence_lines([words_seg("First one.", 0), plain, words_seg("Last one.", 8)])
    assert texts(out) == ["First one.", "No word timings here.", "Last one."]


def test_trailing_text_without_punctuation_is_kept():
    assert texts(sentence_lines([words_seg("and that is all for today", 0)])) == ["and that is all for today"]

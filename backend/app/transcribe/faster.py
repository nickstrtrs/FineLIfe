"""Local Whisper via faster-whisper (CTranslate2): Windows, Linux and Intel Macs.

Runs on an NVIDIA GPU when CUDA 12 and cuDNN 9 are installed, otherwise on the CPU
(int8, a few times slower than real time on a recent laptop for large-v3-turbo).
The first run downloads the model from Hugging Face (~1.6 GB for large-v3-turbo)
into the Hugging Face cache; later runs load it from disk.
"""

import logging
import os
import threading
import wave
from collections.abc import Callable
from pathlib import Path
from typing import Any, Literal

import numpy as np

from app.transcribe.base import Transcript, TranscriptSegment, Word

log = logging.getLogger(__name__)

Device = Literal["auto", "cpu", "cuda"]
COMPUTE_TYPE = {"cpu": "int8", "cuda": "float16"}
# Messages that mean the CUDA runtime libraries are missing or unusable, not a bad input.
_CUDA_ERRORS = ("cuda", "cudnn", "cublas", "libcu", "nvrtc")


def load_wav(audio: Path) -> np.ndarray:
    """Our 16 kHz mono 16-bit WAV as float32 samples. Passing samples skips faster-whisper's
    own PyAV decoder, whose arguments break with some PyAV releases (av 19 dropped one)."""
    with wave.open(str(audio), "rb") as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (16000, 1, 2):
            raise ValueError(f"{audio.name} is not 16 kHz mono 16-bit audio; retry to extract it again")
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


def _cuda_available() -> bool:
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


def _is_cuda_error(e: BaseException) -> bool:
    return isinstance(e, (RuntimeError, OSError)) and any(k in str(e).lower() for k in _CUDA_ERRORS)


class FasterWhisperTranscriber:
    def __init__(self, model: str, device: Device = "auto"):
        self.model_name = model
        self.device = device
        self._models: dict[str, Any] = {}
        self._lock = threading.Lock()

    def _model(self, device: str) -> Any:
        with self._lock:
            if device not in self._models:
                from faster_whisper import WhisperModel  # imported lazily: loads CTranslate2

                cpu_threads = max(4, (os.cpu_count() or 8) // 2)  # about the physical core count
                log.info("Loading Whisper model %s on %s", self.model_name, device)
                self._models[device] = WhisperModel(
                    self.model_name, device=device, compute_type=COMPUTE_TYPE[device], cpu_threads=cpu_threads
                )
            return self._models[device]

    def _devices(self) -> list[str]:
        if self.device != "auto":
            return [self.device]
        return ["cuda", "cpu"] if _cuda_available() else ["cpu"]

    def transcribe(self, audio: Path, on_progress: Callable[[float], None]) -> Transcript:
        samples = load_wav(audio)
        devices = self._devices()
        for i, device in enumerate(devices):
            produced = False
            try:
                segments, info = self._model(device).transcribe(
                    samples,
                    word_timestamps=True,
                    # Each 30 s window is decoded on its own: avoids runaway repetition loops.
                    condition_on_previous_text=False,
                    # Skip silent stretches where Whisper tends to invent text (needs word timestamps).
                    hallucination_silence_threshold=2.0,
                )
                out: list[TranscriptSegment] = []
                for s in segments:  # a lazy generator: decoding happens as we iterate
                    produced = True
                    out.append(_to_segment(s))
                    if info.duration:
                        on_progress(min(1.0, float(s.end) / float(info.duration)))  # may raise -> aborts transcription
                on_progress(1.0)
                return Transcript(language=info.language, segments=out)
            except Exception as e:
                # A GPU without working CUDA libraries fails on load or on the first window.
                # Fall back to the CPU then, but never after real output (that's a real error).
                if i + 1 < len(devices) and not produced and _is_cuda_error(e):
                    log.warning("Whisper on CUDA failed (%s); falling back to the CPU", e)
                    with self._lock:
                        self._models.pop(device, None)
                    self.device = "cpu"  # don't retry the GPU for every lecture
                    continue
                raise
        raise AssertionError("unreachable")


def _to_segment(s: Any) -> TranscriptSegment:
    return TranscriptSegment(
        start=float(s.start),
        end=float(s.end),
        text=str(s.text),
        words=tuple(Word(str(w.word), float(w.start), float(w.end)) for w in (s.words or [])),
    )

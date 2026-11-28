"""ffprobe / ffmpeg helpers.

Phase 1: `probe` (duration, streams, codecs) and `needs_transcode`.
Phase 2 adds `extract_audio` and the actual transcode.
"""

import json
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path


class MediaError(Exception):
    """The file is not usable media (or ffprobe is unavailable)."""


@dataclass(frozen=True)
class ProbeResult:
    duration_s: float
    format_name: str
    has_video: bool
    video_codec: str | None
    audio_codec: str | None

    @property
    def kind(self) -> str:
        return "video" if self.has_video else "audio"


# Codecs that Chrome, Firefox and Safari all decode natively (in a playable container).
_BROWSER_VIDEO = {"h264", "vp8", "vp9", "av1"}
_BROWSER_AUDIO = {"aac", "mp3", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le", "pcm_f32le"}
_BROWSER_CONTAINERS = {"mp4", "m4a", "m4v", "mov", "webm", "mp3", "wav", "ogg", "oga", "flac"}


def _ffprobe() -> str:
    path = shutil.which("ffprobe")
    if not path:
        raise MediaError("ffprobe not found. Install ffmpeg: brew install ffmpeg")
    return path


def probe(path: Path, timeout_s: float = 60) -> ProbeResult:
    try:
        out = subprocess.run(
            [_ffprobe(), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=True,
        ).stdout
    except subprocess.CalledProcessError as e:
        raise MediaError(f"Not a readable audio or video file ({e.stderr.strip()[:200]})") from e
    except subprocess.TimeoutExpired as e:
        raise MediaError("Timed out while reading the file") from e

    info = json.loads(out or "{}")
    streams = info.get("streams", [])
    # Cover art in audio files (m4a/mp3) shows up as a video stream; it isn't video.
    video = next(
        (s for s in streams if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")),
        None,
    )
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if audio is None:
        raise MediaError("The file has no audio track, so there is nothing to transcribe")

    duration = _duration(info.get("format", {}), audio, video)
    if duration <= 0:
        raise MediaError("Could not determine the file's duration")

    return ProbeResult(
        duration_s=duration,
        format_name=info.get("format", {}).get("format_name", ""),
        has_video=video is not None,
        video_codec=video.get("codec_name") if video else None,
        audio_codec=audio.get("codec_name"),
    )


def _duration(fmt: dict, *streams: dict | None) -> float:
    for source in (fmt, *streams):
        try:
            if source and float(source.get("duration", 0)) > 0:
                return float(source["duration"])
        except (TypeError, ValueError):
            continue
    return 0.0


def needs_transcode(p: ProbeResult, ext: str) -> bool:
    """True if browsers may not play this file as-is (e.g. HEVC .mov, MKV, AIFF)."""
    ext = ext.lower().lstrip(".")
    if ext not in _BROWSER_CONTAINERS:
        return True
    if p.audio_codec not in _BROWSER_AUDIO:
        return True
    return p.has_video and p.video_codec not in _BROWSER_VIDEO

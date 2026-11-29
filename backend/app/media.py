"""ffprobe / ffmpeg helpers: probe, browser-compatibility check, transcode, audio extraction."""

import json
import shutil
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

ProgressFn = Callable[[float], None]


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
FFMPEG_HINT = "Install ffmpeg (macOS: brew install ffmpeg, Windows: winget install ffmpeg, Linux: sudo apt install ffmpeg) and restart the backend."

_BROWSER_VIDEO = {"h264", "vp8", "vp9", "av1"}
_BROWSER_AUDIO = {"aac", "mp3", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le", "pcm_f32le"}
_BROWSER_CONTAINERS = {"mp4", "m4a", "m4v", "mov", "webm", "mp3", "wav", "ogg", "oga", "flac"}


def _ffprobe() -> str:
    path = shutil.which("ffprobe")
    if not path:
        raise MediaError(f"ffprobe not found. {FFMPEG_HINT}")
    return path


def probe(path: Path, timeout_s: float = 60) -> ProbeResult:
    try:
        out = subprocess.run(
            [_ffprobe(), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
            capture_output=True,
            text=True,
            encoding="utf-8",  # ffprobe writes UTF-8; Windows would otherwise decode it as cp1252
            errors="replace",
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


# ---------- ffmpeg ----------

def _ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise MediaError(f"ffmpeg not found. {FFMPEG_HINT}")
    return path


STALL_TIMEOUT_S = 120.0


@lru_cache
def aac_encoder() -> str:
    """Apple's AudioToolbox AAC encoder when available (always on macOS), else ffmpeg's own.

    ffmpeg 9.1's native `aac` encoder can loop forever on some inputs at some
    bitrates (reproduced: a speech clip at 96k), and it ignores SIGTERM when it does.
    """
    try:
        out = subprocess.run([_ffmpeg(), "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=10).stdout
    except (subprocess.SubprocessError, MediaError):
        return "aac"
    return "aac_at" if any(line.split()[1:2] == ["aac_at"] for line in out.splitlines() if line.strip()) else "aac"


def run_ffmpeg(
    args: list[str],
    duration_s: float,
    on_progress: ProgressFn | None = None,
    stall_timeout_s: float | None = None,
) -> None:
    """Run ffmpeg, reporting 0..1 progress from its `-progress` output.

    - If `on_progress` raises (e.g. the job was cancelled), ffmpeg is killed and
      the exception propagates.
    - Watchdog: if ffmpeg makes no progress for `stall_timeout_s`, it is killed
      (SIGKILL) and `MediaError` is raised, so a hung encoder can't block the worker.
    """
    stall_timeout_s = STALL_TIMEOUT_S if stall_timeout_s is None else stall_timeout_s
    cmd = [_ffmpeg(), "-hide_banner", "-nostdin", "-y", "-v", "error", "-progress", "pipe:1", "-nostats", *args]
    with tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace") as err:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err, text=True, encoding="utf-8", errors="replace")
        last_progress = time.monotonic()
        stalled = threading.Event()

        def watchdog() -> None:
            while proc.poll() is None:
                if time.monotonic() - last_progress > stall_timeout_s:
                    stalled.set()
                    proc.kill()
                    return
                time.sleep(min(1.0, stall_timeout_s / 4))

        threading.Thread(target=watchdog, name="ffmpeg-watchdog", daemon=True).start()
        last_us = -1
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                key, _, value = line.strip().partition("=")
                if key == "out_time_us" and value.isdigit() and int(value) > last_us:
                    last_us = int(value)
                    last_progress = time.monotonic()
                    if on_progress and duration_s > 0:
                        on_progress(min(1.0, last_us / 1e6 / duration_s))
            code = proc.wait()
        except BaseException:
            proc.kill()
            proc.wait()
            raise
        if stalled.is_set():
            raise MediaError(f"ffmpeg stopped making progress for {stall_timeout_s:.0f}s and was stopped")
        if code != 0:
            err.seek(0)
            raise MediaError(f"ffmpeg failed: {err.read().strip()[-300:] or f'exit code {code}'}")
    if on_progress:
        on_progress(1.0)


def _atomic_output(dest: Path) -> Path:
    """Temp path next to `dest` (same extension, so ffmpeg picks the right muxer)."""
    return dest.with_name(f".partial-{dest.name}")


def extract_audio(src: Path, dest: Path, duration_s: float, on_progress: ProgressFn | None = None) -> Path:
    """16 kHz mono 16-bit WAV: what Whisper expects."""
    tmp = _atomic_output(dest)
    try:
        run_ffmpeg(["-i", str(src), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(tmp)], duration_s, on_progress)
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest


def sample_gray_frames(src: Path, dest: Path, duration_s: float, width: int, height: int, fps: float,
                       on_progress: ProgressFn | None = None) -> Path:
    """Tiny grayscale frames, `fps` per second, as raw bytes (width*height per frame).
    Used to spot slide changes cheaply; the frames are never shown."""
    tmp = _atomic_output(dest)
    try:
        run_ffmpeg(
            ["-i", str(src), "-an", "-sn", "-vf", f"fps={fps},scale={width}:{height}:flags=area,format=gray",
             "-f", "rawvideo", str(tmp)],
            duration_s, on_progress,
        )
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest


def grab_frame(src: Path, at_s: float, dest: Path, max_width: int = 1280) -> Path:
    """One full-colour frame as JPEG (seeking first, so this is fast)."""
    tmp = _atomic_output(dest)
    try:
        run_ffmpeg(
            ["-ss", f"{max(0.0, at_s):.3f}", "-i", str(src), "-frames:v", "1", "-an",
             "-vf", f"scale='min({max_width},iw)':-2", "-q:v", "3", str(tmp)],
            duration_s=0,
        )
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest


def make_playable(src: Path, out_dir: Path, info: ProbeResult, on_progress: ProgressFn | None = None) -> Path:
    """Write a browser-friendly copy: MP4 (H.264 + AAC) for video, M4A (AAC) for audio.

    Streams that are already compatible are copied, not re-encoded (fast).
    """
    if info.has_video:
        dest = out_dir / "playable.mp4"
        vcodec = ["-c:v", "copy"] if info.video_codec == "h264" else [
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"]
        maps = ["-map", "0:v:0", "-map", "0:a:0"]
    else:
        dest = out_dir / "playable.m4a"
        vcodec, maps = ["-vn"], ["-map", "0:a:0"]
    acodec = ["-c:a", "copy"] if info.audio_codec == "aac" else ["-c:a", aac_encoder(), "-b:a", "128k"]

    tmp = _atomic_output(dest)
    try:
        run_ffmpeg(["-i", str(src), *maps, *vcodec, *acodec, "-movflags", "+faststart", str(tmp)], info.duration_s, on_progress)
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest

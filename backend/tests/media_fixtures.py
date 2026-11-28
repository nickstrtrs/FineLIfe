"""Generate tiny test media with ffmpeg so tests don't depend on files in samples/."""

import subprocess
from pathlib import Path


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def make_video(path: Path, seconds: float = 3, vcodec: str = "libx264") -> Path:
    ffmpeg(
        "-f", "lavfi", "-i", f"testsrc=size=160x120:rate=10:duration={seconds}",
        "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
        "-c:v", vcodec, "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path),
    )
    return path


def make_audio(path: Path, seconds: float = 2) -> Path:
    ffmpeg("-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}", str(path))
    return path


def make_silent_video(path: Path, seconds: float = 2) -> Path:
    ffmpeg("-f", "lavfi", "-i", f"testsrc=size=160x120:rate=10:duration={seconds}", "-c:v", "libx264", "-an", str(path))
    return path


def make_slides_video(path: Path, colors: list[tuple[str, float]]) -> Path:
    """A video of solid-colour "slides", e.g. [("red", 5), ("blue", 5)], with a tone as audio."""
    inputs: list[str] = []
    for c, d in colors:
        inputs += ["-f", "lavfi", "-i", f"color=c={c}:size=320x180:rate=10:duration={d}"]
    total = sum(d for _, d in colors)
    n = len(colors)
    ffmpeg(
        *inputs, "-f", "lavfi", "-i", f"sine=frequency=440:duration={total}",
        "-filter_complex", "".join(f"[{i}:v]" for i in range(n)) + f"concat=n={n}:v=1:a=0[v]",
        "-map", "[v]", "-map", f"{n}:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path),
    )
    return path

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


def make_pdf(path: Path, pages: list[list[str]]) -> Path:
    """A real PDF with a text layer (Helvetica): one list of text lines per page."""
    n = len(pages)
    page_ids = [4 + 2 * i for i in range(n)]
    objs: dict[int, bytes] = {
        1: b"<< /Type /Catalog /Pages 2 0 R >>",
        2: f"<< /Type /Pages /Kids [{' '.join(f'{p} 0 R' for p in page_ids)}] /Count {n} >>".encode(),
        3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    }
    for i, lines in enumerate(pages):
        ops = ["BT", "/F1 14 Tf", "18 TL", "72 720 Td"]
        for line in lines:
            esc = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            ops.append(f"({esc}) Tj T*")
        stream = "\n".join([*ops, "ET"]).encode("latin-1")
        objs[page_ids[i] + 1] = b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
        objs[page_ids[i]] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> "
            f"/Contents {page_ids[i] + 1} 0 R >>"
        ).encode()
    out = bytearray(b"%PDF-1.4\n")
    offsets: dict[int, int] = {}
    for num in sorted(objs):
        offsets[num] = len(out)
        out += f"{num} 0 obj\n".encode() + objs[num] + b"\nendobj\n"
    xref, size = len(out), max(objs) + 1
    out += f"xref\n0 {size}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{offsets[k]:010d} 00000 n \n".encode() for k in range(1, size))
    out += f"trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    path.write_bytes(bytes(out))
    return path


def make_picture_pdf(path: Path, pages: int = 2) -> Path:
    """A PDF whose pages are only pictures (like a scan): no text layer."""
    from PIL import Image, ImageDraw

    images = []
    for i in range(pages):
        img = Image.new("RGB", (800, 450), (250, 250, 245))
        ImageDraw.Draw(img).rectangle([40, 40, 760, 120], fill=(30 + 60 * i, 60, 110))
        images.append(img)
    images[0].save(path, "PDF", save_all=True, append_images=images[1:])
    return path

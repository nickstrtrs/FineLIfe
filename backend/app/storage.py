"""Lecture files on disk: data/lectures/<id>/original.<ext> (+ later audio.wav, frames/)."""

import shutil
import time
from pathlib import Path
from typing import BinaryIO

ALLOWED_EXTENSIONS = {
    # video
    "mp4", "m4v", "mov", "webm", "mkv",
    # audio
    "mp3", "m4a", "aac", "wav", "ogg", "oga", "flac", "aiff", "aif",
    # documents (slides, notes, readings)
    "pdf",
}

CHUNK = 1024 * 1024  # 1 MiB


class UploadTooLarge(Exception):
    pass


def extension_of(filename: str) -> str:
    return Path(filename).suffix.lower().lstrip(".")


def is_allowed(filename: str) -> bool:
    return extension_of(filename) in ALLOWED_EXTENSIONS


def lecture_dir(lectures_dir: Path, lecture_id: str) -> Path:
    return lectures_dir / lecture_id


def save_original(lectures_dir: Path, lecture_id: str, src: BinaryIO, ext: str, max_bytes: int) -> tuple[Path, int]:
    """Stream `src` to <lectures_dir>/<id>/original.<ext>. Returns (absolute path, size).

    Removes the partial folder if the file is too large or the copy fails.
    """
    folder = lecture_dir(lectures_dir, lecture_id)
    folder.mkdir(parents=True, exist_ok=False)
    dest = folder / f"original.{ext}"
    size = 0
    try:
        with dest.open("wb") as out:
            while chunk := src.read(CHUNK):
                size += len(chunk)
                if size > max_bytes:
                    raise UploadTooLarge(f"File is larger than the {max_bytes // (1024 * 1024)} MB limit")
                out.write(chunk)
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return dest, size


def delete_lecture_files(lectures_dir: Path, lecture_id: str) -> None:
    folder = lecture_dir(lectures_dir, lecture_id)
    # Guard: only ever delete a direct child of lectures_dir.
    if folder.parent.resolve() != lectures_dir.resolve():
        return
    # A pipeline stage may still be writing here for a moment after cancel; retry briefly.
    for _ in range(10):
        if not folder.exists():
            return
        shutil.rmtree(folder, ignore_errors=True)
        time.sleep(0.2)
    if folder.exists():
        shutil.rmtree(folder)  # raise the real error

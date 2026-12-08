"""Utilities for generating and migrating local video loop playlists."""

import math
import os
import re
from pathlib import Path

from frigate.const import CONFIG_DIR

LOCAL_VIDEO_LOOP_INPUT_ARGS = "-f concat -safe 0 -re"
LOCAL_VIDEO_GAP_SECONDS = 5
LOCAL_VIDEO_LOOP_TARGET_SECONDS = 7 * 24 * 60 * 60
LOCAL_VIDEO_LOOP_MAX_REPETITIONS = 100_000
LOCAL_VIDEO_LOOP_MIGRATION_REPETITIONS = 5_000

_STREAM_LOOP_PATTERN = re.compile(
    r"(?:^|\s)-stream_loop(?:\s+(?:\"[^\"]*\"|'[^']*'|\S+))?(?=\s|$)"
)


def default_loop_root() -> Path:
    """Return the default directory that stores managed loop playlists."""
    return Path(CONFIG_DIR) / ".local_video_loop"


def calculate_loop_repetitions(source_duration: float | None) -> int:
    """Return how many source and gap cycles cover the target duration."""
    try:
        duration = float(source_duration)
    except (TypeError, ValueError):
        return LOCAL_VIDEO_LOOP_MIGRATION_REPETITIONS

    if not math.isfinite(duration) or duration <= 0:
        return LOCAL_VIDEO_LOOP_MIGRATION_REPETITIONS

    cycle = duration + LOCAL_VIDEO_GAP_SECONDS
    repetitions = math.ceil(LOCAL_VIDEO_LOOP_TARGET_SECONDS / cycle)
    return max(1, min(repetitions, LOCAL_VIDEO_LOOP_MAX_REPETITIONS))


def quote_concat_path(value: str) -> str:
    """Quote a path for an ffconcat playlist."""
    if "\n" in value or "\r" in value:
        raise ValueError("concat paths cannot contain line breaks")

    return "'" + value.replace("'", "'\\''") + "'"


def write_loop_playlist(
    destination: Path,
    source_path: Path,
    gap_path: Path,
    repetitions: int,
) -> None:
    """Write a playlist that repeats the source and gap entries."""
    if repetitions < 1:
        raise ValueError("repetitions must be at least one")

    source = quote_concat_path(str(source_path))
    gap = quote_concat_path(str(gap_path))

    with destination.open("w", encoding="utf-8") as playlist:
        playlist.write("ffconcat version 1.0\n")
        for _ in range(repetitions):
            playlist.write(f"file {source}\n")
            playlist.write(f"file {gap}\n")


def expand_standard_playlist(playlist_path: Path, repetitions: int) -> bool:
    """Atomically repeat a standard two-entry managed playlist.

    Returns True when the playlist was rewritten, and False when it is not the
    standard generated format or cannot be written.
    """
    if repetitions < 1:
        return False

    try:
        lines = [
            line.strip()
            for line in playlist_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
    except OSError:
        return False

    if len(lines) != 3 or lines[0] != "ffconcat version 1.0":
        return False

    file_lines = lines[1:]
    if len(file_lines) != 2 or not all(line.startswith("file ") for line in file_lines):
        return False

    temp_path = playlist_path.with_name(f"{playlist_path.name}.tmp")
    try:
        with temp_path.open("w", encoding="utf-8") as playlist:
            playlist.write("ffconcat version 1.0\n")
            for _ in range(repetitions):
                for line in file_lines:
                    playlist.write(f"{line}\n")

        os.replace(temp_path, playlist_path)
    except OSError:
        temp_path.unlink(missing_ok=True)
        return False

    return True


def is_managed_loop_path(path: str | Path, loop_root: Path | None = None) -> bool:
    """Return whether a path is a managed loop playlist."""
    return managed_loop_camera(path, loop_root) is not None


def managed_loop_camera(path: str | Path, loop_root: Path | None = None) -> str | None:
    """Return the camera name for a managed loop playlist, if it is one."""
    root = loop_root if loop_root is not None else default_loop_root()

    try:
        candidate = Path(path).resolve(strict=False)
        resolved_root = Path(root).resolve(strict=False)
    except (OSError, RuntimeError):
        return None

    if candidate.name != "loop.ffconcat":
        return None

    if candidate.parent == resolved_root:
        return None

    if candidate.parent.parent != resolved_root:
        return None

    return candidate.parent.name


def has_stream_loop_arg(input_args: str) -> bool:
    """Return whether ffmpeg input args still configure stream looping."""
    return "-stream_loop" in input_args.split()


def remove_stream_loop_arg(input_args: str) -> str:
    """Remove -stream_loop and its value from ffmpeg input args."""
    return " ".join(_STREAM_LOOP_PATTERN.sub(" ", input_args).split())

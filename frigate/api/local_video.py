"""Admin-only discovery of local video files that can be used as cameras."""

import hashlib
import json
import logging
import math
import os
import re
import stat
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from frigate.api import camera as camera_api
from frigate.api.auth import allow_any_authenticated, require_role
from frigate.api.config_write import apply_config_set
from frigate.api.defs.request.app_body import AppConfigSetBody
from frigate.api.defs.tags import Tags
from frigate.config import FfmpegConfig
from frigate.const import BASE_DIR, REGEX_CAMERA_NAME
from frigate.util.services import ffprobe_stream

logger = logging.getLogger(__name__)

router = APIRouter(tags=[Tags.camera])

LOCAL_VIDEO_EXTENSIONS = frozenset(
    {
        ".mp4",
        ".m4v",
        ".mkv",
        ".mov",
        ".avi",
        ".webm",
        ".ts",
        ".mts",
        ".m2ts",
    }
)

MEDIA_ROOT = Path(BASE_DIR)


class LocalVideoError(Exception):
    """An error that can be returned to the local video UI."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def local_video_error_response(error: LocalVideoError) -> JSONResponse:
    return JSONResponse(
        status_code=error.status_code,
        content={
            "success": False,
            "error": error.code,
            "message": error.message,
        },
    )


def get_media_root() -> Path:
    return Path(MEDIA_ROOT).resolve()


def validate_local_video_path(raw_path: str) -> Path:
    """Return the canonical path of a supported, readable video in the media root.

    Only first-level regular files are accepted. Symlinks and subdirectories are
    rejected so the API cannot be used to browse outside the media root.
    """
    if not isinstance(raw_path, str) or not raw_path.strip():
        raise LocalVideoError(
            "invalid_path",
            "Select a video file from the media library.",
        )

    candidate = Path(raw_path)

    if not candidate.is_absolute():
        raise LocalVideoError(
            "invalid_path",
            "Select a video file from the media library.",
        )

    if ".." in candidate.parts:
        raise LocalVideoError(
            "invalid_path",
            "Select a video file from the media library.",
        )

    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, RuntimeError):
        raise LocalVideoError(
            "not_found",
            "The selected video is no longer available.",
            status_code=404,
        ) from None

    root = get_media_root()

    if resolved.parent != root:
        raise LocalVideoError(
            "outside_media_root",
            "Select a video file from the media library.",
        )

    try:
        entry_stat = candidate.lstat()
    except OSError:
        raise LocalVideoError(
            "not_found",
            "The selected video is no longer available.",
            status_code=404,
        ) from None

    if stat.S_ISLNK(entry_stat.st_mode) or not stat.S_ISREG(entry_stat.st_mode):
        raise LocalVideoError(
            "not_a_file",
            "Select a regular video file from the media library.",
        )

    if resolved.suffix.lower() not in LOCAL_VIDEO_EXTENSIONS:
        raise LocalVideoError(
            "unsupported_format",
            "The selected file is not a supported video format.",
        )

    if entry_stat.st_size <= 0:
        raise LocalVideoError(
            "empty_file",
            "The selected video file is empty.",
        )

    try:
        with candidate.open("rb") as video_file:
            video_file.read(1)
    except OSError:
        raise LocalVideoError(
            "unreadable",
            "The selected video file cannot be read.",
            status_code=403,
        ) from None

    return resolved


def list_local_videos() -> list[dict]:
    root = get_media_root()
    videos: list[dict] = []

    try:
        entries = os.scandir(root)
    except OSError:
        logger.warning("Unable to read the local video media root")
        return videos

    with entries:
        for entry in entries:
            if entry.name.startswith("."):
                continue

            try:
                if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
                    continue
            except OSError:
                continue

            if Path(entry.name).suffix.lower() not in LOCAL_VIDEO_EXTENSIONS:
                continue

            try:
                entry_stat = entry.stat(follow_symlinks=False)
            except OSError:
                continue

            if entry_stat.st_size <= 0:
                continue

            # Only offer files the wizard can actually probe right now.
            try:
                with open(entry.path, "rb") as video_file:
                    video_file.read(1)
            except OSError:
                continue

            videos.append(
                {
                    "name": entry.name,
                    "path": str(root / entry.name),
                    "size": entry_stat.st_size,
                    "modified_at": datetime.fromtimestamp(
                        entry_stat.st_mtime, tz=UTC
                    ).isoformat(),
                }
            )

    videos.sort(key=lambda video: video["name"].lower())
    return videos


class LocalVideoProbeBody(BaseModel):
    path: str


def _parse_frame_rate(value: Any) -> float:
    if not value:
        return 0.0

    text = str(value)

    try:
        if "/" in text:
            numerator, denominator = text.split("/", 1)
            if float(denominator) == 0:
                return 0.0
            return float(numerator) / float(denominator)
        return float(text)
    except (TypeError, ValueError):
        return 0.0


def _as_float(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _as_int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def calculate_detect_dimensions(width: int, height: int) -> tuple[int, int]:
    """Derive even detect dimensions with a 720 px short side and no upscale."""
    if width <= 0 or height <= 0:
        raise LocalVideoError(
            "probe_failed",
            "The selected video has invalid dimensions.",
        )

    if width <= height:
        scale = min(1.0, 720 / width)
    else:
        scale = min(1.0, 720 / height)

    detect_width = max(2, int(width * scale) // 2 * 2)
    detect_height = max(2, int(height * scale) // 2 * 2)
    return detect_width, detect_height


def calculate_detect_fps(fps: float | None) -> int:
    """Clamp the probe frame rate to a stable detect range."""
    if fps is None or not math.isfinite(fps) or fps <= 0:
        return 5

    return max(1, min(10, round(fps)))


def build_camera_config(
    name: str,
    path: Path,
    metadata: dict,
    go2rtc_source: str,
    friendly_name: str | None = None,
) -> dict:
    """Build the camera and go2rtc configuration for a local video."""
    video = metadata["video"]
    detect_width, detect_height = calculate_detect_dimensions(
        video["width"], video["height"]
    )
    camera: dict[str, Any] = {
        "enabled": True,
        "ffmpeg": {
            "inputs": [
                {
                    "path": str(path),
                    "input_args": "-stream_loop -1 -re",
                    "roles": ["detect", "record"],
                }
            ]
        },
        "detect": {
            "width": detect_width,
            "height": detect_height,
            "fps": calculate_detect_fps(video.get("fps")),
        },
        "live": {
            "streams": {
                "Stream 1": name,
            }
        },
    }

    if friendly_name:
        camera["friendly_name"] = friendly_name

    return {
        "cameras": {name: camera},
        "go2rtc": {"streams": {name: [go2rtc_source]}},
    }


_UNSAFE_GO2RTC_PATH_CHARS = re.compile(r"""[\s'"#`{}]""")


@dataclass(frozen=True)
class LocalVideoGo2rtcSource:
    source: str
    alias_path: Path | None
    created_alias: bool


def is_safe_go2rtc_path(path: Path) -> bool:
    return not _UNSAFE_GO2RTC_PATH_CHARS.search(str(path))


def prepare_go2rtc_source(path: Path) -> LocalVideoGo2rtcSource:
    """Return a go2rtc source, using a deterministic alias for unsafe names."""
    direct_source = f"ffmpeg:{path}"
    if is_safe_go2rtc_path(path):
        return LocalVideoGo2rtcSource(direct_source, None, False)

    root = get_media_root()
    alias_dir = root / ".frigate-local-video-links"

    try:
        if alias_dir.is_symlink():
            raise LocalVideoError(
                "alias_unavailable",
                "The local video preview link could not be prepared.",
            )
        alias_dir.mkdir(mode=0o700, exist_ok=True)
    except LocalVideoError:
        raise
    except OSError:
        raise LocalVideoError(
            "alias_unavailable",
            "The local video preview link could not be prepared.",
        ) from None

    digest = hashlib.sha256(str(path).encode("utf-8")).hexdigest()[:16]
    alias_path = alias_dir / f"{digest}{path.suffix.lower()}"

    if alias_path.is_symlink() or alias_path.exists():
        try:
            if alias_path.is_symlink() and alias_path.resolve(strict=True) == path:
                return LocalVideoGo2rtcSource(
                    f"ffmpeg:{alias_path}",
                    alias_path,
                    False,
                )
        except OSError:
            pass

        raise LocalVideoError(
            "alias_conflict",
            "The local video preview link conflicts with an existing file.",
        )

    try:
        alias_path.symlink_to(path)
    except OSError:
        raise LocalVideoError(
            "alias_unavailable",
            "The local video preview link could not be prepared.",
        ) from None

    return LocalVideoGo2rtcSource(f"ffmpeg:{alias_path}", alias_path, True)


def remove_created_alias(source: LocalVideoGo2rtcSource) -> None:
    if source.created_alias and source.alias_path is not None:
        try:
            source.alias_path.unlink(missing_ok=True)
        except OSError:
            logger.warning("Unable to remove an unused local video preview link")


def probe_local_video(ffmpeg: FfmpegConfig, path: Path) -> dict:
    """Probe a validated local video and return the fields the wizard needs."""
    completed = ffprobe_stream(ffmpeg, str(path), detailed=True)
    stdout = completed.stdout
    if isinstance(stdout, bytes):
        stdout = stdout.decode("utf-8", errors="replace")

    if completed.returncode != 0:
        raise LocalVideoError(
            "probe_failed",
            "The selected video could not be read. Check the file and try again.",
        )

    try:
        payload = json.loads(stdout or "{}")
    except (TypeError, ValueError):
        raise LocalVideoError(
            "probe_failed",
            "The selected video could not be read. Check the file and try again.",
        ) from None

    streams = payload.get("streams") or []
    video = next(
        (stream for stream in streams if stream.get("codec_type") == "video"),
        None,
    )

    if not video:
        raise LocalVideoError(
            "no_video_stream",
            "The selected file does not contain a video stream.",
        )

    width = _as_int(video.get("width"))
    height = _as_int(video.get("height"))

    if not width or not height:
        raise LocalVideoError(
            "probe_failed",
            "The selected video has invalid dimensions.",
        )

    container = payload.get("format") or {}
    duration = _as_float(container.get("duration")) or _as_float(video.get("duration"))

    return {
        "video": {
            "codec": video.get("codec_name") or video.get("codec_long_name") or "",
            "width": width,
            "height": height,
            "fps": _parse_frame_rate(
                video.get("avg_frame_rate") or video.get("r_frame_rate")
            ),
            "duration": duration,
            "pixel_format": video.get("pix_fmt"),
        },
        "container": {
            "format": container.get("format_name") or "",
            "duration": duration,
            "size": _as_int(container.get("size")),
        },
    }


@router.post(
    "/local_videos/probe",
    dependencies=[
        Depends(allow_any_authenticated()),
        Depends(require_role(["admin"])),
    ],
    summary="Probe a local video file",
    description=(
        "Validate a local video in the Frigate media root and return its video "
        "and container metadata."
    ),
)
def probe_local_video_endpoint(request: Request, body: LocalVideoProbeBody):
    try:
        path = validate_local_video_path(body.path)
        metadata = probe_local_video(request.app.frigate_config.ffmpeg, path)
    except LocalVideoError as error:
        return local_video_error_response(error)

    return {
        "success": True,
        "path": str(path),
        **metadata,
    }


class LocalVideoCameraBody(BaseModel):
    name: str
    path: str
    friendly_name: str | None = None


def _validate_camera_name(name: str) -> str:
    if not isinstance(name, str) or not name or len(name) > 64:
        raise LocalVideoError(
            "invalid_name",
            "Camera names must use letters, numbers, dashes, or underscores.",
        )

    if not re.fullmatch(REGEX_CAMERA_NAME, name):
        raise LocalVideoError(
            "invalid_name",
            "Camera names must use letters, numbers, dashes, or underscores.",
        )

    return name


def _go2rtc_streams(request: Request) -> dict:
    go2rtc = request.app.frigate_config.go2rtc
    streams = go2rtc.model_dump().get("streams") if go2rtc is not None else None
    return streams if isinstance(streams, dict) else {}


@router.post(
    "/local_videos/cameras",
    dependencies=[
        Depends(allow_any_authenticated()),
        Depends(require_role(["admin"])),
    ],
    summary="Create a camera from a local video",
    description=(
        "Validate and probe a local video, then add it as a looping camera and "
        "a same-name go2rtc stream for live preview."
    ),
)
def create_local_video_camera(request: Request, body: LocalVideoCameraBody):
    alias_source: LocalVideoGo2rtcSource | None = None

    try:
        name = _validate_camera_name(body.name)

        if name in request.app.frigate_config.cameras:
            raise LocalVideoError(
                "camera_exists",
                "A camera with this name already exists.",
                status_code=409,
            )

        if name in _go2rtc_streams(request):
            raise LocalVideoError(
                "stream_exists",
                "A go2rtc stream with this name already exists.",
                status_code=409,
            )

        path = validate_local_video_path(body.path)
        metadata = probe_local_video(request.app.frigate_config.ffmpeg, path)
        alias_source = prepare_go2rtc_source(path)
        config_data = build_camera_config(
            name,
            path,
            metadata,
            alias_source.source,
            friendly_name=body.friendly_name.strip() if body.friendly_name else None,
        )
    except LocalVideoError as error:
        if alias_source is not None:
            remove_created_alias(alias_source)
        return local_video_error_response(error)

    config_body = AppConfigSetBody(
        config_data=config_data,
        requires_restart=1,
        update_topic=f"config/cameras/{name}/add",
    )

    try:
        response = apply_config_set(request, config_body)
    except Exception:
        remove_created_alias(alias_source)
        logger.exception("Failed to save local video camera config")
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": "config_write_failed",
                "message": "The camera configuration could not be saved.",
            },
        )

    if response.status_code != 200:
        remove_created_alias(alias_source)
        return response

    preview_ready = True
    warning = None

    try:
        preview_response = camera_api.go2rtc_add_stream(
            request,
            name,
            alias_source.source,
        )
        if preview_response.status_code != 200:
            preview_ready = False
            warning = (
                "The camera was saved, but live preview is not ready yet. "
                "Restart Frigate to finish applying the change."
            )
    except Exception:
        logger.exception("Failed to start the local video go2rtc stream")
        preview_ready = False
        warning = (
            "The camera was saved, but live preview is not ready yet. "
            "Restart Frigate to finish applying the change."
        )

    payload: dict[str, Any] = {
        "success": True,
        "name": name,
        "path": str(path),
        "preview_ready": preview_ready,
        "restart_required": True,
        "message": "Camera created. Restart Frigate to apply all changes.",
    }

    if warning:
        payload["warning"] = warning

    return payload


@router.get(
    "/local_videos",
    dependencies=[
        Depends(allow_any_authenticated()),
        Depends(require_role(["admin"])),
    ],
    summary="List local video files",
    description=(
        "List supported video files in the first level of the Frigate media "
        "root so an admin can add one as a camera."
    ),
)
def local_videos() -> dict:
    root = get_media_root()

    return {
        "success": True,
        "media_root": str(root),
        "supported_extensions": sorted(LOCAL_VIDEO_EXTENSIONS),
        "videos": list_local_videos(),
    }

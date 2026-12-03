"""Create and remove phone camera configuration entries.

Phone cameras are ordinary Frigate cameras whose ffmpeg input is the go2rtc
restream. The go2rtc stream itself starts empty and receives a WHIP producer
from the phone browser.
"""

import logging
import os
import subprocess
from typing import cast

from filelock import FileLock, Timeout
from ruamel.yaml import YAML

from frigate.config import FrigateConfig
from frigate.util.builtin import update_yaml_file_bulk

logger = logging.getLogger(__name__)

GO2RTC_SERVICE_PATH = "/var/run/service/go2rtc"
GO2RTC_RESTART_TIMEOUT_SECONDS = 10

# The phone publishes 720p at 10 fps by default. Keeping this explicit means
# detection does not inherit the source resolution when the browser changes it.
DEFAULT_PHONE_WIDTH = 1280
DEFAULT_PHONE_HEIGHT = 720
DEFAULT_PHONE_FPS = 10


class PhoneCameraConfigError(Exception):
    """The phone camera configuration could not be updated."""


class PhoneCameraExists(PhoneCameraConfigError):
    """A camera or go2rtc stream with the requested name already exists."""


class PhoneCameraConfigTimeout(PhoneCameraConfigError):
    """Another process held the config lock for too long."""


class PhoneCameraGo2rtcError(PhoneCameraConfigError):
    """go2rtc could not be restarted after a configuration change."""


def _camera_config(name: str) -> dict:
    """Return the Frigate camera entry for a phone camera."""
    return {
        "enabled": True,
        "ffmpeg": {
            "inputs": [
                {
                    "path": f"rtsp://127.0.0.1:8554/{name}",
                    "input_args": "preset-rtsp-restream",
                    "roles": ["detect", "record"],
                }
            ]
        },
        "detect": {
            "enabled": True,
            "width": DEFAULT_PHONE_WIDTH,
            "height": DEFAULT_PHONE_HEIGHT,
            "fps": DEFAULT_PHONE_FPS,
        },
        "record": {"enabled": True},
        "live": {"streams": {"Stream 1": name}},
    }


def _load_yaml(path: str) -> dict:
    yaml = YAML(typ="safe")
    try:
        with open(path) as f:
            data = yaml.load(f)
    except OSError as err:
        raise PhoneCameraConfigError(f"Unable to read config file {path}") from err
    except Exception as err:
        raise PhoneCameraConfigError(f"Unable to parse config file {path}") from err

    if data is None:
        return {}

    if not isinstance(data, dict):
        raise PhoneCameraConfigError(f"Config file {path} is not a mapping")

    return data


def _streams(data: dict) -> dict:
    go2rtc = data.get("go2rtc")
    if not isinstance(go2rtc, dict):
        return {}
    streams = go2rtc.get("streams")
    return streams if isinstance(streams, dict) else {}


def _restore(config_file: str, old_raw: str) -> None:
    try:
        with open(config_file, "w") as f:
            f.write(old_raw)
    except OSError:
        logger.exception("Failed to restore config file %s", config_file)


def add_phone_camera(config_file: str, name: str) -> FrigateConfig:
    """Add a phone camera and its empty go2rtc stream to the config file.

    The stream is written as YAML null, not an empty list. Frigate's realtime
    config generation keeps null streams and filters empty lists, so an empty
    list would remove the stream before go2rtc starts.
    """
    lock = FileLock(f"{config_file}.lock", timeout=5)

    try:
        with lock:
            try:
                with open(config_file) as f:
                    old_raw = f.read()
            except OSError as err:
                raise PhoneCameraConfigError(
                    f"Unable to read config file {config_file}"
                ) from err

            data = _load_yaml(config_file)
            cameras = data.get("cameras")
            if isinstance(cameras, dict) and name in cameras:
                raise PhoneCameraExists(name)

            if name in _streams(data):
                raise PhoneCameraExists(name)

            updates = {
                f"go2rtc.streams.{name}": None,
                f"cameras.{name}": _camera_config(name),
            }
            update_yaml_file_bulk(config_file, updates)

            try:
                with open(config_file) as f:
                    new_raw = f.read()
                config = cast(FrigateConfig, FrigateConfig.parse(new_raw))
            except Exception as err:
                _restore(config_file, old_raw)
                raise PhoneCameraConfigError(
                    f"Unable to parse config after adding {name}"
                ) from err

            go2rtc_streams = config.go2rtc.model_dump().get("streams") or {}

            if name not in config.cameras or name not in go2rtc_streams:
                _restore(config_file, old_raw)
                raise PhoneCameraConfigError(
                    f"Phone camera {name} was not written to the config"
                )

            return config
    except Timeout as err:
        raise PhoneCameraConfigTimeout(name) from err


def remove_phone_camera(config_file: str, name: str) -> FrigateConfig:
    """Remove a phone camera and its go2rtc stream from the config file.

    Missing keys are skipped so a retry can finish cleanup after a partial
    failure without corrupting the config.
    """
    lock = FileLock(f"{config_file}.lock", timeout=5)

    try:
        with lock:
            try:
                with open(config_file) as f:
                    old_raw = f.read()
            except OSError as err:
                raise PhoneCameraConfigError(
                    f"Unable to read config file {config_file}"
                ) from err

            data = _load_yaml(config_file)
            cameras = data.get("cameras")
            updates = {}

            if isinstance(cameras, dict) and name in cameras:
                updates[f"cameras.{name}"] = ""

            if name in _streams(data):
                updates[f"go2rtc.streams.{name}"] = ""

            if updates:
                update_yaml_file_bulk(config_file, updates)

            try:
                with open(config_file) as f:
                    new_raw = f.read()
                config = cast(FrigateConfig, FrigateConfig.parse(new_raw))
            except Exception as err:
                _restore(config_file, old_raw)
                raise PhoneCameraConfigError(
                    f"Unable to parse config after removing {name}"
                ) from err

            if name in config.cameras:
                _restore(config_file, old_raw)
                raise PhoneCameraConfigError(
                    f"Phone camera {name} was not removed from the config"
                )

            return config
    except Timeout as err:
        raise PhoneCameraConfigTimeout(name) from err


def restart_go2rtc() -> None:
    """Ask s6 to restart go2rtc so it reloads the empty stream.

    go2rtc 1.9.14 cannot create an empty stream through its runtime API, so a
    config change only takes effect after the supervised process restarts.
    """
    if not os.path.exists(GO2RTC_SERVICE_PATH):
        raise PhoneCameraGo2rtcError(
            f"go2rtc service path {GO2RTC_SERVICE_PATH} does not exist"
        )

    try:
        subprocess.run(
            ["s6-svc", "-t", GO2RTC_SERVICE_PATH],
            check=True,
            timeout=GO2RTC_RESTART_TIMEOUT_SECONDS,
            capture_output=True,
            text=True,
        )
    except (OSError, subprocess.SubprocessError) as err:
        raise PhoneCameraGo2rtcError("Unable to restart go2rtc") from err


__all__ = [
    "PhoneCameraConfigError",
    "PhoneCameraConfigTimeout",
    "PhoneCameraExists",
    "PhoneCameraGo2rtcError",
    "add_phone_camera",
    "remove_phone_camera",
    "restart_go2rtc",
]

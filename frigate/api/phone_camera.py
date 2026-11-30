"""Admin APIs for phone cameras."""

import logging
import re
import time
from dataclasses import replace

import requests
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from frigate.api.auth import allow_public, require_role
from frigate.api.config_util import swap_runtime_config
from frigate.api.defs.request.app_body import (
    PhoneCameraCreateBody,
    PhoneCameraPairBody,
)
from frigate.api.defs.tags import Tags
from frigate.config.camera.updater import (
    CameraConfigUpdateEnum,
    CameraConfigUpdateTopic,
)
from frigate.const import REGEX_CAMERA_NAME
from frigate.phone_camera.config import (
    PhoneCameraConfigError,
    PhoneCameraConfigTimeout,
    PhoneCameraExists,
    PhoneCameraGo2rtcError,
    add_phone_camera,
    remove_phone_camera,
    restart_go2rtc,
)
from frigate.phone_camera.pairing import issue_pairing_code, redeem_pairing_code
from frigate.phone_camera.state import (
    PhoneCameraState,
    PhoneCameraStateStore,
)
from frigate.phone_camera.tokens import (
    DEVICE_TOKEN_TTL_SECONDS,
    create_device_token,
)
from frigate.util.config import find_config_file

logger = logging.getLogger(__name__)

router = APIRouter(tags=[Tags.phone_camera])

GO2RTC_STREAMS_URL = "http://127.0.0.1:1984/api/streams"


def _online_cameras() -> set[str]:
    """Return go2rtc streams that currently have at least one producer."""
    try:
        response = requests.get(GO2RTC_STREAMS_URL, timeout=1)
    except requests.RequestException:
        return set()

    if response.status_code != 200:
        return set()

    try:
        data = response.json()
    except ValueError:
        return set()

    if not isinstance(data, dict):
        return set()

    online: set[str] = set()
    for name, stream in data.items():
        if isinstance(stream, dict) and stream.get("producers"):
            online.add(name)

    return online


def _store(request: Request) -> PhoneCameraStateStore:
    store = getattr(request.app.state, "phone_camera_state_store", None)
    if store is None:
        store = PhoneCameraStateStore()
        request.app.state.phone_camera_state_store = store
    return store


def _streams(request: Request) -> dict:
    go2rtc = request.app.frigate_config.go2rtc
    return getattr(go2rtc, "streams", None) or {}


def _summary(
    camera: str,
    state: PhoneCameraState,
    configured: bool,
    online: bool = False,
) -> dict:
    now = time.time()
    pairing_active = bool(
        state.pairing_code_hash
        and not state.pairing_used
        and state.pairing_expires_at > now
    )
    return {
        "camera": camera,
        "version": state.version,
        "configured": configured,
        "online": online,
        "paired": state.pairing_used,
        "pairing_active": pairing_active,
        "pairing_expires_at": state.pairing_expires_at or None,
        "last_publish_at": state.last_publish_at or None,
        "never_published": state.last_publish_at == 0,
    }


def _error(message: str, status_code: int) -> JSONResponse:
    return JSONResponse(
        content={"success": False, "message": message},
        status_code=status_code,
    )


def _publish(
    request: Request,
    update_type: CameraConfigUpdateEnum,
    name: str,
    camera_config,
) -> None:
    publisher = getattr(request.app, "config_publisher", None)
    if publisher is None or camera_config is None:
        return

    publisher.publish_update(
        CameraConfigUpdateTopic(update_type, name),
        camera_config,
    )


def _rollback_create(request: Request, config_file: str, name: str) -> None:
    """Best-effort removal of a config entry that could not become active."""
    try:
        restored = remove_phone_camera(config_file, name)
        swap_runtime_config(request.app, restored)
    except Exception:
        logger.exception("Failed to roll back phone camera %s", name)


@router.get("/phone_camera", dependencies=[Depends(require_role(["admin"]))])
def get_phone_cameras(request: Request):
    """Return every configured phone camera.

    Pairing codes and token hashes are never included in this response.
    """
    store = _store(request)
    online = _online_cameras()
    cameras = []
    for camera, state in sorted(store.all().items()):
        cameras.append(
            _summary(
                camera,
                state,
                configured=camera in request.app.frigate_config.cameras,
                online=camera in online,
            )
        )

    return {"cameras": cameras}


@router.get(
    "/phone_camera/{camera}",
    dependencies=[Depends(require_role(["admin"]))],
)
def get_phone_camera(request: Request, camera: str):
    """Return one phone camera's state."""
    state = _store(request).get(camera)
    if state is None:
        return _error(f"Phone camera {camera} not found", 404)

    return _summary(
        camera,
        state,
        configured=camera in request.app.frigate_config.cameras,
        online=camera in _online_cameras(),
    )


@router.post("/phone_camera", dependencies=[Depends(require_role(["admin"]))])
def create_phone_camera(request: Request, body: PhoneCameraCreateBody):
    """Create a phone camera, its empty stream, and a one-time pairing code."""
    name = body.name.strip()

    if not name or len(name) > 64 or re.fullmatch(REGEX_CAMERA_NAME, name) is None:
        return _error(
            "Camera names must be 1-64 characters and contain only letters, "
            "numbers, underscores, and hyphens",
            400,
        )

    store = _store(request)
    config = request.app.frigate_config

    if (
        store.get(name) is not None
        or name in config.cameras
        or name in _streams(request)
    ):
        return _error(f"A camera named {name} already exists", 409)

    config_file = find_config_file()

    try:
        new_config = add_phone_camera(config_file, name)
    except PhoneCameraExists:
        return _error(f"A camera named {name} already exists", 409)
    except PhoneCameraConfigTimeout:
        return _error("Another process is currently updating the config", 409)
    except PhoneCameraConfigError:
        logger.exception("Failed to add phone camera %s to config", name)
        return _error("Unable to update the camera configuration", 500)

    swap_runtime_config(request.app, new_config)

    try:
        restart_go2rtc()
    except PhoneCameraGo2rtcError:
        logger.exception("Failed to restart go2rtc for phone camera %s", name)
        _rollback_create(request, config_file, name)
        return _error("Unable to restart go2rtc", 503)

    try:
        store.put(name, PhoneCameraState())
        issued = issue_pairing_code(store, name)
    except Exception:
        logger.exception("Failed to initialize phone camera %s", name)
        store.delete(name)
        _rollback_create(request, config_file, name)
        return _error("Unable to initialize the phone camera", 500)

    _publish(request, CameraConfigUpdateEnum.add, name, new_config.cameras.get(name))

    state = store.get(name)
    return {
        "success": True,
        "camera": _summary(name, state, configured=True),
        "pairing_code": issued.code,
        "pairing_expires_at": issued.expires_at,
    }


@router.post(
    "/phone_camera/pair",
    dependencies=[Depends(allow_public())],
)
def pair_phone_camera(request: Request, body: PhoneCameraPairBody):
    """Exchange a one-time pairing code for a scoped device token."""
    if not request.app.frigate_config.auth.enabled or request.app.jwt_token is None:
        return _error("Phone camera pairing requires authentication", 503)

    state = redeem_pairing_code(
        _store(request),
        body.camera,
        body.code,
    )

    if state is None:
        logger.warning("Rejected phone camera pairing attempt")
        return _error("Invalid or expired pairing code", 401)

    now = int(time.time())
    expires_at = now + DEVICE_TOKEN_TTL_SECONDS

    try:
        token = create_device_token(
            request.app.jwt_token,
            body.camera,
            state.version,
            now=now,
            expires_at=expires_at,
        )
    except ValueError:
        logger.exception("Failed to issue a device token for a phone camera")
        return _error("Unable to issue a device token", 500)

    logger.info("Paired phone camera %s", body.camera)
    return {
        "success": True,
        "camera": body.camera,
        "device_token": token,
        "token_type": "Bearer",
        "expires_at": expires_at,
        "publish_path": f"/api/go2rtc/webrtc?dst={body.camera}",
    }


@router.delete(
    "/phone_camera/{camera}",
    dependencies=[Depends(require_role(["admin"]))],
)
def delete_phone_camera(request: Request, camera: str):
    """Delete a phone camera, its stream, and its pairing state."""
    store = _store(request)
    state = store.get(camera)
    old_camera_config = request.app.frigate_config.cameras.get(camera)

    if state is None and old_camera_config is None:
        return _error(f"Phone camera {camera} not found", 404)

    config_file = find_config_file()

    try:
        new_config = remove_phone_camera(config_file, camera)
    except PhoneCameraConfigTimeout:
        return _error("Another process is currently updating the config", 409)
    except PhoneCameraConfigError:
        logger.exception("Failed to remove phone camera %s from config", camera)
        return _error("Unable to update the camera configuration", 500)

    swap_runtime_config(request.app, new_config)
    _publish(request, CameraConfigUpdateEnum.remove, camera, old_camera_config)

    try:
        restart_go2rtc()
    except PhoneCameraGo2rtcError:
        logger.exception("Failed to restart go2rtc after deleting %s", camera)
        # Keep the state entry so retrying can finish the cleanup.
        return _error(
            "Camera config was removed but go2rtc could not be restarted",
            503,
        )

    store.delete(camera)
    return {"success": True}


@router.post(
    "/phone_camera/{camera}/revoke",
    dependencies=[Depends(require_role(["admin"]))],
)
def revoke_phone_camera(request: Request, camera: str):
    """Revoke every publish token issued for a phone camera."""
    updated = _store(request).update(
        camera,
        lambda current: replace(
            current,
            version=current.version + 1,
            pairing_code_hash=None,
            pairing_expires_at=0.0,
            pairing_used=False,
        ),
    )

    if updated is None:
        return _error(f"Phone camera {camera} not found", 404)

    # go2rtc 1.9.14 has no API to close one stream's WHIP producer, so restart
    # the service to guarantee an active session is stopped. Other go2rtc
    # streams reconnect after a brief interruption.
    try:
        restart_go2rtc()
    except PhoneCameraGo2rtcError:
        logger.exception("Failed to restart go2rtc after revoking %s", camera)
        # The token version is already incremented, so the old token is invalid
        # even if the active session could not be closed yet.
        return _error(
            "Publish tokens were revoked but go2rtc could not be restarted",
            503,
        )

    return {
        "success": True,
        "camera": _summary(
            camera,
            updated,
            configured=camera in request.app.frigate_config.cameras,
            online=camera in _online_cameras(),
        ),
    }


@router.post(
    "/phone_camera/{camera}/pairing",
    dependencies=[Depends(require_role(["admin"]))],
)
def create_phone_camera_pairing(request: Request, camera: str):
    """Issue a fresh one-time pairing code for an existing phone camera."""
    store = _store(request)
    state = store.get(camera)

    if state is None:
        return _error(f"Phone camera {camera} not found", 404)

    if camera not in request.app.frigate_config.cameras:
        return _error(f"Phone camera {camera} is not configured", 409)

    try:
        issued = issue_pairing_code(store, camera)
    except KeyError:
        return _error(f"Phone camera {camera} not found", 404)

    updated = store.get(camera)
    return {
        "success": True,
        "camera": _summary(
            camera,
            updated,
            configured=True,
            online=camera in _online_cameras(),
        ),
        "pairing_code": issued.code,
        "pairing_expires_at": issued.expires_at,
    }

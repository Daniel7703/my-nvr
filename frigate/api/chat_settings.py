"""Admin-only chat agent settings: skills, status, and probes."""

import logging
import re
import time
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from frigate.api.auth import require_role
from frigate.api.chat_harness import (
    HarnessClient,
    HarnessError,
    resolve_harness_settings,
)
from frigate.api.defs.tags import Tags
from frigate.config.chat import ChatModelConfig, ChatRuntimeConfig
from frigate.const import REDACTED_CREDENTIAL_SENTINEL
from frigate.genai.agent_skills import default_roots, discover_skills
from frigate.util.builtin import clean_camera_user_pass

logger = logging.getLogger(__name__)

router = APIRouter(tags=[Tags.chat])

PROBE_TIMEOUT_SECONDS = 10.0
MAX_ERROR_LENGTH = 400


class HarnessProbeBody(BaseModel):
    """Temporary settings for one harness connection and model probe."""

    url: str = Field(description="Harness base URL to test.")
    model: ChatModelConfig | None = Field(
        default=None,
        description="Temporary model to probe. Omit to test the connection only.",
    )
    runtime: ChatRuntimeConfig | None = Field(
        default=None,
        description="Temporary runtime parameters to include in the model probe.",
    )


def _sanitize(message: str, *secrets: str) -> str:
    """Remove credentials from a harness error message."""
    text = clean_camera_user_pass(str(message or ""))

    for secret in secrets:
        if secret:
            text = text.replace(secret, "***")

    text = re.sub(
        r"(?i)(api[_-]?key|authorization|bearer|token|secret)"
        r"(\s*[:=]\s*)\S+",
        r"\1\2***",
        text,
    )
    return text[:MAX_ERROR_LENGTH]


def _skill_payload() -> dict[str, Any]:
    """Return the discovered skills without their bodies or roots."""
    found = discover_skills(default_roots())

    return {
        "skills": [
            {
                "name": skill.name,
                "description": skill.description,
                "source": skill.source,
            }
            for skill in found.skills
        ],
        "problems": [
            {
                "name": problem.path.name,
                "reason": _sanitize(problem.reason).replace(
                    str(problem.path), problem.path.name
                ),
            }
            for problem in found.problems
        ],
    }


@router.get(
    "/chat/skills",
    dependencies=[Depends(require_role(["admin"]))],
    summary="List chat agent skills",
    description=(
        "Return the installed chat agent skills and the directories that could "
        "not be loaded. Skill file bodies and configuration roots are never "
        "returned."
    ),
)
def get_chat_skills() -> dict[str, Any]:
    """Return the valid skills and the load problems."""
    return _skill_payload()


@router.get(
    "/chat/harness/status",
    dependencies=[Depends(require_role(["admin"]))],
    summary="Read chat harness status",
    description=(
        "Return whether the harness is enabled and reachable, which Generative AI "
        "provider and model serve chat, how many skills are installed, and the "
        "last readable error. Model API keys are never returned."
    ),
)
async def get_harness_status(request: Request) -> dict[str, Any]:
    """Return the current harness and skill summary."""
    config = request.app.frigate_config
    harness = config.chat.harness
    enabled = bool(getattr(harness, "enabled", False))
    settings = resolve_harness_settings(config)
    manager = getattr(request.app, "genai_manager", None)
    chat_role = manager.role_info().get("chat") if manager is not None else None
    model_provider = str(chat_role.get("name")) if chat_role else None
    model_name = str(chat_role.get("model")) if chat_role else None
    mcp_url = (
        settings.mcp_url
        if settings is not None
        else str(getattr(harness, "mcp_url", "") or "")
        or f"http://127.0.0.1:{int(getattr(harness, 'mcp_port', 5002))}/mcp"
    )
    skills = discover_skills(default_roots())
    reachable: bool | None = None
    last_error: str | None = None

    if enabled and settings is not None:
        client = HarnessClient(settings.url, timeout=PROBE_TIMEOUT_SECONDS)

        try:
            await client.health()
            reachable = True
        except HarnessError as err:
            reachable = False
            last_error = _sanitize(str(err))
        except Exception:
            logger.exception("The chat harness returned an unreadable status")
            reachable = False
            last_error = "The harness returned an unreadable response."
        finally:
            await client.aclose()
    elif enabled:
        reachable = False
        last_error = "The harness is enabled but has no valid URL."

    return {
        "enabled": enabled,
        "reachable": reachable,
        "model_provider": model_provider,
        "model_name": model_name or None,
        "skill_count": len(skills.skills),
        "mcp_url": mcp_url,
        "last_error": last_error,
    }


@router.post(
    "/chat/harness/probe",
    dependencies=[Depends(require_role(["admin"]))],
    summary="Test chat harness settings",
    description=(
        "Test a harness connection with the submitted settings and, when a model "
        "is given, ask the sidecar to build and use it. Nothing is written and "
        "no chat run is created."
    ),
)
async def probe_harness(request: Request, body: HarnessProbeBody) -> JSONResponse:
    """Test a temporary harness connection and optional model."""
    url = body.url.strip().rstrip("/")
    parsed = urlsplit(url)

    if (
        parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
    ):
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "reachable": False,
                "model": None,
                "latency_ms": 0.0,
                "error": "The harness URL must be an http or https address.",
            },
        )

    model: dict[str, Any] | None = None
    secret = ""

    if body.model is not None:
        api_key = str(body.model.api_key or "")

        if api_key == REDACTED_CREDENTIAL_SENTINEL:
            saved = getattr(
                getattr(request.app.frigate_config.chat.harness, "model", None),
                "api_key",
                None,
            )

            if not saved:
                return JSONResponse(
                    status_code=400,
                    content={
                        "success": False,
                        "reachable": False,
                        "model": None,
                        "latency_ms": 0.0,
                        "error": (
                            "The saved model API key is not available. Enter a key "
                            "before probing."
                        ),
                    },
                )

            api_key = str(saved)

        secret = api_key
        model = {
            "base_url": body.model.base_url.rstrip("/"),
            "model": body.model.model,
            "api_key": api_key,
        }

    runtime = body.runtime.model_dump() if body.runtime is not None else None
    client = HarnessClient(url, timeout=PROBE_TIMEOUT_SECONDS)
    started = time.monotonic()

    try:
        health = await client.health()
    except HarnessError as err:
        return JSONResponse(
            content={
                "success": False,
                "reachable": False,
                "model": None,
                "latency_ms": round((time.monotonic() - started) * 1000, 1),
                "error": _sanitize(str(err), secret),
            }
        )
    except Exception:
        logger.exception("The chat harness probe returned an unreadable response")
        return JSONResponse(
            content={
                "success": False,
                "reachable": False,
                "model": None,
                "latency_ms": round((time.monotonic() - started) * 1000, 1),
                "error": "The harness returned an unreadable response.",
            }
        )

    reported_model = health.get("model")
    result_model = reported_model if isinstance(reported_model, str) else None

    if model is not None:
        try:
            probe = await client.probe_model(model, runtime)
        except HarnessError as err:
            return JSONResponse(
                content={
                    "success": False,
                    "reachable": True,
                    "model": result_model,
                    "latency_ms": round((time.monotonic() - started) * 1000, 1),
                    "error": _sanitize(str(err), secret),
                }
            )
        except Exception:
            logger.exception("The model probe returned an unreadable response")
            return JSONResponse(
                content={
                    "success": False,
                    "reachable": True,
                    "model": result_model,
                    "latency_ms": round((time.monotonic() - started) * 1000, 1),
                    "error": "The model probe returned an unreadable response.",
                }
            )
        finally:
            await client.aclose()

        probed_model = probe.get("model")

        if isinstance(probed_model, str):
            result_model = probed_model
    else:
        await client.aclose()

    logger.info("Chat harness probe succeeded")
    return JSONResponse(
        content={
            "success": True,
            "reachable": True,
            "model": result_model,
            "latency_ms": round((time.monotonic() - started) * 1000, 1),
            "error": None,
        }
    )


__all__ = ["router"]

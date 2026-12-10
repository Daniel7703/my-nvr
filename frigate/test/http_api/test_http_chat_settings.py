"""HTTP tests for the admin chat agent settings endpoints."""

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from frigate.api.chat_harness import HarnessRejected, HarnessUnavailable
from frigate.api.defs.tags import Tags
from frigate.genai.agent_skills import SKILL_FILENAME, SkillRoot
from frigate.models import Event, Recordings, ReviewSegment
from frigate.test.http_api.base_http_test import AuthTestClient, BaseTestHttp

CHAT_CONFIG = {
    "harness": {
        "enabled": True,
        "url": "http://harness:8080",
        "mcp_url": "http://harness:8080/mcp",
        "model": {
            "base_url": "http://llm:8000/v1",
            "model": "qwen",
            "api_key": "saved-secret",
        },
        "runtime": {
            "temperature": 0.2,
            "max_tokens": 256,
            "timeout_seconds": 30,
            "max_retries": 1,
        },
    },
    "skills": {"enabled": ["camera-audit"]},
}

SKILL = """---
name: {name}
description: {description}
---

SECRET BODY
"""


def _write_skill(root: Path, name: str, description: str) -> None:
    directory = root / name
    directory.mkdir(parents=True)
    (directory / SKILL_FILENAME).write_text(
        SKILL.format(name=name, description=description),
        encoding="utf-8",
    )


class TestChatSettingsHttp(BaseTestHttp):
    def setUp(self):
        super().setUp(models=[Event, Recordings, ReviewSegment])
        self.minimal_config = {
            "mqtt": {"host": "mqtt"},
            "models": [{"devices": ["cpu"], "labelmap_path": "labelmap.txt"}],
            "chat": CHAT_CONFIG,
            "cameras": {
                "front_door": {
                    "ffmpeg": {
                        "inputs": [
                            {"path": "rtsp://10.0.0.1:554/video", "roles": ["detect"]}
                        ]
                    },
                    "detect": {"height": 1080, "width": 1920, "fps": 5},
                }
            },
        }
        self.app = super().create_app()
        self.client = AuthTestClient(self.app)

    def test_routes_are_registered(self):
        paths = self.app.openapi()["paths"]

        self.assertIn("/chat/skills", paths)
        self.assertIn("/chat/harness/status", paths)
        self.assertIn("/chat/harness/probe", paths)
        self.assertEqual(Tags.chat.value, "Chat")

    def test_skills_are_listed_without_bodies_or_roots(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        user = base / "user"
        builtin = base / "builtin"
        _write_skill(user, "shared", "user description")
        _write_skill(user, "user-only", "A user skill.")
        _write_skill(builtin, "shared", "builtin description")
        broken = user / "broken"
        broken.mkdir()
        (broken / SKILL_FILENAME).write_text("---\nname: broken\n---\n")

        with patch(
            "frigate.api.chat_settings.default_roots",
            return_value=(
                SkillRoot(user, "user"),
                SkillRoot(builtin, "builtin"),
            ),
        ):
            response = self.client.get("/chat/skills")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        names = [skill["name"] for skill in payload["skills"]]
        self.assertIn("shared", names)
        self.assertIn("user-only", names)
        shared = next(skill for skill in payload["skills"] if skill["name"] == "shared")
        self.assertEqual(shared["source"], "user")
        self.assertEqual(shared["description"], "user description")
        self.assertNotIn("shared", [item["name"] for item in payload["problems"]])
        self.assertIn("broken", [item["name"] for item in payload["problems"]])
        self.assertIn("description", payload["problems"][0]["reason"])
        self.assertNotIn("SECRET BODY", response.text)
        self.assertNotIn(str(user), response.text)
        self.assertNotIn(str(builtin), response.text)

    def test_skills_require_admin(self):
        response = self.client.get(
            "/chat/skills",
            headers={"remote-user": "viewer", "remote-role": "viewer"},
        )

        self.assertEqual(response.status_code, 403)

    def test_status_reports_the_genai_chat_model(self):
        self.app.genai_manager = SimpleNamespace(
            role_info=lambda: {
                "chat": {"name": "local", "model": "qwen", "context_size": 8192}
            }
        )
        with patch(
            "frigate.api.chat_settings.HarnessClient.health",
            new=AsyncMock(return_value={"status": "ready", "model": "env-model"}),
        ):
            response = self.client.get("/chat/harness/status")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["enabled"])
        self.assertTrue(payload["reachable"])
        self.assertEqual(payload["model_provider"], "local")
        self.assertEqual(payload["model_name"], "qwen")
        self.assertNotIn("model_source", payload)
        self.assertEqual(payload["mcp_url"], "http://harness:8080/mcp")
        self.assertIsInstance(payload["skill_count"], int)
        self.assertIsNone(payload["last_error"])
        self.assertNotIn("saved-secret", response.text)

    def test_status_without_a_chat_role_reports_no_model(self):
        self.app.genai_manager = SimpleNamespace(role_info=lambda: {})
        with patch(
            "frigate.api.chat_settings.HarnessClient.health",
            new=AsyncMock(return_value={"status": "ready", "model": "env-model"}),
        ):
            response = self.client.get("/chat/harness/status")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertIsNone(payload["model_provider"])
        self.assertIsNone(payload["model_name"])
        self.assertNotIn("model_source", payload)

    def test_status_does_not_report_a_connection_error_when_disabled(self):
        self.app.frigate_config.chat.harness.enabled = False

        with patch(
            "frigate.api.chat_settings.HarnessClient.health",
            new=AsyncMock(side_effect=AssertionError("must not connect")),
        ):
            response = self.client.get("/chat/harness/status")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload["enabled"])
        self.assertIsNone(payload["reachable"])
        self.assertIsNone(payload["last_error"])

    def test_status_reports_a_sanitized_error(self):
        with patch(
            "frigate.api.chat_settings.HarnessClient.health",
            new=AsyncMock(
                side_effect=HarnessUnavailable(
                    "connection refused api_key=sk-secret Authorization: Bearer abc"
                )
            ),
        ):
            response = self.client.get("/chat/harness/status")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload["reachable"])
        self.assertIsNotNone(payload["last_error"])
        self.assertNotIn("sk-secret", response.text)
        self.assertNotIn("Bearer abc", response.text)
        self.assertNotIn("saved-secret", response.text)

    def test_status_requires_admin(self):
        response = self.client.get(
            "/chat/harness/status",
            headers={"remote-user": "viewer", "remote-role": "viewer"},
        )

        self.assertEqual(response.status_code, 403)

    def test_probe_tests_connection_and_model(self):
        health = AsyncMock(return_value={"status": "ready", "model": "env-model"})
        probe = AsyncMock(
            return_value={"success": True, "model": "probe-model", "latency_ms": 12.0}
        )

        with (
            patch("frigate.api.chat_settings.HarnessClient.health", new=health),
            patch("frigate.api.chat_settings.HarnessClient.probe_model", new=probe),
        ):
            response = self.client.post(
                "/chat/harness/probe",
                json={
                    "url": "http://harness:8080/",
                    "model": {
                        "base_url": "http://llm:8000/v1",
                        "model": "qwen",
                        "api_key": "temporary-secret",
                    },
                    "runtime": {"temperature": 0.5, "max_tokens": 128},
                },
            )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["success"])
        self.assertTrue(payload["reachable"])
        self.assertEqual(payload["model"], "probe-model")
        self.assertIsInstance(payload["latency_ms"], float)
        self.assertIsNone(payload["error"])
        self.assertNotIn("temporary-secret", response.text)
        health.assert_awaited_once()
        probe.assert_awaited_once()
        self.assertEqual(probe.await_args.args[0]["api_key"], "temporary-secret")

    def test_probe_restores_a_saved_key_placeholder(self):
        probe = AsyncMock(
            return_value={"success": True, "model": "qwen", "latency_ms": 1.0}
        )

        with (
            patch(
                "frigate.api.chat_settings.HarnessClient.health",
                new=AsyncMock(return_value={"status": "ready"}),
            ),
            patch("frigate.api.chat_settings.HarnessClient.probe_model", new=probe),
        ):
            response = self.client.post(
                "/chat/harness/probe",
                json={
                    "url": "http://harness:8080",
                    "model": {
                        "base_url": "http://llm:8000/v1",
                        "model": "qwen",
                        "api_key": "__FRIGATE_SAVED_CREDENTIAL__",
                    },
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["success"])
        self.assertEqual(probe.await_args.args[0]["api_key"], "saved-secret")
        self.assertNotIn("saved-secret", response.text)

    def test_probe_reports_a_connection_failure(self):
        with patch(
            "frigate.api.chat_settings.HarnessClient.health",
            new=AsyncMock(side_effect=HarnessUnavailable("connection refused")),
        ):
            response = self.client.post(
                "/chat/harness/probe",
                json={"url": "http://harness:8080"},
            )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload["success"])
        self.assertFalse(payload["reachable"])
        self.assertIn("connection refused", payload["error"])

    def test_probe_reports_a_model_failure_without_the_key(self):
        with (
            patch(
                "frigate.api.chat_settings.HarnessClient.health",
                new=AsyncMock(return_value={"status": "ready", "model": "env-model"}),
            ),
            patch(
                "frigate.api.chat_settings.HarnessClient.probe_model",
                new=AsyncMock(
                    side_effect=HarnessRejected(
                        400, "invalid_model", "bad key sk-secret"
                    )
                ),
            ),
        ):
            response = self.client.post(
                "/chat/harness/probe",
                json={
                    "url": "http://harness:8080",
                    "model": {
                        "base_url": "http://llm:8000/v1",
                        "model": "nope",
                        "api_key": "sk-secret",
                    },
                },
            )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload["success"])
        self.assertTrue(payload["reachable"])
        self.assertNotIn("sk-secret", response.text)

    def test_probe_rejects_an_invalid_url(self):
        for url in ("", "harness:8080", "ftp://harness", "http://user:pass@harness"):
            with self.subTest(url=url):
                response = self.client.post(
                    "/chat/harness/probe",
                    json={"url": url},
                )

                self.assertEqual(response.status_code, 400)
                self.assertFalse(response.json()["success"])

    def test_probe_requires_admin(self):
        response = self.client.post(
            "/chat/harness/probe",
            json={"url": "http://harness:8080"},
            headers={"remote-user": "viewer", "remote-role": "viewer"},
        )

        self.assertEqual(response.status_code, 403)

    def test_settings_are_not_written_by_probe(self):
        before = self.app.frigate_config.chat.harness.model_dump(
            mode="json", exclude_none=True
        )

        with (
            patch(
                "frigate.api.chat_settings.HarnessClient.health",
                new=AsyncMock(return_value={"status": "ready"}),
            ),
            patch(
                "frigate.api.chat_settings.HarnessClient.probe_model",
                new=AsyncMock(return_value={"success": True, "model": "qwen"}),
            ),
        ):
            self.client.post(
                "/chat/harness/probe",
                json={
                    "url": "http://harness:8080",
                    "model": {
                        "base_url": "http://other:8000/v1",
                        "model": "other",
                        "api_key": "other-secret",
                    },
                },
            )

        after = self.app.frigate_config.chat.harness.model_dump(
            mode="json", exclude_none=True
        )
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()

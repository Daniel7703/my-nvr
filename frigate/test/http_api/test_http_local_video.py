"""HTTP tests for the local video listing API."""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from frigate.api.local_video import LocalVideoGo2rtcSource
from frigate.test.http_api.base_http_test import AuthTestClient, BaseTestHttp


class TestHttpLocalVideo(BaseTestHttp):
    def setUp(self):
        super().setUp([])
        self.app = self.create_app()
        self.temp_dir = tempfile.TemporaryDirectory()
        self.media_root = Path(self.temp_dir.name)
        self.addCleanup(self.temp_dir.cleanup)
        self.patcher = patch(
            "frigate.api.local_video.MEDIA_ROOT",
            self.media_root,
        )
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        (self.media_root / "demo.mp4").write_bytes(b"video")
        (self.media_root / "notes.txt").write_text("not a video")

    def test_route_is_registered(self):
        paths = self.app.openapi()["paths"]

        self.assertIn("/local_videos", paths)
        self.assertIn("get", paths["/local_videos"])

    def test_requires_authentication(self):
        with TestClient(self.app) as client:
            response = client.get("/local_videos")

        self.assertEqual(response.status_code, 401)

    def test_requires_admin_role(self):
        with AuthTestClient(self.app) as client:
            response = client.get(
                "/local_videos",
                headers={
                    "remote-user": "viewer",
                    "remote-role": "viewer",
                },
            )

        self.assertEqual(response.status_code, 403)

    def test_lists_videos_for_admin(self):
        with AuthTestClient(self.app) as client:
            response = client.get("/local_videos")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["success"])
        self.assertEqual(payload["media_root"], str(self.media_root.resolve()))
        self.assertEqual([video["name"] for video in payload["videos"]], ["demo.mp4"])

    def test_probe_returns_video_metadata(self):
        probe = SimpleNamespace(
            returncode=0,
            stdout=json.dumps(
                {
                    "streams": [
                        {
                            "codec_type": "video",
                            "codec_name": "h264",
                            "width": 1920,
                            "height": 1080,
                            "avg_frame_rate": "25/1",
                        }
                    ],
                    "format": {"format_name": "mp4", "duration": "8", "size": "64"},
                }
            ),
            stderr=b"",
        )

        with patch("frigate.api.local_video.ffprobe_stream", return_value=probe):
            with AuthTestClient(self.app) as client:
                response = client.post(
                    "/local_videos/probe",
                    json={"path": str((self.media_root / "demo.mp4").resolve())},
                )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["success"])
        self.assertEqual(payload["video"]["width"], 1920)
        self.assertEqual(payload["video"]["height"], 1080)
        self.assertEqual(payload["video"]["fps"], 25.0)
        self.assertEqual(payload["container"]["duration"], 8.0)

    def test_probe_rejects_outside_path_without_leaking_it(self):
        outside_path = "/etc/passwd"

        with AuthTestClient(self.app) as client:
            response = client.post(
                "/local_videos/probe",
                json={"path": outside_path},
            )

        self.assertEqual(response.status_code, 400)
        payload = response.json()
        self.assertFalse(payload["success"])
        self.assertEqual(payload["error"], "outside_media_root")
        self.assertNotIn(outside_path, payload["message"])
        self.assertNotIn(str(self.media_root), payload["message"])

    def test_probe_rejects_missing_file(self):
        with AuthTestClient(self.app) as client:
            response = client.post(
                "/local_videos/probe",
                json={"path": str(self.media_root / "missing.mp4")},
            )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"], "not_found")

    def test_probe_requires_authentication(self):
        with TestClient(self.app) as client:
            response = client.post(
                "/local_videos/probe",
                json={"path": str(self.media_root / "demo.mp4")},
            )

        self.assertEqual(response.status_code, 401)

    def test_probe_requires_admin(self):
        with AuthTestClient(self.app) as client:
            response = client.post(
                "/local_videos/probe",
                json={"path": str(self.media_root / "demo.mp4")},
                headers={"remote-user": "viewer", "remote-role": "viewer"},
            )

        self.assertEqual(response.status_code, 403)

    def test_create_requires_authentication(self):
        with TestClient(self.app) as client:
            response = client.post(
                "/local_videos/cameras",
                json={
                    "name": "local_demo",
                    "path": str(self.media_root / "demo.mp4"),
                },
            )

        self.assertEqual(response.status_code, 401)

    def test_create_requires_admin(self):
        with AuthTestClient(self.app) as client:
            response = client.post(
                "/local_videos/cameras",
                json={
                    "name": "local_demo",
                    "path": str(self.media_root / "demo.mp4"),
                },
                headers={"remote-user": "viewer", "remote-role": "viewer"},
            )

        self.assertEqual(response.status_code, 403)

    def test_create_succeeds_for_admin(self):
        metadata = {"video": {"width": 1280, "height": 720, "fps": 5.0}}
        source = LocalVideoGo2rtcSource(
            f"ffmpeg:{self.media_root / 'demo.mp4'}",
            None,
            False,
        )

        with (
            patch(
                "frigate.api.local_video.validate_local_video_path",
                return_value=(self.media_root / "demo.mp4").resolve(),
            ),
            patch(
                "frigate.api.local_video.probe_local_video",
                return_value=metadata,
            ),
            patch(
                "frigate.api.local_video.prepare_go2rtc_source",
                return_value=source,
            ),
            patch(
                "frigate.api.local_video.apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ),
            patch(
                "frigate.api.camera.go2rtc_add_stream",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ),
        ):
            with AuthTestClient(self.app) as client:
                response = client.post(
                    "/local_videos/cameras",
                    json={
                        "name": "local_demo",
                        "path": str(self.media_root / "demo.mp4"),
                    },
                )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["success"])
        self.assertTrue(payload["preview_ready"])
        self.assertTrue(payload["restart_required"])

    def test_create_reports_preview_warning_when_go2rtc_fails(self):
        metadata = {"video": {"width": 1280, "height": 720, "fps": 5.0}}
        source = LocalVideoGo2rtcSource(
            f"ffmpeg:{self.media_root / 'demo.mp4'}",
            None,
            False,
        )

        with (
            patch(
                "frigate.api.local_video.validate_local_video_path",
                return_value=(self.media_root / "demo.mp4").resolve(),
            ),
            patch(
                "frigate.api.local_video.probe_local_video",
                return_value=metadata,
            ),
            patch(
                "frigate.api.local_video.prepare_go2rtc_source",
                return_value=source,
            ),
            patch(
                "frigate.api.local_video.apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ) as apply_config,
            patch(
                "frigate.api.camera.go2rtc_add_stream",
                return_value=JSONResponse(status_code=500, content={"success": False}),
            ),
        ):
            with AuthTestClient(self.app) as client:
                response = client.post(
                    "/local_videos/cameras",
                    json={
                        "name": "local_demo",
                        "path": str(self.media_root / "demo.mp4"),
                    },
                )

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["success"])
        self.assertFalse(payload["preview_ready"])
        self.assertTrue(payload["restart_required"])
        self.assertIn("live preview is not ready", payload["warning"])
        apply_config.assert_called_once()
        config_body = apply_config.call_args.args[1]
        self.assertIn("local_demo", config_body.config_data["cameras"])
        self.assertIn("local_demo", config_body.config_data["go2rtc"]["streams"])


if __name__ == "__main__":
    unittest.main()

"""HTTP tests for the local video listing API."""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from frigate.test.http_api.base_http_test import AuthTestClient, BaseTestHttp


class TestHttpLocalVideo(BaseTestHttp):
    def setUp(self):
        super().setUp([])
        # The default detector model reads /labelmap.txt, which only exists in
        # the container image; these tests never touch detection.
        labels = patch(
            "frigate.detectors.detector_config.load_labels",
            return_value={0: "person"},
        )
        labels.start()
        self.addCleanup(labels.stop)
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
                        },
                        {
                            "codec_type": "audio",
                            "codec_name": "aac",
                            "sample_rate": "48000",
                            "channels": 2,
                            "channel_layout": "stereo",
                        },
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
        self.assertTrue(payload["audio"]["has_audio"])
        self.assertEqual(payload["audio"]["codec"], "aac")
        self.assertEqual(payload["audio"]["sample_rate"], 48000)
        self.assertEqual(payload["audio"]["channels"], 2)
        self.assertEqual(payload["audio"]["channel_layout"], "stereo")

    def test_probe_returns_explicit_no_audio_state(self):
        probe = SimpleNamespace(
            returncode=0,
            stdout=json.dumps(
                {
                    "streams": [
                        {
                            "codec_type": "video",
                            "codec_name": "h264",
                            "width": 1280,
                            "height": 720,
                            "avg_frame_rate": "10/1",
                        }
                    ],
                    "format": {"format_name": "mp4", "duration": "4", "size": "32"},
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
        self.assertFalse(payload["audio"]["has_audio"])
        self.assertIsNone(payload["audio"]["codec"])
        self.assertIsNone(payload["audio"]["sample_rate"])
        self.assertIsNone(payload["audio"]["channel_layout"])
        self.assertIsNone(payload["audio"]["channels"])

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
        playlist = (
            self.media_root / ".local_video_loop" / "local_demo" / "loop.ffconcat"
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
                "frigate.api.local_video.prepare_local_video_loop",
                return_value=playlist,
            ) as prepare_loop,
            patch(
                "frigate.api.local_video.apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ) as apply_config,
            patch("frigate.api.local_video.cleanup_local_video_loop") as cleanup_loop,
            patch("frigate.api.camera.go2rtc_add_stream") as go2rtc_add_stream,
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
        self.assertNotIn("preview_ready", payload)
        self.assertNotIn("warning", payload)
        self.assertTrue(payload["restart_required"])
        self.assertEqual(payload["loop_gap_seconds"], 5)
        self.assertEqual(payload["playlist"], str(playlist))
        prepare_loop.assert_called_once()
        cleanup_loop.assert_not_called()
        go2rtc_add_stream.assert_not_called()
        apply_config.assert_called_once()
        config_data = apply_config.call_args.args[1].config_data
        self.assertEqual(set(config_data), {"cameras"})
        self.assertNotIn("go2rtc", config_data)
        camera = config_data["cameras"]["local_demo"]
        self.assertEqual(camera["ffmpeg"]["inputs"][0]["path"], str(playlist))
        self.assertEqual(
            camera["ffmpeg"]["inputs"][0]["input_args"],
            "-f concat -safe 0 -re",
        )

    def test_create_cleans_generated_artifacts_when_config_rejected(self):
        metadata = {"video": {"width": 1280, "height": 720, "fps": 5.0}}
        playlist = (
            self.media_root / ".local_video_loop" / "local_demo" / "loop.ffconcat"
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
                "frigate.api.local_video.prepare_local_video_loop",
                return_value=playlist,
            ),
            patch(
                "frigate.api.local_video.apply_config_set",
                return_value=JSONResponse(
                    status_code=400,
                    content={"success": False, "error": "config_write_failed"},
                ),
            ),
            patch("frigate.api.local_video.cleanup_local_video_loop") as cleanup_loop,
        ):
            with AuthTestClient(self.app) as client:
                response = client.post(
                    "/local_videos/cameras",
                    json={
                        "name": "local_demo",
                        "path": str(self.media_root / "demo.mp4"),
                    },
                )

        self.assertEqual(response.status_code, 400)
        cleanup_loop.assert_called_once_with("local_demo")


if __name__ == "__main__":
    unittest.main()

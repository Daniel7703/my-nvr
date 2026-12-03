"""Tests for local video discovery and path confinement."""

import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.responses import JSONResponse

from frigate.api import local_video


class TestLocalVideoPaths(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.media_root = Path(self.temp_dir.name).resolve()
        self.patcher = patch.object(local_video, "MEDIA_ROOT", self.media_root)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        self.addCleanup(self.temp_dir.cleanup)

    def create_video(self, name: str, content: bytes = b"video") -> Path:
        path = self.media_root / name
        path.write_bytes(content)
        return path

    def test_accepts_first_level_video(self):
        path = self.create_video("front.mp4")

        resolved = local_video.validate_local_video_path(str(path))

        self.assertEqual(resolved, path.resolve())

    def test_rejects_relative_path(self):
        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path("front.mp4")

        self.assertEqual(context.exception.code, "invalid_path")

    def test_rejects_path_traversal(self):
        outside = Path(self.temp_dir.name).parent / "outside.mp4"
        outside.write_bytes(b"video")
        self.addCleanup(outside.unlink)

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(
                str(self.media_root / ".." / outside.name)
            )

        self.assertEqual(context.exception.code, "invalid_path")

    def test_rejects_subdirectory_video(self):
        subdirectory = self.media_root / "clips"
        subdirectory.mkdir()
        path = subdirectory / "front.mp4"
        path.write_bytes(b"video")

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(str(path))

        self.assertEqual(context.exception.code, "outside_media_root")

    def test_rejects_symlink(self):
        target = self.create_video("target.mp4")
        path = self.media_root / "link.mp4"
        path.symlink_to(target)

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(str(path))

        self.assertEqual(context.exception.code, "not_a_file")

    def test_rejects_unsupported_extension(self):
        path = self.media_root / "notes.txt"
        path.write_text("not a video")

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(str(path))

        self.assertEqual(context.exception.code, "unsupported_format")

    def test_rejects_empty_file(self):
        path = self.create_video("empty.mp4", b"")

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(str(path))

        self.assertEqual(context.exception.code, "empty_file")

    def test_rejects_missing_file(self):
        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(str(self.media_root / "missing.mp4"))

        self.assertEqual(context.exception.code, "not_found")

    @unittest.skipIf(os.geteuid() == 0, "root can read mode 000 files")
    def test_rejects_unreadable_file(self):
        path = self.create_video("private.mp4")
        path.chmod(0)
        self.addCleanup(path.chmod, 0o600)

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.validate_local_video_path(str(path))

        self.assertEqual(context.exception.code, "unreadable")

    def test_lists_supported_first_level_files_sorted(self):
        self.create_video("zebra.mp4")
        self.create_video("Alpha.mkv", b"other")
        self.create_video("empty.mp4", b"")
        self.create_video("notes.txt")
        (self.media_root / ".hidden.mp4").write_bytes(b"video")
        (self.media_root / "folder.mp4").mkdir()
        self.create_video("target.mp4")
        (self.media_root / "link.mp4").symlink_to(self.media_root / "target.mp4")

        videos = local_video.list_local_videos()

        self.assertEqual(
            [video["name"] for video in videos],
            ["Alpha.mkv", "target.mp4", "zebra.mp4"],
        )
        self.assertEqual(videos[0]["path"], str(self.media_root / "Alpha.mkv"))
        self.assertEqual(videos[0]["size"], len(b"other"))
        self.assertTrue(videos[0]["modified_at"].endswith("+00:00"))

    def test_list_skips_unreadable_files(self):
        blocked = self.create_video("blocked.mp4")
        self.create_video("open.mp4")
        real_open = open

        def open_for_list(path, *args, **kwargs):
            if Path(path) == blocked:
                raise PermissionError
            return real_open(path, *args, **kwargs)

        with patch("builtins.open", side_effect=open_for_list):
            videos = local_video.list_local_videos()

        self.assertEqual([video["name"] for video in videos], ["open.mp4"])

    def test_list_empty_directory(self):
        self.assertEqual(local_video.list_local_videos(), [])

    def test_probes_video_metadata(self):
        path = self.create_video("front.mp4")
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
                            "avg_frame_rate": "30000/1001",
                            "pix_fmt": "yuv420p",
                        }
                    ],
                    "format": {
                        "format_name": "mov,mp4,m4a,3gp,3g2,mj2",
                        "duration": "12.5",
                        "size": "1024",
                    },
                }
            ),
            stderr=b"",
        )

        with patch.object(local_video, "ffprobe_stream", return_value=probe):
            metadata = local_video.probe_local_video(None, path)

        self.assertEqual(metadata["video"]["codec"], "h264")
        self.assertEqual(metadata["video"]["width"], 1920)
        self.assertEqual(metadata["video"]["height"], 1080)
        self.assertAlmostEqual(metadata["video"]["fps"], 29.97, places=2)
        self.assertEqual(metadata["video"]["duration"], 12.5)
        self.assertEqual(metadata["container"]["format"], "mov,mp4,m4a,3gp,3g2,mj2")
        self.assertEqual(metadata["container"]["size"], 1024)

    def test_probe_failure_returns_error(self):
        path = self.create_video("broken.mp4")

        with patch.object(
            local_video,
            "ffprobe_stream",
            return_value=SimpleNamespace(returncode=1, stdout=b"", stderr=b"bad"),
        ):
            with self.assertRaises(local_video.LocalVideoError) as context:
                local_video.probe_local_video(None, path)

        self.assertEqual(context.exception.code, "probe_failed")

    def test_probe_audio_only_returns_error(self):
        path = self.create_video("audio.mp4")
        probe = SimpleNamespace(
            returncode=0,
            stdout=json.dumps({"streams": [{"codec_type": "audio"}]}),
            stderr=b"",
        )

        with patch.object(local_video, "ffprobe_stream", return_value=probe):
            with self.assertRaises(local_video.LocalVideoError) as context:
                local_video.probe_local_video(None, path)

        self.assertEqual(context.exception.code, "no_video_stream")

    def test_calculates_detect_dimensions_without_upscaling(self):
        cases = {
            (640, 480): (640, 480),
            (1280, 720): (1280, 720),
            (1920, 1080): (1280, 720),
            (3840, 2160): (1280, 720),
            (1080, 1920): (720, 1280),
        }

        for source, expected in cases.items():
            with self.subTest(source=source):
                self.assertEqual(
                    local_video.calculate_detect_dimensions(*source),
                    expected,
                )

    def test_calculates_detect_fps_range(self):
        cases = {
            None: 5,
            0: 5,
            -2: 5,
            float("nan"): 5,
            1: 1,
            7.6: 8,
            15: 10,
            120: 10,
        }

        for source, expected in cases.items():
            with self.subTest(source=source):
                self.assertEqual(local_video.calculate_detect_fps(source), expected)

    def test_builds_looping_camera_and_go2rtc_config(self):
        path = self.create_video("demo.mp4")
        metadata = {
            "video": {
                "codec": "h264",
                "width": 1920,
                "height": 1080,
                "fps": 25.0,
                "duration": 10.0,
            }
        }

        config = local_video.build_camera_config(
            "local_demo",
            path,
            metadata,
            "ffmpeg:/media/frigate/demo.mp4",
            friendly_name="Local Demo",
        )

        camera = config["cameras"]["local_demo"]
        self.assertTrue(camera["enabled"])
        self.assertEqual(camera["friendly_name"], "Local Demo")
        self.assertEqual(
            camera["ffmpeg"]["inputs"],
            [
                {
                    "path": str(path),
                    "input_args": "-stream_loop -1 -re",
                    "roles": ["detect", "record"],
                }
            ],
        )
        self.assertEqual(camera["detect"], {"width": 1280, "height": 720, "fps": 10})
        self.assertEqual(camera["live"]["streams"], {"Stream 1": "local_demo"})
        self.assertEqual(
            config["go2rtc"]["streams"],
            {"local_demo": ["ffmpeg:/media/frigate/demo.mp4"]},
        )

    def test_uses_direct_go2rtc_source_for_safe_name(self):
        path = self.create_video("demo.mp4")

        source = local_video.prepare_go2rtc_source(path)

        self.assertEqual(source.source, f"ffmpeg:{path}")
        self.assertIsNone(source.alias_path)
        self.assertFalse(source.created_alias)

    def test_creates_deterministic_alias_for_unsafe_name(self):
        path = self.create_video("my demo #1.mp4")

        first = local_video.prepare_go2rtc_source(path)
        second = local_video.prepare_go2rtc_source(path)

        self.assertTrue(first.created_alias)
        self.assertFalse(second.created_alias)
        self.assertEqual(first.source, second.source)
        self.assertIsNotNone(first.alias_path)
        self.assertEqual(first.alias_path.resolve(), path.resolve())
        self.assertNotIn(" ", first.source)
        self.assertNotIn("#", first.source)
        self.assertTrue(
            first.alias_path.is_relative_to(
                self.media_root / ".frigate-local-video-links"
            )
        )

    @unittest.skipIf(os.geteuid() == 0, "root can write mode 0555 directories")
    def test_alias_fails_when_media_root_is_read_only(self):
        path = self.create_video("my demo.mp4")
        self.media_root.chmod(0o555)
        self.addCleanup(self.media_root.chmod, 0o755)

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.prepare_go2rtc_source(path)

        self.assertEqual(context.exception.code, "alias_unavailable")

    def test_remove_created_alias_is_idempotent(self):
        path = self.create_video("my demo.mp4")
        source = local_video.prepare_go2rtc_source(path)

        local_video.remove_created_alias(source)
        local_video.remove_created_alias(source)

        self.assertFalse(source.alias_path.exists())

    def test_removes_new_alias_when_config_write_fails(self):
        path = self.create_video("my demo.mp4")
        source = local_video.prepare_go2rtc_source(path)
        request = SimpleNamespace(
            app=SimpleNamespace(
                frigate_config=SimpleNamespace(
                    cameras={},
                    ffmpeg=object(),
                    go2rtc=SimpleNamespace(model_dump=lambda: {"streams": {}}),
                )
            )
        )
        body = local_video.LocalVideoCameraBody(name="local_demo", path=str(path))

        with (
            patch.object(
                local_video,
                "validate_local_video_path",
                return_value=path,
            ),
            patch.object(
                local_video,
                "probe_local_video",
                return_value={"video": {"width": 1280, "height": 720, "fps": 5}},
            ),
            patch.object(
                local_video,
                "prepare_go2rtc_source",
                return_value=source,
            ),
            patch.object(
                local_video,
                "apply_config_set",
                return_value=JSONResponse(
                    status_code=500,
                    content={"success": False, "message": "write failed"},
                ),
            ),
        ):
            response = local_video.create_local_video_camera(request, body)

        self.assertEqual(response.status_code, 500)
        self.assertFalse(source.alias_path.exists())
        self.assertTrue(path.exists())

    def test_keeps_alias_and_source_when_creation_succeeds(self):
        path = self.create_video("my demo.mp4")
        original = path.read_bytes()
        source = local_video.prepare_go2rtc_source(path)
        request = SimpleNamespace(
            app=SimpleNamespace(
                frigate_config=SimpleNamespace(
                    cameras={},
                    ffmpeg=object(),
                    go2rtc=SimpleNamespace(model_dump=lambda: {"streams": {}}),
                )
            )
        )
        body = local_video.LocalVideoCameraBody(name="local_demo", path=str(path))

        with (
            patch.object(
                local_video,
                "validate_local_video_path",
                return_value=path,
            ),
            patch.object(
                local_video,
                "probe_local_video",
                return_value={"video": {"width": 1280, "height": 720, "fps": 5}},
            ),
            patch.object(
                local_video,
                "prepare_go2rtc_source",
                return_value=source,
            ),
            patch.object(
                local_video,
                "apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ),
            patch.object(
                local_video.camera_api,
                "go2rtc_add_stream",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ),
        ):
            response = local_video.create_local_video_camera(request, body)

        self.assertTrue(response["success"])
        self.assertTrue(source.alias_path.exists())
        self.assertTrue(path.exists())
        self.assertEqual(path.read_bytes(), original)

        local_video.remove_created_alias(source)
        self.assertTrue(path.exists())
        self.assertEqual(path.read_bytes(), original)

    def test_probe_invalid_json_returns_error(self):
        path = self.create_video("garbage.mp4")

        with patch.object(
            local_video,
            "ffprobe_stream",
            return_value=SimpleNamespace(returncode=0, stdout=b"not json", stderr=b""),
        ):
            with self.assertRaises(local_video.LocalVideoError) as context:
                local_video.probe_local_video(None, path)

        self.assertEqual(context.exception.code, "probe_failed")


class TestCreateLocalVideoCamera(unittest.TestCase):
    def setUp(self):
        self.path = Path("/media/frigate/demo.mp4")
        self.metadata = {
            "video": {
                "codec": "h264",
                "width": 1920,
                "height": 1080,
                "fps": 25.0,
                "duration": 10.0,
            }
        }
        self.source = local_video.LocalVideoGo2rtcSource(
            "ffmpeg:/media/frigate/demo.mp4",
            None,
            False,
        )
        self.config = SimpleNamespace(
            cameras={},
            ffmpeg=object(),
            go2rtc=SimpleNamespace(model_dump=lambda: {"streams": {}}),
        )
        self.request = SimpleNamespace(app=SimpleNamespace(frigate_config=self.config))

    def body(self, name: str = "local_demo") -> local_video.LocalVideoCameraBody:
        return local_video.LocalVideoCameraBody(
            name=name,
            path=str(self.path),
            friendly_name="Local Demo",
        )

    def test_creates_camera_and_persists_config_with_runtime_add(self):
        with (
            patch.object(
                local_video,
                "validate_local_video_path",
                return_value=self.path,
            ),
            patch.object(
                local_video,
                "probe_local_video",
                return_value=self.metadata,
            ),
            patch.object(
                local_video,
                "prepare_go2rtc_source",
                return_value=self.source,
            ),
            patch.object(
                local_video,
                "apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ) as apply_config,
            patch.object(
                local_video.camera_api,
                "go2rtc_add_stream",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ),
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response["name"], "local_demo")
        self.assertTrue(response["preview_ready"])
        self.assertTrue(response["restart_required"])
        config_body = apply_config.call_args.args[1]
        self.assertEqual(config_body.requires_restart, 1)
        self.assertEqual(
            config_body.update_topic,
            "config/cameras/local_demo/add",
        )
        camera = config_body.config_data["cameras"]["local_demo"]
        self.assertEqual(camera["friendly_name"], "Local Demo")
        self.assertEqual(camera["detect"], {"width": 1280, "height": 720, "fps": 10})

    def test_saves_config_and_warns_when_preview_is_not_ready(self):
        with (
            patch.object(
                local_video,
                "validate_local_video_path",
                return_value=self.path,
            ),
            patch.object(
                local_video,
                "probe_local_video",
                return_value=self.metadata,
            ),
            patch.object(
                local_video,
                "prepare_go2rtc_source",
                return_value=self.source,
            ),
            patch.object(
                local_video,
                "apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ) as apply_config,
            patch.object(
                local_video.camera_api,
                "go2rtc_add_stream",
                return_value=JSONResponse(
                    status_code=503,
                    content={"success": False, "message": "go2rtc unavailable"},
                ),
            ),
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertTrue(response["success"])
        self.assertFalse(response["preview_ready"])
        self.assertTrue(response["restart_required"])
        self.assertIn("live preview is not ready", response["warning"])
        apply_config.assert_called_once()

    def test_saves_config_and_warns_when_preview_raises(self):
        with (
            patch.object(
                local_video,
                "validate_local_video_path",
                return_value=self.path,
            ),
            patch.object(
                local_video,
                "probe_local_video",
                return_value=self.metadata,
            ),
            patch.object(
                local_video,
                "prepare_go2rtc_source",
                return_value=self.source,
            ),
            patch.object(
                local_video,
                "apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ),
            patch.object(
                local_video.camera_api,
                "go2rtc_add_stream",
                side_effect=RuntimeError("go2rtc unavailable"),
            ),
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertTrue(response["success"])
        self.assertFalse(response["preview_ready"])
        self.assertIn("warning", response)

    def test_rejects_duplicate_camera_name(self):
        self.config.cameras = {"local_demo": object()}

        with patch.object(local_video, "apply_config_set") as apply_config:
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response.status_code, 409)
        self.assertEqual(json.loads(response.body)["error"], "camera_exists")
        apply_config.assert_not_called()

    def test_rejects_duplicate_go2rtc_stream_name(self):
        self.config.go2rtc = SimpleNamespace(
            model_dump=lambda: {"streams": {"local_demo": []}}
        )

        with patch.object(local_video, "apply_config_set") as apply_config:
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response.status_code, 409)
        apply_config.assert_not_called()

    def test_probe_failure_does_not_write_config(self):
        with (
            patch.object(
                local_video,
                "validate_local_video_path",
                return_value=self.path,
            ),
            patch.object(
                local_video,
                "probe_local_video",
                side_effect=local_video.LocalVideoError(
                    "probe_failed",
                    "The selected video could not be read.",
                ),
            ),
            patch.object(local_video, "apply_config_set") as apply_config,
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response.status_code, 400)
        apply_config.assert_not_called()

    def test_rejects_invalid_camera_name(self):
        with patch.object(local_video, "apply_config_set") as apply_config:
            response = local_video.create_local_video_camera(
                self.request, self.body(name="bad name")
            )

        self.assertEqual(response.status_code, 400)
        apply_config.assert_not_called()


if __name__ == "__main__":
    unittest.main()

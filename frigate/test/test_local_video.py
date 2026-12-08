"""Tests for local video discovery and path confinement."""

import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.responses import JSONResponse

from frigate.api import local_video
from frigate.config import FrigateConfig
from frigate.util import local_video_loop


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

    def test_probe_returns_audio_metadata(self):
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
                            "avg_frame_rate": "25/1",
                            "pix_fmt": "yuv420p",
                        },
                        {
                            "codec_type": "audio",
                            "codec_name": "aac",
                            "sample_rate": "48000",
                            "channel_layout": "stereo",
                            "channels": 2,
                        },
                    ],
                    "format": {"format_name": "mov,mp4", "duration": "10.0"},
                }
            ),
            stderr=b"",
        )

        with patch.object(local_video, "ffprobe_stream", return_value=probe):
            metadata = local_video.probe_local_video(None, path)

        self.assertEqual(
            metadata["audio"],
            {
                "has_audio": True,
                "codec": "aac",
                "sample_rate": 48000,
                "channel_layout": "stereo",
                "channels": 2,
            },
        )

    def test_probe_returns_explicit_no_audio_state(self):
        path = self.create_video("silent.mp4")
        probe = SimpleNamespace(
            returncode=0,
            stdout=json.dumps(
                {
                    "streams": [
                        {
                            "codec_type": "video",
                            "codec_name": "h264",
                            "width": 640,
                            "height": 480,
                            "avg_frame_rate": "10/1",
                            "pix_fmt": "yuv420p",
                        }
                    ],
                    "format": {"format_name": "matroska", "duration": "5.0"},
                }
            ),
            stderr=b"",
        )

        with patch.object(local_video, "ffprobe_stream", return_value=probe):
            metadata = local_video.probe_local_video(None, path)

        self.assertEqual(
            metadata["audio"],
            {
                "has_audio": False,
                "codec": None,
                "sample_rate": None,
                "channel_layout": None,
                "channels": None,
            },
        )

    def test_builds_looping_camera_config_without_go2rtc(self):
        metadata = {
            "video": {
                "codec": "h264",
                "width": 1920,
                "height": 1080,
                "fps": 25.0,
                "duration": 10.0,
            }
        }
        playlist = Path("/config/.local_video_loop/local_demo/loop.ffconcat")
        config = local_video.build_camera_config(
            "local_demo",
            playlist,
            metadata,
            friendly_name="Local Demo",
        )

        self.assertEqual(set(config), {"cameras"})
        camera = config["cameras"]["local_demo"]
        self.assertTrue(camera["enabled"])
        self.assertEqual(camera["friendly_name"], "Local Demo")
        self.assertEqual(
            camera["ffmpeg"]["inputs"],
            [
                {
                    "path": str(playlist),
                    "input_args": "-f concat -safe 0 -re",
                    "roles": ["detect", "record"],
                }
            ],
        )
        self.assertEqual(camera["detect"], {"width": 1280, "height": 720, "fps": 10})
        self.assertEqual(camera["live"]["streams"], {"Stream 1": "local_demo"})

    def test_config_loads_without_matching_go2rtc_stream(self):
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
        camera_config = local_video.build_camera_config(
            "local_demo",
            path,
            metadata,
        )

        with patch(
            "frigate.detectors.detector_config.load_labels",
            return_value={0: "person"},
        ):
            config = FrigateConfig(
                mqtt={"host": "mqtt"},
                cameras=camera_config["cameras"],
            )

        self.assertIn("local_demo", config.cameras)
        self.assertEqual(
            config.cameras["local_demo"].live.streams,
            {"Stream 1": "local_demo"},
        )
        self.assertNotIn(
            "local_demo",
            config.go2rtc.model_dump().get("streams", {}),
        )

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
        self.config = SimpleNamespace(cameras={}, ffmpeg=object())
        self.request = SimpleNamespace(app=SimpleNamespace(frigate_config=self.config))
        self.playlist = Path("/config/.local_video_loop/local_demo/loop.ffconcat")
        prepare_patcher = patch.object(
            local_video,
            "prepare_local_video_loop",
            return_value=self.playlist,
        )
        self.prepare_loop = prepare_patcher.start()
        self.addCleanup(prepare_patcher.stop)
        cleanup_patcher = patch.object(local_video, "cleanup_local_video_loop")
        self.cleanup_loop = cleanup_patcher.start()
        self.addCleanup(cleanup_patcher.stop)

    def body(self, name: str = "local_demo") -> local_video.LocalVideoCameraBody:
        return local_video.LocalVideoCameraBody(
            name=name,
            path=str(self.path),
            friendly_name="Local Demo",
        )

    def test_creates_camera_and_persists_config_without_go2rtc(self):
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
                "apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ) as apply_config,
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response["name"], "local_demo")
        self.assertNotIn("preview_ready", response)
        self.assertNotIn("warning", response)
        self.assertTrue(response["restart_required"])
        self.assertEqual(response["loop_gap_seconds"], 5)
        self.assertEqual(response["playlist"], str(self.playlist))
        self.cleanup_loop.assert_not_called()
        config_body = apply_config.call_args.args[1]
        self.assertEqual(config_body.requires_restart, 1)
        self.assertEqual(
            config_body.update_topic,
            "config/cameras/local_demo/add",
        )
        self.assertEqual(set(config_body.config_data), {"cameras"})
        self.assertNotIn("go2rtc", config_body.config_data)
        camera = config_body.config_data["cameras"]["local_demo"]
        self.assertEqual(camera["friendly_name"], "Local Demo")
        self.assertEqual(camera["detect"], {"width": 1280, "height": 720, "fps": 10})
        self.assertEqual(camera["ffmpeg"]["inputs"][0]["path"], str(self.playlist))
        self.assertEqual(
            camera["ffmpeg"]["inputs"][0]["input_args"],
            "-f concat -safe 0 -re",
        )

    def test_allows_existing_go2rtc_stream_name(self):
        self.config.go2rtc = SimpleNamespace(
            model_dump=lambda: {
                "streams": {"local_demo": ["ffmpeg:/media/frigate/demo.mp4"]}
            }
        )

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
                "apply_config_set",
                return_value=JSONResponse(status_code=200, content={"success": True}),
            ) as apply_config,
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertTrue(response["success"])
        self.assertNotIn("go2rtc", apply_config.call_args.args[1].config_data)

    def test_config_write_failure_returns_error_without_side_effects(self):
        with tempfile.TemporaryDirectory() as media_root:
            path = Path(media_root) / "demo.mp4"
            path.write_bytes(b"video")
            body = local_video.LocalVideoCameraBody(
                name="local_demo",
                path=str(path),
            )

            with (
                patch.object(
                    local_video,
                    "validate_local_video_path",
                    return_value=path,
                ),
                patch.object(
                    local_video,
                    "probe_local_video",
                    return_value=self.metadata,
                ),
                patch.object(
                    local_video,
                    "apply_config_set",
                    side_effect=RuntimeError("write failed"),
                ),
            ):
                response = local_video.create_local_video_camera(self.request, body)

            self.assertEqual(response.status_code, 500)
            self.assertEqual(
                json.loads(response.body)["error"],
                "config_write_failed",
            )
            self.cleanup_loop.assert_called_once_with("local_demo")
            self.assertTrue(path.exists())
            self.assertEqual(path.read_bytes(), b"video")

    def test_loop_preparation_failure_does_not_write_config(self):
        self.prepare_loop.side_effect = local_video.LocalVideoError(
            "gap_generation_failed",
            "The 5 second loop gap could not be generated for this video.",
        )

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
            patch.object(local_video, "apply_config_set") as apply_config,
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            json.loads(response.body)["error"],
            "gap_generation_failed",
        )
        apply_config.assert_not_called()
        self.cleanup_loop.assert_not_called()

    def test_config_rejection_cleans_generated_artifacts(self):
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
                "apply_config_set",
                return_value=JSONResponse(
                    status_code=400,
                    content={"success": False, "message": "bad config"},
                ),
            ),
        ):
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response.status_code, 400)
        self.cleanup_loop.assert_called_once_with("local_demo")

    def test_rejects_duplicate_camera_name(self):
        self.config.cameras = {"local_demo": object()}

        with patch.object(local_video, "apply_config_set") as apply_config:
            response = local_video.create_local_video_camera(self.request, self.body())

        self.assertEqual(response.status_code, 409)
        self.assertEqual(json.loads(response.body)["error"], "camera_exists")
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


class TestLocalVideoLoopArtifacts(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.root = Path(self.temp_dir.name)
        self.loop_root = self.root / "loops"
        self.loop_root.mkdir()
        root_patcher = patch.object(
            local_video, "LOCAL_VIDEO_LOOP_ROOT", self.loop_root
        )
        root_patcher.start()
        self.addCleanup(root_patcher.stop)
        self.ffmpeg = SimpleNamespace(ffmpeg_path="ffmpeg")

    def metadata(self, has_audio: bool = False) -> dict:
        return {
            "video": {
                "codec": "h264",
                "width": 640,
                "height": 480,
                "fps": 10.0,
                "duration": 2.0,
                "pixel_format": "yuv420p",
            },
            "audio": {
                "has_audio": has_audio,
                "codec": "aac" if has_audio else None,
                "sample_rate": 48000 if has_audio else None,
                "channel_layout": "stereo" if has_audio else None,
                "channels": 2 if has_audio else None,
            },
        }

    def test_concat_quote_escapes_special_characters(self):
        quoted = local_video._concat_quote("/media/frigate/a b's.mp4")

        self.assertEqual(quoted, r"'/media/frigate/a b'\''s.mp4'")
        self.assertEqual(
            local_video._concat_quote("/media/frigate/'quoted'.mkv"),
            r"'/media/frigate/'\''quoted'\''.mkv'",
        )

    def test_playlist_rejects_line_breaks(self):
        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video._concat_quote("/media/frigate/bad\nname.mp4")

        self.assertEqual(context.exception.code, "invalid_path")

    def test_playlist_repeats_source_and_gap(self):
        destination = self.root / "loop.ffconcat"
        source = Path("/media/frigate/source's video.mp4")
        gap = self.loop_root / "cam" / "gap.mkv"

        local_video._write_loop_playlist(destination, source, gap, 2)

        expected = (
            "ffconcat version 1.0\n"
            + (
                r"file '/media/frigate/source'\''s video.mp4'"
                "\n"
                f"file '{gap}'\n"
            )
            * 2
        )
        self.assertEqual(destination.read_text(encoding="utf-8"), expected)

    def test_build_gap_command_without_audio(self):
        destination = self.root / "gap.mkv"
        command = local_video._build_gap_command(
            self.ffmpeg, self.metadata(), destination, "libx264"
        )

        self.assertIn("color=c=black:s=640x480:r=10.0:d=5", command)
        self.assertIn("-c:v", command)
        self.assertIn("libx264", command)
        self.assertIn("-an", command)
        self.assertNotIn("anullsrc", " ".join(command))

    def test_build_gap_command_with_silent_audio(self):
        destination = self.root / "gap.mkv"
        command = local_video._build_gap_command(
            self.ffmpeg, self.metadata(has_audio=True), destination, "libx264"
        )

        self.assertIn("anullsrc=channel_layout=stereo:sample_rate=48000", command)
        self.assertIn("-c:a", command)
        self.assertIn("aac", command)
        self.assertIn("-shortest", command)

    def test_generate_gap_rejects_unsupported_video_codec(self):
        metadata = self.metadata()
        metadata["video"]["codec"] = "unknown_codec"

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.generate_gap_media(self.ffmpeg, metadata, self.root / "gap.mkv")

        self.assertEqual(context.exception.code, "unsupported_video_codec")

    def test_generate_gap_rejects_unsupported_audio_codec(self):
        metadata = self.metadata(has_audio=True)
        metadata["audio"]["codec"] = "unknown_audio"

        with self.assertRaises(local_video.LocalVideoError) as context:
            local_video.generate_gap_media(self.ffmpeg, metadata, self.root / "gap.mkv")

        self.assertEqual(context.exception.code, "unsupported_audio_codec")

    def test_prepare_loop_creates_artifacts_without_touching_source(self):
        source = self.root / "source.mp4"
        source.write_bytes(b"source-bytes")

        def fake_generate(ffmpeg, metadata, destination):
            destination.write_bytes(b"gap-bytes")
            return destination

        metadata = self.metadata()
        metadata["video"]["duration"] = 60.0

        with patch.object(local_video, "generate_gap_media", side_effect=fake_generate):
            playlist = local_video.prepare_local_video_loop(
                self.ffmpeg, "front_door", source, metadata
            )

        self.assertEqual(playlist, self.loop_root / "front_door" / "loop.ffconcat")
        self.assertTrue(playlist.exists())
        self.assertTrue((self.loop_root / "front_door" / "gap.mkv").exists())
        contents = playlist.read_text(encoding="utf-8")
        self.assertIn(str(source), contents)
        self.assertEqual(
            contents.count("file "),
            local_video_loop.calculate_loop_repetitions(60.0) * 2,
        )
        self.assertEqual(source.read_bytes(), b"source-bytes")

    def test_prepare_loop_failure_removes_partial_artifacts(self):
        source = self.root / "source.mp4"
        source.write_bytes(b"source-bytes")

        with patch.object(
            local_video,
            "generate_gap_media",
            side_effect=local_video.LocalVideoError("gap_generation_failed", "failed"),
        ):
            with self.assertRaises(local_video.LocalVideoError):
                local_video.prepare_local_video_loop(
                    self.ffmpeg, "front_door", source, self.metadata()
                )

        self.assertFalse((self.loop_root / "front_door").exists())
        self.assertEqual([entry.name for entry in self.loop_root.iterdir()], [])
        self.assertEqual(source.read_bytes(), b"source-bytes")

    def test_cleanup_removes_only_managed_directories(self):
        managed = self.loop_root / "front_door"
        managed.mkdir()
        (managed / "loop.ffconcat").write_text("ffconcat version 1.0\n")
        other = self.loop_root / "back_yard"
        other.mkdir()

        local_video.cleanup_local_video_loop("front_door")

        self.assertFalse(managed.exists())
        self.assertTrue(other.exists())

    def test_cleanup_path_ignores_unmanaged_paths(self):
        source = self.root / "source.mp4"
        source.write_bytes(b"source")

        self.assertFalse(local_video.cleanup_local_video_loop_path(source))
        self.assertTrue(source.exists())

        managed = self.loop_root / "front_door"
        managed.mkdir()
        playlist = managed / "loop.ffconcat"
        playlist.write_text("ffconcat version 1.0\n")

        self.assertTrue(local_video.cleanup_local_video_loop_path(playlist))
        self.assertFalse(managed.exists())

    def test_rejects_traversal_camera_name(self):
        source = self.root / "source.mp4"
        source.write_bytes(b"source")

        with self.assertRaises(local_video.LocalVideoError):
            local_video.prepare_local_video_loop(
                self.ffmpeg, "../escape", source, self.metadata()
            )


class TestLocalVideoLoopIntegration(unittest.TestCase):
    def setUp(self):
        self.ffmpeg_path = shutil.which("ffmpeg")
        self.ffprobe_path = shutil.which("ffprobe")

        if not self.ffmpeg_path or not self.ffprobe_path:
            self.skipTest("ffmpeg and ffprobe are required")

        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.root = Path(self.temp_dir.name)
        self.loop_root = self.root / "loops"
        self.loop_root.mkdir()
        root_patcher = patch.object(
            local_video, "LOCAL_VIDEO_LOOP_ROOT", self.loop_root
        )
        root_patcher.start()
        self.addCleanup(root_patcher.stop)
        self.ffmpeg = SimpleNamespace(
            ffmpeg_path=self.ffmpeg_path, ffprobe_path=self.ffprobe_path
        )

    def make_source(self, name: str, with_audio: bool) -> Path:
        source = self.root / name
        command = [
            self.ffmpeg_path,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=160x120:r=10:d=1",
        ]

        if with_audio:
            command += [
                "-f",
                "lavfi",
                "-i",
                "anullsrc=channel_layout=stereo:sample_rate=44100",
                "-c:a",
                "aac",
                "-t",
                "1",
            ]

        command += ["-c:v", "libx264", "-pix_fmt", "yuv420p", str(source)]
        result = __import__("subprocess").run(command, capture_output=True)

        if result.returncode != 0:
            self.skipTest(f"ffmpeg cannot create fixture: {result.stderr[:200]}")

        return source

    def verify_loop(self, with_audio: bool) -> None:
        source = self.make_source(
            "source-audio.mp4" if with_audio else "source-silent.mp4",
            with_audio,
        )
        metadata = local_video.probe_local_video(self.ffmpeg, source)
        self.assertEqual(metadata["audio"]["has_audio"], with_audio)
        original = source.read_bytes()

        playlist = local_video.prepare_local_video_loop(
            self.ffmpeg, "front_door", source, metadata
        )

        gap_path = playlist.parent / "gap.mkv"
        self.assertTrue(gap_path.exists())
        gap_metadata = local_video.probe_local_video(self.ffmpeg, gap_path)
        self.assertEqual(gap_metadata["video"]["codec"], "h264")
        self.assertAlmostEqual(gap_metadata["video"]["duration"], 5.0, delta=0.6)
        self.assertEqual(gap_metadata["audio"]["has_audio"], with_audio)

        if with_audio:
            self.assertEqual(gap_metadata["audio"]["codec"], "aac")

        self.assertEqual(source.read_bytes(), original)

    def test_prepares_gap_for_silent_source(self):
        self.verify_loop(with_audio=False)

    def test_prepares_gap_for_source_with_audio(self):
        self.verify_loop(with_audio=True)


if __name__ == "__main__":
    unittest.main()

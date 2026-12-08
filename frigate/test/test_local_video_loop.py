"""Tests for local video loop playlist utilities."""

import math
import tempfile
import unittest
from pathlib import Path

from frigate.util import local_video_loop


class TestLocalVideoLoop(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.addCleanup(self.temp_dir.cleanup)

    def test_input_args_do_not_use_stream_loop(self):
        self.assertEqual(
            local_video_loop.LOCAL_VIDEO_LOOP_INPUT_ARGS,
            "-f concat -safe 0 -re",
        )
        self.assertNotIn("-stream_loop", local_video_loop.LOCAL_VIDEO_LOOP_INPUT_ARGS)

    def test_calculates_repetitions_from_duration(self):
        self.assertEqual(
            local_video_loop.calculate_loop_repetitions(10),
            math.ceil(
                local_video_loop.LOCAL_VIDEO_LOOP_TARGET_SECONDS
                / (10 + local_video_loop.LOCAL_VIDEO_GAP_SECONDS)
            ),
        )
        self.assertEqual(
            local_video_loop.calculate_loop_repetitions(1),
            local_video_loop.LOCAL_VIDEO_LOOP_MAX_REPETITIONS,
        )

    def test_unknown_duration_uses_migration_fallback(self):
        for duration in (None, 0, -1, "invalid"):
            with self.subTest(duration=duration):
                self.assertEqual(
                    local_video_loop.calculate_loop_repetitions(duration),
                    local_video_loop.LOCAL_VIDEO_LOOP_MIGRATION_REPETITIONS,
                )

    def test_write_loop_playlist_repeats_source_and_gap(self):
        destination = self.root / "loop.ffconcat"
        source = Path("/media/frigate/source's video.mp4")
        gap = self.root / "gap.mkv"

        local_video_loop.write_loop_playlist(destination, source, gap, 3)

        expected = (
            "ffconcat version 1.0\n"
            + (
                r"file '/media/frigate/source'\''s video.mp4'"
                "\n"
                f"file '{gap}'\n"
            )
            * 3
        )
        self.assertEqual(destination.read_text(encoding="utf-8"), expected)

    def test_expand_standard_playlist_is_idempotent(self):
        playlist = self.root / "loop.ffconcat"
        playlist.write_text(
            "ffconcat version 1.0\n"
            "file '/media/frigate/source.mp4'\n"
            "file '/config/.local_video_loop/cam/gap.mkv'\n",
            encoding="utf-8",
        )

        self.assertTrue(local_video_loop.expand_standard_playlist(playlist, 4))
        self.assertEqual(playlist.read_text(encoding="utf-8").count("file "), 8)
        self.assertFalse(local_video_loop.expand_standard_playlist(playlist, 4))
        self.assertEqual(playlist.read_text(encoding="utf-8").count("file "), 8)

    def test_expand_rejects_nonstandard_playlist(self):
        for content in (
            "",
            "ffconcat version 1.0\n",
            "ffconcat version 1.0\nfile 'one.mp4'\n",
            "ffconcat version 1.0\nfile 'one.mp4'\nfile 'two.mp4'\n# comment\n",
        ):
            with self.subTest(content=content):
                playlist = self.root / "loop.ffconcat"
                playlist.write_text(content, encoding="utf-8")

                self.assertFalse(local_video_loop.expand_standard_playlist(playlist, 2))
                self.assertEqual(playlist.read_text(encoding="utf-8"), content)

    def test_managed_loop_path_returns_camera(self):
        loop_root = self.root / ".local_video_loop"
        playlist = loop_root / "front_door" / "loop.ffconcat"
        playlist.parent.mkdir(parents=True)
        playlist.write_text("ffconcat version 1.0\n", encoding="utf-8")

        self.assertTrue(local_video_loop.is_managed_loop_path(playlist, loop_root))
        self.assertEqual(
            local_video_loop.managed_loop_camera(playlist, loop_root),
            "front_door",
        )
        self.assertFalse(
            local_video_loop.is_managed_loop_path(loop_root / "other.mp4", loop_root)
        )
        self.assertFalse(
            local_video_loop.is_managed_loop_path(
                self.root / "front_door" / "loop.ffconcat", loop_root
            )
        )

    def test_quote_rejects_line_breaks(self):
        with self.assertRaises(ValueError):
            local_video_loop.quote_concat_path("/media/frigate/bad\nname.mp4")

    def test_remove_stream_loop_arg(self):
        self.assertEqual(
            local_video_loop.remove_stream_loop_arg(
                "-f concat -safe 0 -stream_loop -1 -re"
            ),
            "-f concat -safe 0 -re",
        )
        self.assertEqual(
            local_video_loop.remove_stream_loop_arg("-f concat -safe 0 -re"),
            "-f concat -safe 0 -re",
        )
        self.assertTrue(
            local_video_loop.has_stream_loop_arg("-f concat -stream_loop -1 -re")
        )
        self.assertFalse(local_video_loop.has_stream_loop_arg("-f concat -safe 0 -re"))

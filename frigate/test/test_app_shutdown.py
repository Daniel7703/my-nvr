"""Tests for the application shutdown path."""

import unittest
from unittest.mock import MagicMock, patch

from frigate.app import UVICORN_GRACEFUL_SHUTDOWN_SECONDS, FrigateApp


class TestUvicornShutdown(unittest.TestCase):
    def test_graceful_shutdown_timeout_is_bounded(self) -> None:
        """A live stream must not block shutdown forever."""
        app = MagicMock()

        with (
            patch("frigate.app.set_file_limit"),
            patch("frigate.app.cleanup_replay_cameras"),
            patch("frigate.app.reap_stale_exports"),
            patch("frigate.app.create_fastapi_app"),
            patch("frigate.app.uvicorn") as uvicorn,
        ):
            FrigateApp.start(app)

        uvicorn.run.assert_called_once()
        timeout = uvicorn.run.call_args.kwargs["timeout_graceful_shutdown"]
        self.assertEqual(timeout, UVICORN_GRACEFUL_SHUTDOWN_SECONDS)
        self.assertGreater(timeout, 0)

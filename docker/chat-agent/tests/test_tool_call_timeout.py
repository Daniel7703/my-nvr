"""Tests for the bound every MCP tool call of a run carries."""

import asyncio
import unittest
from typing import Any

from chat_harness import agents as a
from openjiuwen.core.foundation.tool.mcp.client.streamable_http_client import (
    StreamableHttpClient,
)


class FakeClient:
    """An MCP client that records how it was reconnected."""

    def __init__(self) -> None:
        self.reconnects: list[float] = []
        self.disconnects: list[float] = []
        self.connects: list[float] = []

    async def reconnect(self, *, timeout: float = -1) -> bool:
        self.reconnects.append(timeout)
        return True

    async def disconnect(self, *, timeout: float = -1) -> bool:
        self.disconnects.append(timeout)
        return True

    async def connect(self, *, timeout: float = -1) -> bool:
        self.connects.append(timeout)
        return True


class FakeClientWithoutReconnect:
    """An MCP client that only offers the two halves of a reconnect."""

    def __init__(self) -> None:
        self.disconnects: list[float] = []
        self.connects: list[float] = []

    async def disconnect(self, *, timeout: float = -1) -> bool:
        self.disconnects.append(timeout)
        return True

    async def connect(self, *, timeout: float = -1) -> bool:
        self.connects.append(timeout)
        return True


class TestBoundToolCalls(unittest.TestCase):
    """A tool call that cannot answer must not stall the run."""

    def setUp(self) -> None:
        self.original = StreamableHttpClient.call_tool
        self.addCleanup(self._restore)
        StreamableHttpClient._frigate_bounded = False
        self.calls: list[dict[str, Any]] = []

    def _restore(self) -> None:
        StreamableHttpClient.call_tool = self.original
        StreamableHttpClient._frigate_bounded = False

    def _install(self, outcomes: list[Any]) -> None:
        """Install the bound over a call that answers with the given outcomes."""
        calls = self.calls

        async def call_tool(client: Any, *args: Any, **kwargs: Any) -> Any:
            calls.append(kwargs)
            outcome = outcomes[min(len(calls), len(outcomes)) - 1]

            if isinstance(outcome, BaseException):
                raise outcome

            return outcome

        StreamableHttpClient.call_tool = call_tool
        self.assertTrue(a.bound_tool_calls(timeout=1.0))

    def _call(self, client: Any, **kwargs: Any) -> Any:
        return asyncio.run(
            StreamableHttpClient.call_tool(
                client,
                tool_name="set_camera_state",
                arguments={"camera": "front"},
                **kwargs,
            )
        )

    def test_a_tool_call_gets_the_default_timeout(self) -> None:
        self._install([{"success": True}])

        self.assertEqual(self._call(FakeClient()), {"success": True})
        self.assertEqual([call["timeout"] for call in self.calls], [1.0])

    def test_an_explicit_timeout_is_kept(self) -> None:
        self._install([{"success": True}])

        self._call(FakeClient(), timeout=42.0)

        self.assertEqual([call["timeout"] for call in self.calls], [42.0])

    def test_a_timeout_reconnects_once_and_retries(self) -> None:
        self._install([TimeoutError(), {"success": True}])
        client = FakeClient()

        self.assertEqual(self._call(client), {"success": True})
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(client.reconnects, [a.RECONNECT_TIMEOUT])

    def test_an_asyncio_timeout_is_a_timeout(self) -> None:
        # The framework raises asyncio.TimeoutError, which Python 3.11 made an
        # alias of the builtin, so the single except clause covers both.
        self.assertIs(asyncio.TimeoutError, TimeoutError)

    def test_a_second_timeout_is_raised(self) -> None:
        self._install([TimeoutError()])
        client = FakeClient()

        with self.assertRaises(TimeoutError):
            self._call(client)

        self.assertEqual(len(self.calls), 2)
        self.assertEqual(client.reconnects, [a.RECONNECT_TIMEOUT])

    def test_a_client_without_reconnect_falls_back_to_connect(self) -> None:
        self._install([TimeoutError(), {"success": True}])
        client = FakeClientWithoutReconnect()

        self.assertEqual(self._call(client), {"success": True})
        self.assertEqual(client.disconnects, [a.RECONNECT_TIMEOUT])
        self.assertEqual(client.connects, [a.RECONNECT_TIMEOUT])

    def test_a_reconnect_that_fails_is_reported(self) -> None:
        self._install([TimeoutError()])

        class FailingClient(FakeClient):
            async def reconnect(self, *, timeout: float = -1) -> bool:
                raise RuntimeError("the endpoint is gone")

        with self.assertRaises(RuntimeError):
            self._call(FailingClient())

        self.assertEqual(len(self.calls), 1)

    def test_the_bound_is_installed_once(self) -> None:
        self._install([{"success": True}])
        installed = StreamableHttpClient.call_tool

        self.assertTrue(a.bound_tool_calls(timeout=1.0))
        self.assertIs(StreamableHttpClient.call_tool, installed)

    def test_the_default_timeout_leaves_room_for_the_client_read_timeout(self) -> None:
        # Frigate stops reading the event stream after 30 seconds of silence,
        # so a tool call has to fail well before that.
        self.assertGreater(a.TOOL_CALL_TIMEOUT, 0)
        self.assertLess(a.TOOL_CALL_TIMEOUT, 30)
        self.assertLess(a.RECONNECT_TIMEOUT, 30)


if __name__ == "__main__":
    unittest.main()

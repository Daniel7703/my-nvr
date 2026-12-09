"""Tests for the tools a run has to pause on for an approval."""

import unittest

from chat_harness import contract as c
from chat_harness.agents import MCP_TOOL_PREFIX
from chat_harness.driver import _write_tool_names


class TestWriteToolNames(unittest.TestCase):
    """The approval rail only pauses on the tools that still need a decision."""

    def test_read_only_tools_never_pause(self) -> None:
        names = _write_tool_names({"recall_memory": True, "list_events": True}, "full")

        self.assertEqual(names, set())

    def test_write_tools_pause(self) -> None:
        names = _write_tool_names({"create_export": False}, "full")

        self.assertEqual(names, {f"{MCP_TOOL_PREFIX}create_export"})

    def test_silent_tool_is_a_write_tool_in_full_mode(self) -> None:
        names = _write_tool_names({"mystery_tool": None}, "full")

        self.assertEqual(names, {f"{MCP_TOOL_PREFIX}mystery_tool"})

    def test_silent_tool_is_not_a_write_tool_in_readonly_mode(self) -> None:
        names = _write_tool_names({"mystery_tool": None}, "readonly")

        self.assertEqual(names, set())

    def test_always_allowed_tool_does_not_pause(self) -> None:
        names = _write_tool_names(
            {"create_export": False, "set_camera_state": False},
            "full",
            ["create_export"],
        )

        self.assertEqual(names, {f"{MCP_TOOL_PREFIX}set_camera_state"})

    def test_always_allowed_tool_does_not_hide_a_silent_tool(self) -> None:
        names = _write_tool_names({"mystery_tool": None}, "full", ["other_tool"])

        self.assertEqual(names, {f"{MCP_TOOL_PREFIX}mystery_tool"})

    def test_no_auto_approve_list_is_the_same_as_an_empty_one(self) -> None:
        self.assertEqual(
            _write_tool_names({"create_export": False}, "full"),
            _write_tool_names({"create_export": False}, "full", None),
        )


class TestCreateRunRequest(unittest.TestCase):
    """A run request carries the tools the operator always allows."""

    def test_auto_approve_defaults_to_nothing(self) -> None:
        request = c.CreateRunRequest(run_id="run-1", conversation_id="conv-1")

        self.assertEqual(request.auto_approve, [])

    def test_auto_approve_is_kept(self) -> None:
        request = c.CreateRunRequest(
            run_id="run-1",
            conversation_id="conv-1",
            auto_approve=["create_export"],
        )

        self.assertEqual(request.auto_approve, ["create_export"])


if __name__ == "__main__":
    unittest.main()

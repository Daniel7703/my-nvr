"""Tests for the four prebuilt agent instances behind the gateway.

The instances are built once for the whole process by `tests.support`, because
building them registers a process wide system operation and touches the process
wide runner. What the instances look like is recorded while they are alive and
asserted afterwards.
"""

import asyncio
import unittest
from types import SimpleNamespace

from chat_harness import agents as a
from chat_harness import contract as c
from chat_harness import frames as f

from tests import support

EXPECTED_KEYS = sorted(
    f"{agent_type}:{mode}"
    for agent_type in c.AGENT_TYPES
    for mode in c.PERMISSION_MODES
)


def setUpModule() -> None:
    """Build the four instances once for every test in this module."""
    support.seen()


class TestPrebuiltInstances(unittest.TestCase):
    """One instance per agent type and permission mode is prebuilt."""

    def test_four_instances_are_built(self) -> None:
        self.assertEqual(support.seen()["keys"], EXPECTED_KEYS)
        self.assertEqual(len(EXPECTED_KEYS), 4)

    def test_every_instance_has_its_own_approval_rail_and_lock(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                self.assertEqual(seen["approval"], "ApprovalRail")
                self.assertEqual(seen["lock"], "Lock")
                self.assertTrue(seen["lock_free"])
                self.assertIsNone(seen["attached"])

    def test_react_and_deep_agents_are_the_framework_agents(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                if key.startswith("react"):
                    self.assertEqual(seen["agent"], "ReActAgent")
                else:
                    self.assertNotEqual(seen["agent"], "ReActAgent")

    def test_the_card_id_never_changes(self) -> None:
        # the card id is part of every checkpoint key, so a paused run only
        # resumes after a restart when it stays the same
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                self.assertEqual(seen["card_id"], a.AGENT_CARD_ID)

    def test_the_model_sees_frigate_tools_under_the_mcp_prefix(self) -> None:
        self.assertEqual(a.MCP_TOOL_PREFIX, "mcp_frigate_")
        self.assertEqual(a.MCP_TOOL_PREFIX, f"mcp_{f.DEFAULT_SERVER_NAME}_")

    def test_the_run_instructions_are_a_named_prompt_section(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                self.assertIn(a.SYSTEM_PROMPT_SECTION, seen["with_prompt"])
                self.assertNotIn(a.SYSTEM_PROMPT_SECTION, seen["without_prompt"])


class TestApprovalRail(unittest.TestCase):
    """The rail pauses the write tool calls of the run that holds it."""

    def setUp(self) -> None:
        self.rail = a.ApprovalRail()

    def _ctx(self, tool_name: str) -> SimpleNamespace:
        return SimpleNamespace(inputs=SimpleNamespace(tool_name=tool_name))

    def _call(self, call_id: str = "call-1", arguments=None) -> SimpleNamespace:
        return SimpleNamespace(id=call_id, arguments=arguments or {"camera": "front"})

    def test_set_tools_replaces_the_names_the_rail_pauses_on(self) -> None:
        self.rail.set_tools({f"{a.MCP_TOOL_PREFIX}create_export"})

        self.assertEqual(self.rail._tool_names, {f"{a.MCP_TOOL_PREFIX}create_export"})

        self.rail.set_tools(set())

        self.assertEqual(self.rail._tool_names, set())

    def test_first_round_asks_the_operator(self) -> None:
        result = asyncio.run(
            self.rail.resolve_interrupt(
                self._ctx(f"{a.MCP_TOOL_PREFIX}set_camera_state"),
                self._call(),
                None,
            )
        )

        request = result.request
        self.assertEqual(request.tool_name, f"{a.MCP_TOOL_PREFIX}set_camera_state")
        self.assertEqual(request.tool_call_id, "call-1")
        self.assertEqual(request.tool_args, {"camera": "front"})
        self.assertEqual(request.auto_confirm_key, request.tool_name)
        self.assertEqual(request.metadata, {"gateway": "frigate"})
        self.assertEqual(
            [option["id"] for option in request.ui_options], ["allow", "deny"]
        )

    def test_a_json_string_argument_is_passed_on_as_it_arrived(self) -> None:
        result = asyncio.run(
            self.rail.resolve_interrupt(
                self._ctx(f"{a.MCP_TOOL_PREFIX}set_camera_state"),
                self._call(arguments='{"camera": "front", "value": "OFF"}'),
                None,
            )
        )

        self.assertEqual(
            result.request.tool_args, '{"camera": "front", "value": "OFF"}'
        )

    def test_arguments_come_from_the_inputs_when_the_call_has_none(self) -> None:
        ctx = SimpleNamespace(
            inputs=SimpleNamespace(
                tool_name=f"{a.MCP_TOOL_PREFIX}set_camera_state",
                tool_args='{"camera": "front"}',
            )
        )

        result = asyncio.run(
            self.rail.resolve_interrupt(ctx, SimpleNamespace(id="call-1"), None)
        )

        self.assertEqual(result.request.tool_call_id, "call-1")
        self.assertEqual(result.request.tool_args, '{"camera": "front"}')

    def test_a_call_without_arguments_anywhere_asks_without_them(self) -> None:
        result = asyncio.run(
            self.rail.resolve_interrupt(
                self._ctx("set_camera_state"), SimpleNamespace(id="call-1"), None
            )
        )

        self.assertIsNone(result.request.tool_args)

    def test_an_approval_continues_the_call(self) -> None:
        result = asyncio.run(
            self.rail.resolve_interrupt(
                self._ctx("set_camera_state"),
                self._call(),
                {"approved": True},
            )
        )

        self.assertEqual(type(result).__name__, "ApproveResult")
        self.assertIsNone(result.new_args)

    def test_a_denial_tells_the_model_why(self) -> None:
        result = asyncio.run(
            self.rail.resolve_interrupt(
                self._ctx("set_camera_state"),
                self._call(),
                {"approved": False, "feedback": "not during the night"},
            )
        )

        self.assertEqual(type(result).__name__, "RejectResult")
        self.assertIn("denied the call to set_camera_state", result.tool_result)
        self.assertIn("not during the night", result.tool_result)

    def test_an_answer_that_is_not_a_mapping_denies(self) -> None:
        result = asyncio.run(
            self.rail.resolve_interrupt(
                self._ctx("set_camera_state"), self._call(), "yes please"
            )
        )

        self.assertEqual(type(result).__name__, "RejectResult")


class TestTaskIterationRail(unittest.TestCase):
    """The rail reports the boundaries of a task loop iteration."""

    class _Session:
        def __init__(self) -> None:
            self.frames = []

        async def write_stream(self, frame) -> None:
            self.frames.append(frame)

    def _ctx(self, session, **inputs) -> SimpleNamespace:
        return SimpleNamespace(session=session, inputs=SimpleNamespace(**inputs))

    def test_a_boundary_becomes_a_contract_frame(self) -> None:
        session = self._Session()
        rail = a.TaskIterationRail()

        asyncio.run(
            rail.before_task_iteration(
                self._ctx(session, iteration=2, query="check the cameras")
            )
        )

        self.assertEqual(len(session.frames), 1)
        frame = session.frames[0]
        self.assertEqual(frame.type, f.TASK_ITERATION)
        # a frame without an index is dropped by the framework
        self.assertEqual(frame.index, 0)
        self.assertEqual(
            frame.payload,
            {
                "phase": "before",
                "iteration": 2,
                "query": "check the cameras",
                "result": None,
            },
        )

    def test_the_end_of_an_iteration_is_reported_too(self) -> None:
        session = self._Session()
        rail = a.TaskIterationRail()

        asyncio.run(
            rail.after_task_iteration(self._ctx(session, iteration=1, result="done"))
        )

        self.assertEqual(session.frames[0].payload["phase"], "after")
        self.assertEqual(session.frames[0].payload["result"], "done")

    def test_a_context_without_a_session_stays_quiet(self) -> None:
        rail = a.TaskIterationRail()

        asyncio.run(
            rail.before_task_iteration(self._ctx(None, iteration=1, query="look"))
        )


if __name__ == "__main__":
    unittest.main()

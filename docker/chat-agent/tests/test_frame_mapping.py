"""Tests for the mapping from agent framework frames to contract events."""

import json
import unittest

from chat_harness import contract as c
from chat_harness import frames as f


def frame(kind: str, **payload) -> dict:
    """Return a frame in the shape the framework streams it."""
    return {"type": kind, "payload": payload}


class OutputSchema:
    """A frame object with attributes instead of keys."""

    def __init__(self, kind: str, payload) -> None:
        self.type = kind
        self.payload = payload


class InteractionOutput:
    """An interaction payload that only exposes itself through model_dump."""

    def __init__(self, call_id: str, value) -> None:
        self._data = {"id": call_id, "value": value}

    def model_dump(self) -> dict:
        return dict(self._data)


def types(events: list[dict]) -> list[str]:
    return [event["type"] for event in events]


def only(events: list[dict], kind: str) -> list[dict]:
    return [event for event in events if event["type"] == kind]


def text_of(events: list[dict], block_id: str) -> str:
    return "".join(
        event["delta"]
        for event in events
        if event["type"] == c.BLOCK_DELTA and event["block_id"] == block_id
    )


class TestToolNames(unittest.TestCase):
    def test_frigate_prefix_is_stripped(self):
        self.assertEqual(f.normalize_tool_name("mcp_frigate_get_recap"), "get_recap")

    def test_other_server_prefix_drops_the_server_segment(self):
        self.assertEqual(f.normalize_tool_name("mcp_other_search"), "search")

    def test_bare_name_is_unchanged(self):
        self.assertEqual(f.normalize_tool_name("todo_create"), "todo_create")

    def test_memory_tools_map_to_memory_blocks(self):
        for name in ("recall_memory", "save_memory", "delete_memory"):
            with self.subTest(name=name):
                self.assertEqual(f.tool_block_kind(f"mcp_frigate_{name}"), "memory")

    def test_skill_tools_map_to_skill_blocks(self):
        for name in ("skill_tool", "list_skill"):
            with self.subTest(name=name):
                self.assertEqual(f.tool_block_kind(name), "skill")

    def test_todo_tools_map_to_plan_blocks(self):
        for name in ("todo_create", "todo_list", "todo_get", "todo_modify"):
            with self.subTest(name=name):
                self.assertEqual(f.tool_block_kind(name), "plan")

        self.assertEqual(f.tool_block_title("todo_create"), "Plan")
        self.assertEqual(f.tool_block_title("todo_modify"), "Plan update")
        self.assertEqual(f.tool_block_title("todo_list"), "Plan review")
        self.assertEqual(f.tool_block_title("todo_get"), "Plan review")

    def test_other_tools_map_to_tool_blocks(self):
        self.assertEqual(f.tool_block_kind("mcp_frigate_get_recap"), "tool")
        self.assertEqual(f.tool_block_title("mcp_frigate_get_recap"), "get_recap")


class TestReasoningAndAnswer(unittest.TestCase):
    def setUp(self) -> None:
        self.mapper = f.FrameMapper()

    def test_reasoning_opens_one_thought_block_and_appends(self):
        events = self.mapper.map(frame(f.LLM_REASONING, content="first "))
        events += self.mapper.map(frame(f.LLM_REASONING, content="second"))

        self.assertEqual(types(events), [c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_DELTA])
        self.assertEqual(events[0]["kind"], "thought")
        self.assertEqual(events[0]["title"], "Thinking")
        self.assertEqual(text_of(events, events[0]["block_id"]), "first second")

    def test_reasoning_without_text_is_ignored(self):
        self.assertEqual(self.mapper.map(frame(f.LLM_REASONING, content="")), [])
        self.assertEqual(self.mapper.map(frame(f.LLM_REASONING)), [])

    def test_usage_closes_the_thought_block_and_reports_stats(self):
        opened = self.mapper.map(frame(f.LLM_REASONING, content="thinking"))
        block_id = opened[0]["block_id"]

        events = self.mapper.map(
            frame(f.LLM_USAGE, usage_metadata={"input_tokens": 12, "output_tokens": 7})
        )

        self.assertEqual(types(events), [c.BLOCK_END, c.STATS])
        self.assertEqual(events[0]["block_id"], block_id)
        self.assertEqual(events[0]["status"], "complete")
        self.assertEqual(events[1]["usage"], {"input_tokens": 12, "output_tokens": 7})

    def test_context_usage_reports_stats_without_closing_anything(self):
        opened = self.mapper.map(frame(f.LLM_REASONING, content="thinking"))
        block_id = opened[0]["block_id"]

        events = self.mapper.map(
            frame(f.CONTEXT_USAGE, used_tokens=100, context_window=1000)
        )

        self.assertEqual(types(events), [c.STATS])
        self.assertEqual(
            events[0]["usage"], {"used_tokens": 100, "context_window": 1000}
        )
        # the thought block is still open
        self.assertIn(block_id, self.mapper._open)

    def test_output_becomes_answer_deltas(self):
        events = self.mapper.map(frame(f.LLM_OUTPUT, content="Hello "))
        events += self.mapper.map(frame(f.LLM_OUTPUT, content="world"))

        self.assertEqual(types(events), [c.CONTENT_DELTA, c.CONTENT_DELTA])
        self.assertEqual("".join(e["delta"] for e in events), "Hello world")

    def test_answer_frame_produces_no_events(self):
        self.assertEqual(
            self.mapper.map(frame(f.ANSWER, output="done", result_type="answer")), []
        )

    def test_unknown_frame_is_ignored(self):
        self.assertEqual(self.mapper.map(frame("something.new", value=1)), [])
        self.assertEqual(self.mapper.map({"payload": {}}), [])
        self.assertEqual(self.mapper.map(OutputSchema("tool_call", None)), [])

    def test_object_frames_are_mapped_like_dicts(self):
        events = self.mapper.map(OutputSchema(f.LLM_OUTPUT, {"content": "hi"}))

        self.assertEqual(events, [{"type": c.CONTENT_DELTA, "delta": "hi"}])


class TestToolBlocks(unittest.TestCase):
    def setUp(self) -> None:
        self.mapper = f.FrameMapper()

    def call(self, name: str = "mcp_frigate_get_recap", call_id: str = "call-1"):
        return self.mapper.map(
            frame(
                f.TOOL_CALL,
                tool_name=name,
                tool_args={"camera": "front"},
                tool_call_id=call_id,
            )
        )

    def test_tool_call_opens_a_tool_block(self):
        events = self.call()

        self.assertEqual(types(events), [c.BLOCK_START])
        self.assertEqual(events[0]["kind"], "tool")
        self.assertEqual(events[0]["title"], "get_recap")
        self.assertIsNone(events[0]["parent_id"])
        self.assertEqual(
            events[0]["meta"],
            {
                "tool": "get_recap",
                "call_id": "call-1",
                "arguments": {"camera": "front"},
            },
        )

    def test_tool_result_closes_the_tool_and_opens_an_observation(self):
        tool = self.call()[0]

        events = self.mapper.map(
            frame(
                f.TOOL_RESULT,
                tool_name="mcp_frigate_get_recap",
                tool_result={"events": 3},
                tool_call_id="call-1",
            )
        )

        self.assertEqual(
            types(events), [c.BLOCK_END, c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END]
        )
        self.assertEqual(events[0]["block_id"], tool["block_id"])
        self.assertEqual(events[0]["status"], "complete")
        self.assertEqual(events[1]["kind"], "observation")
        self.assertEqual(events[1]["title"], "Result of get_recap")
        self.assertEqual(events[1]["parent_id"], tool["block_id"])
        self.assertEqual(
            text_of(events, events[1]["block_id"]), json.dumps({"events": 3})
        )
        self.assertEqual(events[3]["status"], "complete")

    def test_failing_result_fails_both_blocks(self):
        tool = self.call()[0]

        events = self.mapper.map(
            frame(
                f.TOOL_RESULT,
                tool_name="mcp_frigate_get_recap",
                tool_result={"error": "camera not found"},
                tool_call_id="call-1",
            )
        )

        ends = only(events, c.BLOCK_END)
        self.assertEqual([end["status"] for end in ends], ["failed", "failed"])
        self.assertEqual(ends[0]["block_id"], tool["block_id"])

    def test_result_flagged_with_is_error_fails(self):
        self.call()

        events = self.mapper.map(
            frame(
                f.TOOL_RESULT,
                tool_name="mcp_frigate_get_recap",
                tool_result={"isError": True, "content": "nope"},
                tool_call_id="call-1",
            )
        )

        self.assertEqual(
            [end["status"] for end in only(events, c.BLOCK_END)], ["failed", "failed"]
        )

    def test_long_result_is_truncated(self):
        self.call()

        events = self.mapper.map(
            frame(
                f.TOOL_RESULT,
                tool_name="mcp_frigate_get_recap",
                tool_result="x" * (f.MAX_TEXT_LENGTH + 500),
                tool_call_id="call-1",
            )
        )

        observation = only(events, c.BLOCK_START)[0]
        self.assertTrue(observation["meta"]["truncated"])
        self.assertEqual(
            len(text_of(events, observation["block_id"])), f.MAX_TEXT_LENGTH
        )

    def test_result_without_a_call_still_produces_an_observation(self):
        events = self.mapper.map(
            frame(f.TOOL_RESULT, tool_name="mcp_frigate_get_recap", tool_result="ok")
        )

        self.assertEqual(types(events), [c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END])
        self.assertIsNone(events[0]["parent_id"])

    def test_result_key_and_arguments_key_are_accepted(self):
        events = self.mapper.map(
            frame(
                f.TOOL_CALL, name="mcp_frigate_get_recap", arguments={"camera": "front"}
            )
        )
        events += self.mapper.map(
            frame(f.TOOL_RESULT, name="mcp_frigate_get_recap", result="ok")
        )

        self.assertEqual(
            types(events),
            [c.BLOCK_START, c.BLOCK_END, c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END],
        )
        self.assertEqual(events[2]["parent_id"], events[0]["block_id"])

    def test_result_falls_back_to_the_tool_name_as_key(self):
        self.call(call_id="call-1")

        events = self.mapper.map(
            frame(f.TOOL_RESULT, tool_name="mcp_frigate_get_recap", tool_result="ok")
        )

        # the result frame carries no call id, so the tool name ties it back
        self.assertEqual(types(events)[0], c.BLOCK_END)


class TestPlanAndStepBlocks(unittest.TestCase):
    def setUp(self) -> None:
        self.mapper = f.FrameMapper()

    def test_todo_create_opens_a_plan_block_that_parents_later_blocks(self):
        events = self.mapper.map(
            frame(f.TOOL_CALL, tool_name="todo_create", tool_args={"todos": ["look"]})
        )
        plan = events[0]

        self.assertEqual(plan["kind"], "plan")
        self.assertEqual(plan["title"], "Plan")
        self.assertEqual(
            text_of(events, plan["block_id"]), json.dumps({"todos": ["look"]})
        )

        thought = self.mapper.map(frame(f.LLM_REASONING, content="hmm"))[0]
        self.assertEqual(thought["parent_id"], plan["block_id"])

        tool = self.mapper.map(frame(f.TOOL_CALL, tool_name="mcp_frigate_get_recap"))[0]
        self.assertEqual(tool["parent_id"], plan["block_id"])

    def test_task_iteration_bounds_a_step_block(self):
        events = self.mapper.map(
            frame(f.TASK_ITERATION, phase="before", iteration=1, query="check cameras")
        )
        step = events[0]

        self.assertEqual(step["kind"], "step")
        self.assertEqual(step["title"], "Step 1")
        self.assertEqual(step["meta"], {"iteration": 1})
        self.assertEqual(text_of(events, step["block_id"]), "check cameras")

        thought = self.mapper.map(frame(f.LLM_REASONING, content="hmm"))[0]
        self.assertEqual(thought["parent_id"], step["block_id"])

        closed = self.mapper.map(
            frame(f.TASK_ITERATION, phase="after", iteration=1, result="done")
        )
        self.assertEqual(types(closed), [c.BLOCK_END])
        self.assertEqual(closed[0]["block_id"], step["block_id"])
        self.assertEqual(closed[0]["meta"], {"result": "done"})

    def test_next_iteration_closes_the_previous_step(self):
        first = self.mapper.map(frame(f.TASK_ITERATION, phase="before", iteration=1))[0]
        events = self.mapper.map(frame(f.TASK_ITERATION, phase="before", iteration=2))

        self.assertEqual(types(events), [c.BLOCK_END, c.BLOCK_START])
        self.assertEqual(events[0]["block_id"], first["block_id"])
        self.assertEqual(events[1]["title"], "Step 2")

    def test_subagent_frames_become_step_blocks_under_the_plan(self):
        plan = self.mapper.map(frame(f.TOOL_CALL, tool_name="todo_create"))[0]

        for kind in (f.SUBAGENT_UPDATED, f.SUBAGENT_ACTIVITY):
            with self.subTest(kind=kind):
                events = self.mapper.map(frame(kind, **{kind: {"name": "researcher"}}))

                self.assertEqual(
                    types(events), [c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END]
                )
                self.assertEqual(events[0]["kind"], "step")
                self.assertEqual(events[0]["title"], "Subagent")
                self.assertEqual(events[0]["parent_id"], plan["block_id"])

    def test_goal_update_becomes_a_plan_block(self):
        events = self.mapper.map(frame(f.GOAL_UPDATED, goal="find the dog"))

        self.assertEqual(types(events), [c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END])
        self.assertEqual(events[0]["kind"], "plan")
        self.assertEqual(events[0]["title"], "Goal")
        self.assertEqual(events[1]["delta"], "find the dog")


class TestErrorBlocks(unittest.TestCase):
    def test_execution_error_becomes_a_failed_error_block(self):
        events = f.FrameMapper().map(
            frame(f.EXECUTION_ERROR, code="E_TOOL", message="the tool exploded")
        )

        self.assertEqual(types(events), [c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END])
        self.assertEqual(events[0]["kind"], "error")
        self.assertEqual(events[0]["meta"]["code"], "E_TOOL")
        self.assertEqual(events[1]["delta"], "the tool exploded")
        self.assertEqual(events[2]["status"], "failed")


class TestMemoryAndSkillBlocks(unittest.TestCase):
    def test_memory_tool_call_and_result(self):
        mapper = f.FrameMapper()

        opened = mapper.map(
            frame(
                f.TOOL_CALL,
                tool_name="mcp_frigate_save_memory",
                tool_args={"content": "the neighbor has a dog"},
                tool_call_id="call-7",
            )
        )
        self.assertEqual(opened[0]["kind"], "memory")
        self.assertEqual(opened[0]["title"], "save_memory")

        closed = mapper.map(
            frame(
                f.TOOL_RESULT,
                tool_name="mcp_frigate_save_memory",
                tool_result={"id": "m1", "saved": True},
                tool_call_id="call-7",
            )
        )
        self.assertEqual(closed[1]["kind"], "observation")
        self.assertEqual(closed[1]["parent_id"], opened[0]["block_id"])

    def test_skill_tool_call_becomes_a_skill_block(self):
        opened = f.FrameMapper().map(
            frame(f.TOOL_CALL, tool_name="skill_tool", tool_args={"name": "frigate"})
        )

        self.assertEqual(opened[0]["kind"], "skill")
        self.assertEqual(opened[0]["title"], "skill_tool")


class TestApprovalPause(unittest.TestCase):
    def setUp(self) -> None:
        self.mapper = f.FrameMapper()

    def pause(self, payload) -> list[dict]:
        return self.mapper.map({"type": f.INTERACTION, "payload": payload})

    def test_interaction_closes_open_blocks_and_asks_for_approval(self):
        thought = self.mapper.map(
            frame(f.LLM_REASONING, content="I should stop the camera")
        )[0]
        tool = self.mapper.map(
            frame(
                f.TOOL_CALL,
                tool_name="mcp_frigate_set_camera_state",
                tool_args={"camera": "front", "enabled": False},
                tool_call_id="call-9",
            )
        )[0]

        events = self.pause(
            {
                "id": "call-9",
                "value": {
                    "tool_name": "mcp_frigate_set_camera_state",
                    "tool_args": {"camera": "front", "enabled": False},
                },
            }
        )

        self.assertEqual(types(events), [c.BLOCK_END, c.BLOCK_END, c.APPROVAL_REQUIRED])
        self.assertEqual(events[0]["block_id"], tool["block_id"])
        self.assertEqual(events[1]["block_id"], thought["block_id"])
        self.assertTrue(events[0]["meta"]["awaiting_approval"])
        self.assertEqual(events[0]["meta"]["call_id"], "call-9")
        self.assertEqual(
            events[2],
            {
                "type": c.APPROVAL_REQUIRED,
                "call_id": "call-9",
                "tool": "set_camera_state",
                "arguments": {"camera": "front", "enabled": False},
            },
        )

    def test_interaction_accepts_a_tuple_payload(self):
        events = self.pause(
            (
                "call-2",
                {"tool_name": "set_camera_state", "tool_args": {"camera": "front"}},
            )
        )

        self.assertEqual(events[-1]["call_id"], "call-2")
        self.assertEqual(events[-1]["tool"], "set_camera_state")
        self.assertEqual(events[-1]["arguments"], {"camera": "front"})

    def test_interaction_accepts_an_object_payload(self):
        events = self.pause(
            InteractionOutput(
                "call-3",
                {
                    "tool_name": "mcp_frigate_create_export",
                    "arguments": {"name": "clip"},
                },
            )
        )

        self.assertEqual(events[-1]["call_id"], "call-3")
        self.assertEqual(events[-1]["tool"], "create_export")
        self.assertEqual(events[-1]["arguments"], {"name": "clip"})

    def test_interaction_without_a_tool_still_asks_for_approval(self):
        events = self.pause({"id": "call-4", "value": {"kind": "confirm"}})

        self.assertEqual(events[-1]["call_id"], "call-4")
        self.assertEqual(events[-1]["tool"], "")
        self.assertEqual(events[-1]["arguments"], {})

    def test_arguments_as_a_json_string_are_parsed(self):
        events = self.pause(
            {
                "id": "call-5",
                "value": {
                    "tool_name": "mcp_frigate_set_camera_state",
                    "tool_args": (
                        '{"camera": "front", "feature": "detect", "value": "OFF"}'
                    ),
                },
            }
        )

        self.assertEqual(
            events[-1]["arguments"],
            {"camera": "front", "feature": "detect", "value": "OFF"},
        )

    def test_arguments_that_are_not_a_json_object_stay_empty(self):
        for raw in ("not json", "[1, 2]", "", None, 7):
            with self.subTest(raw=raw):
                events = self.pause(
                    {
                        "id": "call-6",
                        "value": {"tool_name": "create_export", "tool_args": raw},
                    }
                )

                self.assertEqual(events[-1]["arguments"], {})

    def test_arguments_fall_back_to_the_arguments_key(self):
        events = self.pause(
            {
                "id": "call-7",
                "value": {
                    "tool_name": "create_export",
                    "tool_args": None,
                    "arguments": '{"camera": "front"}',
                },
            }
        )

        self.assertEqual(events[-1]["arguments"], {"camera": "front"})

    def test_result_after_resume_parents_under_the_paused_tool_block(self):
        tool = self.mapper.map(
            frame(
                f.TOOL_CALL,
                tool_name="mcp_frigate_set_camera_state",
                tool_call_id="call-9",
            )
        )[0]
        self.pause({"id": "call-9", "value": {"tool_name": "set_camera_state"}})

        events = self.mapper.map(
            frame(
                f.TOOL_RESULT,
                tool_name="mcp_frigate_set_camera_state",
                tool_result={"success": True},
                tool_call_id="call-9",
            )
        )

        # the tool block was closed by the pause, so only the observation ends
        self.assertEqual(types(events), [c.BLOCK_START, c.BLOCK_DELTA, c.BLOCK_END])
        self.assertEqual(events[0]["parent_id"], tool["block_id"])

    def test_close_is_idempotent(self):
        self.mapper.map(frame(f.LLM_REASONING, content="thinking"))

        self.assertEqual(len(self.mapper.close()), 1)
        self.assertEqual(self.mapper.close(), [])

    def test_close_reports_a_failure_status(self):
        self.mapper.map(frame(f.LLM_REASONING, content="thinking"))

        events = self.mapper.close(status="failed", meta={"reason": "cancelled"})

        self.assertEqual(events[0]["status"], "failed")
        self.assertEqual(events[0]["meta"], {"reason": "cancelled"})


class TestTerminal(unittest.TestCase):
    def setUp(self) -> None:
        self.mapper = f.FrameMapper()

    def test_cancelled_reason(self):
        event = self.mapper.terminal(
            {"termination_reason": "cancelled", "result_type": "cancelled"}
        )

        self.assertEqual(event["type"], c.RUN_TERMINAL)
        self.assertEqual(event["status"], c.CANCELLED)
        self.assertEqual(event["reason"], "cancelled")

    def test_model_error_fails_with_the_output_as_error(self):
        event = self.mapper.terminal(
            {
                "termination_reason": "model_error",
                "result_type": "error",
                "output": "boom",
            }
        )

        self.assertEqual(event["status"], c.FAILED)
        self.assertEqual(event["reason"], "model_error")
        self.assertEqual(event["error"], "boom")

    def test_error_field_wins_over_output(self):
        event = self.mapper.terminal(
            {"result_type": "error", "error": "the model refused", "output": "ignored"}
        )

        self.assertEqual(event["status"], c.FAILED)
        self.assertEqual(event["error"], "the model refused")

    def test_normal_end_completes(self):
        event = self.mapper.terminal(
            {"termination_reason": "text_termination", "result_type": "answer"}
        )

        self.assertEqual(event["status"], c.COMPLETED)
        self.assertEqual(event["reason"], "text_termination")
        self.assertIsNone(event["error"])

    def test_missing_reason_still_completes(self):
        event = self.mapper.terminal({})

        self.assertEqual(event["status"], c.COMPLETED)
        self.assertIsNone(event["reason"])


if __name__ == "__main__":
    unittest.main()

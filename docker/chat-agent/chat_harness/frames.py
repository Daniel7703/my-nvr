"""Map the frames of an agent framework to the harness contract events.

This is the only module that knows framework frame names. Everything above it
speaks the contract: thinking blocks, answer deltas, stats, approvals and the
terminal event. A frame type this module does not know is ignored, so a newer
framework never breaks a run.

The model sees MCP tools under a `mcp_<server>_<tool>` name while the frame
mapper works with the bare tool name, so every tool name is normalized before
it is classified.
"""

import json
import logging
import uuid
from collections.abc import Mapping
from typing import Any

from chat_harness import contract as c

logger = logging.getLogger(__name__)

DEFAULT_SERVER_NAME = "frigate"

# Framework frame types.
LLM_REASONING = "llm_reasoning"
LLM_OUTPUT = "llm_output"
LLM_USAGE = "llm_usage"
CONTEXT_USAGE = "context.usage"
ANSWER = "answer"
INTERACTION = "__interaction__"
TOOL_CALL = "tool_call"
TOOL_RESULT = "tool_result"
GOAL_UPDATED = "goal.updated"
EXECUTION_ERROR = "execution.error"
SUBAGENT_UPDATED = "subagent_updated"
SUBAGENT_ACTIVITY = "subagent_activity"

# The frame the gateway's own rail writes when a task iteration starts or ends.
# The framework has no frame for it.
TASK_ITERATION = "frigate.task_iteration"

MEMORY_TOOLS = frozenset({"recall_memory", "save_memory", "delete_memory"})
SKILL_TOOLS = frozenset({"skill_tool", "list_skill"})
TODO_TOOLS = frozenset({"todo_create", "todo_list", "todo_get", "todo_modify"})

# Long tool results are cut so one observation cannot fill a whole response.
MAX_TEXT_LENGTH = 4000


def _as_dict(value: Any) -> dict[str, Any]:
    """Return a plain dict for a frame payload, whatever shape it arrived in."""
    if isinstance(value, Mapping):
        return dict(value)

    dump = getattr(value, "model_dump", None)
    if callable(dump):
        result = dump()
        return dict(result) if isinstance(result, Mapping) else {}

    if hasattr(value, "__dict__"):
        return {k: v for k, v in vars(value).items() if not k.startswith("_")}

    return {}


def frame_type(frame: Any) -> str | None:
    """Return the type of a framework frame, or None when it has none."""
    if isinstance(frame, Mapping):
        kind = frame.get("type")
    else:
        kind = getattr(frame, "type", None)

    return str(kind) if isinstance(kind, str) else None


def frame_payload(frame: Any) -> Any:
    """Return the payload of a framework frame as it arrived."""
    if isinstance(frame, Mapping):
        return frame.get("payload")

    return getattr(frame, "payload", None)


def payload_dict(frame: Any) -> dict[str, Any]:
    """Return the payload of a framework frame as a plain dict.

    Args:
        frame: The frame as the framework produced it.

    Returns:
        The payload as a dict, or an empty dict when it has no readable shape.
    """
    return _as_dict(frame_payload(frame))


def normalize_tool_name(name: str, server_name: str = DEFAULT_SERVER_NAME) -> str:
    """Return the bare tool name of a model visible tool name.

    Args:
        name: The name as the model or the framework reported it.
        server_name: The MCP server whose prefix is stripped first.

    Returns:
        The tool name without its `mcp_<server>_` prefix.
    """
    prefix = f"mcp_{server_name}_"

    if name.startswith(prefix):
        return name[len(prefix) :]

    if name.startswith("mcp_"):
        # another server: drop the server segment rather than misclassify
        _, separator, rest = name[len("mcp_") :].partition("_")

        if separator and rest:
            return rest

    return name


def tool_block_kind(tool_name: str) -> str:
    """Return the block kind a tool call belongs to."""
    name = normalize_tool_name(tool_name)

    if name in MEMORY_TOOLS:
        return "memory"

    if name in SKILL_TOOLS:
        return "skill"

    if name in TODO_TOOLS:
        return "plan"

    return "tool"


def tool_block_title(tool_name: str) -> str:
    """Return the label shown when the block of a tool call is collapsed."""
    name = normalize_tool_name(tool_name)

    if name == "todo_create":
        return "Plan"

    if name == "todo_modify":
        return "Plan update"

    if name in TODO_TOOLS:
        return "Plan review"

    return name or "Tool"


def _text(value: Any, limit: int = MAX_TEXT_LENGTH) -> tuple[str, bool]:
    """Return the readable text of a value and whether it was cut."""
    if value is None:
        return "", False

    if isinstance(value, str):
        text = value
    else:
        try:
            text = json.dumps(value, default=str, ensure_ascii=False)
        except (TypeError, ValueError):
            text = str(value)

    if len(text) > limit:
        return text[:limit], True

    return text, False


def _is_error(result: Any) -> bool:
    """Whether a tool result reports a failure."""
    data = _as_dict(result)

    if not data:
        return False

    return bool(data.get("error")) or data.get("isError") is True


def _call_key(payload: dict[str, Any], tool_name: str) -> str:
    """Return the key that ties a tool call frame to its result frame."""
    for key in ("tool_call_id", "call_id", "id"):
        value = payload.get(key)

        if isinstance(value, str) and value:
            return value

    return tool_name


def interaction_parts(payload: Any) -> tuple[str, Any]:
    """Return the call id and the value of an interaction frame."""
    if isinstance(payload, tuple) and len(payload) == 2:
        return str(payload[0]), payload[1]

    data = _as_dict(payload)
    call_id = data.get("id") or data.get("interrupt_id") or data.get("call_id") or ""
    value = data.get("value")

    if value is None and ("tool_name" in data or "name" in data):
        # the interrupt request itself was the payload
        value = data

    return str(call_id), value


def interrupt_id(value: Any, call_id: str = "") -> str:
    """Return the id the framework resumes an interrupt with.

    The framework keys a paused tool call by its own interrupt id, which is not
    the tool call id and is not exposed by `interaction_parts`. Answering with
    the wrong id is ignored silently, so the driver always takes it from here.

    Args:
        value: The value of an interaction frame.
        call_id: The call id to fall back to when the value carries no id.

    Returns:
        The interrupt id, or the fallback when the value has none.
    """
    data = _as_dict(value)
    found = data.get("interrupt_id") or data.get("id") or call_id

    return str(found or "")


def _argument_dict(value: Any) -> dict[str, Any]:
    """Return the arguments of a tool call as a dict.

    The framework carries the arguments of a tool call as the raw JSON string
    the model produced, so a string is parsed here. Anything that is not a
    JSON object stays empty, because an approval card must never show half
    parsed arguments.

    Args:
        value: The raw arguments of an interrupt.

    Returns:
        The arguments as a dict, or an empty dict when they are not an object.
    """
    if isinstance(value, Mapping):
        return dict(value)

    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except (TypeError, ValueError):
            return {}

        return dict(parsed) if isinstance(parsed, Mapping) else {}

    return {}


def interrupt_tool(value: Any) -> tuple[str, dict[str, Any]]:
    """Return the tool name and arguments an interrupt asks about."""
    data = _as_dict(value)
    raw = data.get("tool_name") or data.get("name") or ""
    # A request may name the arguments either way, and a rail that found none
    # on the tool call leaves its own key empty.
    arguments = _argument_dict(data.get("tool_args")) or _argument_dict(
        data.get("arguments")
    )

    return normalize_tool_name(str(raw)), arguments


class FrameMapper:
    """Turns the frames of one run into contract events.

    One mapper lives for the whole run, across pauses and resumes, so a block
    that was opened before an approval can still parent the observation that
    arrives after it.
    """

    def __init__(self) -> None:
        self._open: list[str] = []
        self._thought: str | None = None
        self._step: str | None = None
        self._plan: str | None = None
        # (call key, bare tool name, block id) in call order, so a result frame
        # that carries no call id still finds the block of its call
        self._tools: list[tuple[str, str, str]] = []

    def _begin(
        self,
        kind: str,
        title: str,
        *,
        parent_id: str | None = None,
        meta: dict[str, Any] | None = None,
    ) -> tuple[str, list[dict[str, Any]]]:
        """Open a block and return its id with the events that open it."""
        block_id = uuid.uuid4().hex
        self._open.append(block_id)
        return block_id, [
            c.block_start(block_id, kind, title=title, parent_id=parent_id, meta=meta)
        ]

    def _end(
        self,
        block_id: str,
        *,
        status: str = "complete",
        meta: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Close a block and return the events that close it."""
        if block_id in self._open:
            self._open.remove(block_id)

        return [c.block_end(block_id, status=status, meta=meta)]

    def _one_shot(
        self,
        kind: str,
        title: str,
        value: Any,
        *,
        status: str = "complete",
        parent_id: str | None = None,
        meta: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Return the events of a block that opens and closes in one frame."""
        text, truncated = _text(value)
        block_id, events = self._begin(
            kind,
            title,
            parent_id=parent_id,
            meta={**(meta or {}), "truncated": truncated},
        )

        if text:
            events.append(c.block_delta(block_id, text))

        return events + self._end(block_id, status=status)

    def map(self, frame: Any) -> list[dict[str, Any]]:
        """Return the contract events one framework frame produces.

        Args:
            frame: The frame as the framework produced it.

        Returns:
            The events to publish, in order. An unknown frame produces none.
        """
        kind = frame_type(frame)

        if kind is None:
            return []

        payload = _as_dict(frame_payload(frame))

        if kind == LLM_REASONING:
            return self._reasoning(payload)

        if kind == LLM_OUTPUT:
            return self._output(payload)

        if kind in (LLM_USAGE, CONTEXT_USAGE):
            return self._usage(kind, payload)

        if kind == TOOL_CALL:
            return self._tool_call(payload)

        if kind == TOOL_RESULT:
            return self._tool_result(payload)

        if kind == INTERACTION:
            return self._interaction(frame_payload(frame))

        if kind == GOAL_UPDATED:
            return self._one_shot("plan", "Goal", payload.get("goal"))

        if kind == EXECUTION_ERROR:
            return self._one_shot(
                "error",
                "Execution error",
                payload.get("message") or payload,
                status="failed",
                meta={"code": payload.get("code")},
            )

        if kind in (SUBAGENT_UPDATED, SUBAGENT_ACTIVITY):
            return self._one_shot(
                "step", "Subagent", payload.get(kind), parent_id=self._plan
            )

        if kind == TASK_ITERATION:
            return self._iteration(payload)

        if kind == ANSWER:
            # the driver ends the run from the terminal frame
            return []

        logger.debug("Ignoring frame type %s", kind)
        return []

    def _reasoning(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        delta = payload.get("content")

        if not isinstance(delta, str) or not delta:
            return []

        if self._thought is None:
            self._thought, events = self._begin(
                "thought", "Thinking", parent_id=self._step or self._plan
            )
            return events + [c.block_delta(self._thought, delta)]

        return [c.block_delta(self._thought, delta)]

    def _output(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        delta = payload.get("content")

        if not isinstance(delta, str) or not delta:
            return []

        return [c.content_delta(delta)]

    def _usage(self, kind: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []

        if kind == LLM_USAGE and self._thought is not None:
            # a model call ended, so the thinking it produced is complete
            events += self._end(self._thought)
            self._thought = None

        usage = payload.get("usage_metadata") if kind == LLM_USAGE else payload

        if isinstance(usage, Mapping) and usage:
            events.append(c.stats(dict(usage)))

        return events

    def _pop_tool(self, key: str, name: str) -> str | None:
        """Return the block of the call a result belongs to and forget it.

        A result frame does not always carry the call id, so the tool name is
        the second way to find the block. The oldest match wins, which keeps
        two calls of the same tool in order.

        Args:
            key: The call id of the result, or the tool name when it has none.
            name: The normalized tool name of the result.

        Returns:
            The id of the tool block, or None when the call is unknown.
        """
        for index, (call_key, tool_name, block_id) in enumerate(self._tools):
            if call_key == key:
                del self._tools[index]
                return block_id

        if not name:
            return None

        for index, (_, tool_name, block_id) in enumerate(self._tools):
            if tool_name == name:
                del self._tools[index]
                return block_id

        return None

    def _tool_call(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        raw = payload.get("tool_name") or payload.get("name") or ""
        name = normalize_tool_name(str(raw))

        # a call frame without a tool name carries nothing worth showing
        if not name:
            return []

        key = _call_key(payload, name)
        arguments = (
            payload.get("tool_args")
            if "tool_args" in payload
            else payload.get("arguments")
        )
        kind = tool_block_kind(name)
        block_id, events = self._begin(
            kind,
            tool_block_title(name),
            parent_id=self._step or self._plan,
            meta={"tool": name, "call_id": key, "arguments": arguments},
        )
        self._tools.append((key, name, block_id))

        if kind == "plan":
            self._plan = block_id
            text, _ = _text(arguments)
            if text:
                events.append(c.block_delta(block_id, text))

        return events

    def _tool_result(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        raw = payload.get("tool_name") or payload.get("name") or ""
        name = normalize_tool_name(str(raw))
        key = _call_key(payload, name)
        result = (
            payload.get("tool_result")
            if "tool_result" in payload
            else payload.get("result")
        )
        text, truncated = _text(result)
        failed = _is_error(result)
        events: list[dict[str, Any]] = []

        tool_block = self._pop_tool(key, name)

        # a call that paused for approval was already closed by the pause, so
        # its result only parents the observation instead of closing it twice
        if tool_block is not None and tool_block in self._open:
            events += self._end(
                tool_block,
                status="failed" if failed else "complete",
                meta={"tool": name},
            )

        observation, opened = self._begin(
            "observation",
            f"Result of {name}" if name else "Result",
            parent_id=tool_block or self._step or self._plan,
            meta={"tool": name, "truncated": truncated},
        )
        events += opened

        if text:
            events.append(c.block_delta(observation, text))

        return events + self._end(
            observation, status="failed" if failed else "complete"
        )

    def _interaction(self, payload: Any) -> list[dict[str, Any]]:
        call_id, value = interaction_parts(payload)
        tool, arguments = interrupt_tool(value)
        # nothing may stay open across a pause, the stream ends here
        events = self.close(meta={"awaiting_approval": True, "call_id": call_id})
        return events + [c.approval_required(call_id, tool, arguments)]

    def _iteration(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        phase = payload.get("phase")
        iteration = payload.get("iteration")

        if phase == "before":
            events = self._end(self._step) if self._step is not None else []
            title = f"Step {iteration}" if iteration is not None else "Step"
            self._step, opened = self._begin(
                "step", title, parent_id=self._plan, meta={"iteration": iteration}
            )
            events += opened
            query = payload.get("query")

            if isinstance(query, str) and query:
                events.append(c.block_delta(self._step, query))

            return events

        if phase == "after" and self._step is not None:
            events = self._end(self._step, meta={"result": payload.get("result")})
            self._step = None
            return events

        return []

    def close(
        self, *, status: str = "complete", meta: dict[str, Any] | None = None
    ) -> list[dict[str, Any]]:
        """Return the events that close every block still open.

        Args:
            status: The status the closed blocks end with.
            meta: Details merged into the metadata of every closed block.

        Returns:
            The closing events, innermost block first.
        """
        events: list[dict[str, Any]] = []

        for block_id in reversed(list(self._open)):
            events += self._end(block_id, status=status, meta=meta)

        self._thought = None
        self._step = None
        self._plan = None
        return events

    def terminal(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Return the terminal event of a run from its terminal frame.

        Args:
            payload: The payload of the framework's terminal frame.

        Returns:
            The terminal event, with the status the termination reason maps to.
        """
        reason = payload.get("termination_reason")
        result_type = payload.get("result_type")

        if reason == "cancelled" or result_type == "cancelled":
            status = c.CANCELLED
        elif result_type == "error" or reason in ("model_error", "error"):
            status = c.FAILED
        else:
            status = c.COMPLETED

        error = payload.get("error")

        if error is None and status == c.FAILED:
            error = payload.get("output")

        return c.run_terminal(
            status,
            reason=str(reason) if reason else None,
            error=str(error) if error else None,
        )

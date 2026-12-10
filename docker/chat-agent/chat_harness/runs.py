"""Run lifecycle for the gateway: create, stream, pause, resume and cancel.

The manager owns the run records and the event logs. It talks to an agent
framework only through the `AgentDriver` protocol, so the contract stays the
same no matter which framework runs behind it.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

from chat_harness.contract import (
    APPROVAL_REQUIRED,
    AWAITING_APPROVAL,
    CANCELLED,
    DECISION_APPROVE,
    DECISIONS,
    FAILED,
    RUN_TERMINAL,
    RUNNING,
    TERMINAL_STATUSES,
    CreateRunRequest,
    run_started,
    run_status,
    run_terminal,
)
from chat_harness.events import EventBuffer

logger = logging.getLogger(__name__)

DEFAULT_MAX_RUNS = 200


class RunError(Exception):
    """A run request that cannot be served, with the status to answer with."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


class AgentDriver(Protocol):
    """What the gateway needs from the agent framework behind it.

    `start` and `resume` return the events of the run. A stream that reaches a
    write tool stops at an `approval_required` event; the framework keeps the
    paused state and `resume` continues the same run.
    """

    @property
    def ready(self) -> bool:
        """Whether runs can be served right now."""
        ...

    @property
    def reason(self) -> str | None:
        """Why the driver is not ready, when it is not."""
        ...

    @property
    def instances(self) -> tuple[str, ...]:
        """The prebuilt agent instances, as `agent:mode`."""
        ...

    def check(self, request: CreateRunRequest) -> None:
        """Refuse a run before it exists, when it cannot be served.

        Args:
            request: The run Frigate asked for.

        Raises:
            RunError: If the run must not be accepted.
        """
        ...

    def start(self, request: CreateRunRequest) -> AsyncIterator[dict[str, Any]]:
        """Return the event stream of a new run."""
        ...

    def resume(
        self, run_id: str, decisions: dict[str, bool]
    ) -> AsyncIterator[dict[str, Any]]:
        """Return the event stream that continues a paused run.

        Args:
            run_id: The run to continue.
            decisions: Whether each pending call id is approved.
        """
        ...

    async def cancel(self, run_id: str) -> None:
        """Stop a run so that it performs no further work."""
        ...

    async def aclose(self) -> None:
        """Release everything the driver holds."""
        ...


@dataclass
class PendingApproval:
    """The write tool call a run is paused on."""

    call_id: str
    tool: str
    arguments: dict[str, Any] = field(default_factory=dict)


@dataclass
class RunRecord:
    """Everything the gateway knows about one run."""

    request: CreateRunRequest
    events: EventBuffer = field(default_factory=EventBuffer)
    status: str = RUNNING
    # One round may pause on several write tool calls at once.
    pending: list[PendingApproval] = field(default_factory=list)
    reason: str | None = None
    error: str | None = None
    cancel_requested: bool = False
    task: asyncio.Task[None] | None = None

    def summary(self) -> dict[str, Any]:
        """Return the run metadata, without the run token."""
        return {
            "run_id": self.request.run_id,
            "conversation_id": self.request.conversation_id,
            "agent": self.request.agent,
            "mode": self.request.mode,
            "status": self.status,
            "pending": [
                {
                    "call_id": approval.call_id,
                    "tool": approval.tool,
                    "arguments": approval.arguments,
                }
                for approval in self.pending
            ],
            "reason": self.reason,
            "error": self.error,
            "last_seq": self.events.last_seq,
        }


class RunManager:
    """Creates runs and keeps their events, pauses and terminal states."""

    def __init__(
        self, driver: AgentDriver, *, max_runs: int = DEFAULT_MAX_RUNS
    ) -> None:
        self._driver = driver
        self._runs: dict[str, RunRecord] = {}
        self._max_runs = max_runs

    def get(self, run_id: str) -> RunRecord | None:
        """Return a run record, or None when the run is unknown."""
        return self._runs.get(run_id)

    async def create(self, request: CreateRunRequest) -> RunRecord:
        """Start a run and return its record.

        Args:
            request: The run Frigate asked for.

        Returns:
            The record of the new run.

        Raises:
            RunError: If the run id is already used, the gateway is full or the
                driver refuses the run.
        """
        if request.run_id in self._runs:
            raise RunError(409, "run_exists", f"Run {request.run_id} already exists.")

        self._evict_finished()

        if len(self._runs) >= self._max_runs:
            raise RunError(
                503, "too_many_runs", "The harness is serving too many runs."
            )

        # A paused run holds its agent instance until its approvals are
        # answered, so an approval the user abandoned would keep that
        # instance busy forever. The next run the user starts takes over.
        await self._supersede_paused(request)

        # A driver that cannot serve the run says so before any state exists,
        # so a refused run leaves nothing behind.
        check = getattr(self._driver, "check", None)

        if callable(check):
            check(request)

        record = RunRecord(request=request)
        self._runs[request.run_id] = record
        await record.events.publish(
            run_started(request.run_id, request.agent, request.mode)
        )
        record.task = asyncio.create_task(
            self._drive(record, lambda: self._driver.start(request)),
            name=f"harness-run-{request.run_id}",
        )
        logger.info(
            "Started run %s for conversation %s (%s/%s)",
            request.run_id,
            request.conversation_id,
            request.agent,
            request.mode,
        )
        return record

    async def _supersede_paused(self, request: CreateRunRequest) -> None:
        """Cancel paused runs that hold the instance this run needs.

        An instance stays locked while its run waits for approvals, which is
        what keeps the tool calls and the framework state of that run attached.
        When the user starts a new run for the same instance instead of
        answering, the pause is abandoned and the new run takes over.

        Args:
            request: The run that is about to start.
        """
        for run_id, record in list(self._runs.items()):
            if (
                record.status == AWAITING_APPROVAL
                and record.request.agent == request.agent
                and record.request.mode == request.mode
            ):
                logger.info(
                    "Run %s replaces paused run %s on %s/%s",
                    request.run_id,
                    run_id,
                    request.agent,
                    request.mode,
                )
                await self.cancel(run_id)

    async def resume(self, run_id: str, decisions: list[tuple[str, str]]) -> RunRecord:
        """Continue a paused run with a decision on every pending approval.

        Args:
            run_id: The run to continue.
            decisions: The call id and decision ("approve" or "deny") of every
                approval the run is paused on.

        Returns:
            The record of the resumed run.

        Raises:
            RunError: If the run is unknown, not paused, cancelled, a decision
                is not a known one, or the decisions do not answer exactly the
                pending approvals.
        """
        record = self._require(run_id)

        if record.cancel_requested or record.status == CANCELLED:
            raise RunError(
                409, "run_cancelled", "The run was cancelled and cannot be resumed."
            )

        if record.status != AWAITING_APPROVAL:
            raise RunError(
                409,
                "run_not_paused",
                f"The run is {record.status}, so there is no approval to answer.",
            )

        answered: dict[str, bool] = {}

        for call_id, decision in decisions:
            if decision not in DECISIONS:
                raise RunError(
                    422,
                    "invalid_decision",
                    f"Unknown decision {decision!r} for call {call_id}.",
                )

            if call_id in answered:
                raise RunError(
                    422,
                    "duplicate_decision",
                    f"Call {call_id} was answered more than once.",
                )

            answered[call_id] = decision == DECISION_APPROVE

        pending_ids = [approval.call_id for approval in record.pending]

        if set(answered) != set(pending_ids):
            raise RunError(
                409,
                "call_not_pending",
                "The decisions must answer exactly the pending approvals: "
                f"{', '.join(pending_ids) or 'none'}.",
            )

        # answered in the order the run paused on them, so the driver sees the
        # same order the model asked in
        approved = {call_id: answered[call_id] for call_id in pending_ids}
        record.status = RUNNING
        record.pending = []
        await record.events.publish(
            run_status(
                RUNNING,
                decisions=[
                    {"call_id": call_id, "decision": decision}
                    for call_id, decision in decisions
                ],
            )
        )
        await record.events.wake()
        record.task = asyncio.create_task(
            self._drive(record, lambda: self._driver.resume(run_id, approved)),
            name=f"harness-run-{run_id}",
        )
        logger.info(
            "Resumed run %s with %s decision(s): %s",
            run_id,
            len(decisions),
            ", ".join(f"{call_id}={decision}" for call_id, decision in decisions),
        )
        return record

    async def cancel(self, run_id: str) -> RunRecord:
        """Cancel a run so that it stops and performs no further work.

        Args:
            run_id: The run to cancel.

        Returns:
            The record of the cancelled run. Cancelling a finished run is a
            no-op that returns the record unchanged.

        Raises:
            RunError: If the run is unknown.
        """
        record = self._require(run_id)

        if record.status in TERMINAL_STATUSES:
            return record

        record.cancel_requested = True
        record.pending = []
        task = record.task

        if task is not None and not task.done():
            task.cancel()

        try:
            await self._driver.cancel(run_id)
        except Exception:
            # The run is cancelled either way; the framework only has to stop.
            logger.exception("Driver failed to cancel run %s", run_id)

        record.status = CANCELLED
        record.reason = "cancelled by the client"
        await record.events.publish(run_terminal(CANCELLED, reason=record.reason))
        await record.events.quiesce()
        logger.info("Cancelled run %s", run_id)
        return record

    async def shutdown(self) -> None:
        """Cancel every unfinished run and release the driver."""
        for run_id, record in list(self._runs.items()):
            if record.status not in TERMINAL_STATUSES:
                await self.cancel(run_id)

        await self._driver.aclose()

    def _require(self, run_id: str) -> RunRecord:
        record = self._runs.get(run_id)

        if record is None:
            raise RunError(404, "run_not_found", f"Run {run_id} is unknown.")

        return record

    def _evict_finished(self) -> None:
        if len(self._runs) < self._max_runs:
            return

        for run_id, record in list(self._runs.items()):
            if len(self._runs) < self._max_runs:
                return

            if record.status in TERMINAL_STATUSES:
                del self._runs[run_id]

    async def _drive(
        self,
        record: RunRecord,
        stream_factory: Callable[[], AsyncIterator[dict[str, Any]]],
    ) -> None:
        """Consume one event stream of a run until it pauses or ends."""
        run_id = record.request.run_id

        try:
            async for event in stream_factory():
                if record.cancel_requested:
                    return

                await self._consume(record, event)

                if record.status != RUNNING:
                    return
        except asyncio.CancelledError:
            # cancel() ends the run and publishes the terminal event itself.
            return
        except Exception as err:
            logger.exception("Run %s failed", run_id)
            await self._end(record, FAILED, error=f"The harness failed: {err}")
            return

        if record.status == RUNNING:
            if record.pending:
                await self._pause(record)
            else:
                await self._end(
                    record,
                    FAILED,
                    error="The harness ended the run without a terminal event.",
                )

    async def _pause(self, record: RunRecord) -> None:
        """Pause a run on the approvals its last round stopped at."""
        call_ids = [approval.call_id for approval in record.pending]
        record.status = AWAITING_APPROVAL
        await record.events.publish(run_status(AWAITING_APPROVAL, call_ids=call_ids))
        await record.events.quiesce()
        logger.info(
            "Run %s paused for approval of call(s) %s",
            record.request.run_id,
            ", ".join(call_ids),
        )

    async def _consume(self, record: RunRecord, event: dict[str, Any]) -> None:
        """Publish one driver event and apply the state change it carries."""
        event_type = event.get("type")

        if event_type == APPROVAL_REQUIRED:
            # A round may stop at several write tool calls, so the run only
            # pauses once the stream of the round has ended.
            record.pending.append(
                PendingApproval(
                    call_id=str(event.get("call_id") or ""),
                    tool=str(event.get("tool") or ""),
                    arguments=dict(event.get("arguments") or {}),
                )
            )
            await record.events.publish(event)
            return

        if event_type == RUN_TERMINAL:
            status = event.get("status")

            if status not in TERMINAL_STATUSES:
                await self._end(
                    record,
                    FAILED,
                    error=f"The harness reported an unknown end state: {status}",
                )
                return

            await record.events.publish(event)
            record.status = status
            record.reason = event.get("reason")
            record.error = event.get("error")
            record.pending = []
            await record.events.quiesce()
            logger.info(
                "Run %s ended as %s (%s)",
                record.request.run_id,
                status,
                record.reason or record.error or "no reason",
            )
            return

        await record.events.publish(event)

    async def _end(
        self,
        record: RunRecord,
        status: str,
        *,
        reason: str | None = None,
        error: str | None = None,
    ) -> None:
        """End a run the driver did not end itself."""
        if record.status in TERMINAL_STATUSES:
            return

        record.status = status
        record.reason = reason
        record.error = error
        record.pending = []
        await record.events.publish(run_terminal(status, reason=reason, error=error))
        await record.events.quiesce()

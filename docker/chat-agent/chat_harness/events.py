"""The per-run event log a harness writes and Frigate reads.

Events are kept in order with a sequence number, so a reader can ask for
everything after the last event it saw. That is what lets a paused run be
resumed: the reader reconnects and keeps reading from where it stopped.
"""

import asyncio
from typing import Any


class EventBuffer:
    """An ordered, replayable log of the events of one run."""

    def __init__(self) -> None:
        self._events: list[dict[str, Any]] = []
        self._condition = asyncio.Condition()
        self._quiescent = False

    @property
    def last_seq(self) -> int:
        """Return the sequence number of the newest event, or 0 when empty."""
        return len(self._events)

    async def publish(self, event: dict[str, Any]) -> dict[str, Any]:
        """Append one event and wake every reader.

        Args:
            event: The event, without a sequence number.

        Returns:
            The stored event, including its sequence number.
        """
        async with self._condition:
            stored = {"seq": len(self._events) + 1, **event}
            self._events.append(stored)
            self._condition.notify_all()
            return stored

    async def quiesce(self) -> None:
        """Mark the run as paused or finished, so readers stop waiting."""
        async with self._condition:
            self._quiescent = True
            self._condition.notify_all()

    async def wake(self) -> None:
        """Mark the run as producing events again after a pause."""
        async with self._condition:
            self._quiescent = False
            self._condition.notify_all()

    async def read(self, after: int) -> list[dict[str, Any]]:
        """Return the events after a sequence number, waiting when needed.

        Args:
            after: The last sequence number the reader already has.

        Returns:
            The new events, or an empty list once the run is quiescent and the
            reader has seen everything.
        """
        async with self._condition:
            while True:
                pending = self._events[after:]

                if pending:
                    return list(pending)

                if self._quiescent:
                    return []

                await self._condition.wait()

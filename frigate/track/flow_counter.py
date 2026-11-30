"""Directional crossing counts for configured counting lines."""

import logging
import math
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, Protocol

from frigate.config.camera.flow import (
    FlowAnchorEnum,
    FlowCountingConfig,
    FlowLineConfig,
)

logger = logging.getLogger(__name__)


class FlowObject(Protocol):
    """The subset of a tracked object needed to evaluate a counting line."""

    obj_data: dict[str, Any]

    @property
    def false_positive(self) -> bool: ...


@dataclass(frozen=True)
class FlowCrossing:
    """A single tracked object passing a counting line."""

    camera: str
    line: str
    direction: str
    label: str
    frame_time: float


@dataclass
class _LineState:
    last_side: float = 0.0
    last_count_time: float = float("-inf")


class FlowCounter:
    """Evaluate counting lines against tracked objects on every frame.

    A point's signed side is the cross product of the line vector P1 -> P2 and
    the vector P1 -> P. Crossing from the negative side to the positive side
    counts as the line's ``forward`` direction; the opposite crossing counts as
    ``reverse``.
    """

    def __init__(
        self,
        camera: str,
        config: FlowCountingConfig,
        frame_shape: tuple[int, int],
    ) -> None:
        self.camera = camera
        self.config = config
        self.height, self.width = frame_shape if len(frame_shape) == 2 else (0, 0)
        self.lines = [line for line in config.lines if line.enabled]
        self.states: dict[tuple[str, str], _LineState] = {}

    def process(
        self, frame_time: float, objects: Iterable[FlowObject]
    ) -> list[FlowCrossing]:
        """Return crossings produced by the current frame's tracked objects."""
        if not self.config.enabled or not self.lines:
            return []

        if not self.width or not self.height:
            return []

        crossings: list[FlowCrossing] = []
        active_ids: set[str] = set()

        for obj in objects:
            obj_data = obj.obj_data
            object_id = obj_data.get("id")

            if not object_id:
                continue

            active_ids.add(object_id)
            label = obj_data.get("label", "")

            if obj.false_positive or not label:
                continue

            for line in self.lines:
                if line.labels and label not in line.labels:
                    continue

                crossing = self._evaluate(line, obj_data, object_id, label, frame_time)

                if crossing is not None:
                    crossings.append(crossing)

        self._prune(active_ids)
        return crossings

    def _anchor_point(
        self, line: FlowLineConfig, obj_data: dict[str, Any]
    ) -> tuple[float, float] | None:
        box = obj_data.get("box")

        if not box or len(box) != 4:
            return None

        x1, y1, x2, y2 = (float(value) for value in box)

        if line.anchor == FlowAnchorEnum.center:
            return ((x1 + x2) / 2, (y1 + y2) / 2)

        return ((x1 + x2) / 2, y2)

    def _evaluate(
        self,
        line: FlowLineConfig,
        obj_data: dict[str, Any],
        object_id: str,
        label: str,
        frame_time: float,
    ) -> FlowCrossing | None:
        point = self._anchor_point(line, obj_data)

        if point is None:
            return None

        state_key = (line.name, object_id)
        state = self.states.get(state_key)

        if state is None:
            state = self.states[state_key] = _LineState()

        side = self._signed_side(line, point)
        strong_enough = abs(side) > (line.hysteresis * min(self.height, self.width))

        if not strong_enough:
            # Stay inside the hysteresis band until the object clearly leaves it.
            return None

        previous_side = state.last_side
        state.last_side = side

        if previous_side == 0 or previous_side * side >= 0:
            return None

        if frame_time - state.last_count_time < line.cooldown:
            return None

        state.last_count_time = frame_time
        direction = line.forward if previous_side < 0 < side else line.reverse

        return FlowCrossing(
            camera=self.camera,
            line=line.name,
            direction=direction,
            label=label,
            frame_time=frame_time,
        )

    def _signed_side(self, line: FlowLineConfig, point: tuple[float, float]) -> float:
        (rx1, ry1), (rx2, ry2) = line.coordinates
        x1, y1 = rx1 * self.width, ry1 * self.height
        x2, y2 = rx2 * self.width, ry2 * self.height
        line_length = math.hypot(x2 - x1, y2 - y1)

        if line_length == 0:
            return 0.0

        cross = (x2 - x1) * (point[1] - y1) - (y2 - y1) * (point[0] - x1)

        # Normalize to a signed perpendicular distance in pixels so hysteresis
        # is independent of the line's length on screen.
        return cross / line_length

    def _prune(self, active_ids: set[str]) -> None:
        if not self.states:
            return

        stale = [key for key in self.states if key[1] not in active_ids]

        for key in stale:
            del self.states[key]

"""Tests for directional flow counting."""

import unittest
from dataclasses import dataclass, field
from typing import Any

from frigate.config.camera.flow import (
    FlowAnchorEnum,
    FlowCountingConfig,
    FlowLineConfig,
)
from frigate.track.flow_counter import FlowCounter


@dataclass
class FakeObject:
    id: str
    label: str
    box: list[int]
    false_positive: bool = False
    obj_data: dict[str, Any] = field(init=False)

    def __post_init__(self) -> None:
        self.obj_data = {
            "id": self.id,
            "label": self.label,
            "box": self.box,
        }


def build_counter(
    *,
    labels: list[str] | None = None,
    cooldown: float = 2.0,
    hysteresis: float = 0.01,
    anchor: FlowAnchorEnum = FlowAnchorEnum.bottom_center,
) -> FlowCounter:
    config = FlowCountingConfig(
        enabled=True,
        lines=[
            FlowLineConfig(
                name="gate",
                coordinates=[[0.0, 0.5], [1.0, 0.5]],
                labels=labels or ["person"],
                forward="in",
                reverse="out",
                anchor=anchor,
                hysteresis=hysteresis,
                cooldown=cooldown,
            )
        ],
    )
    return FlowCounter("cam", config, (100, 100))


class TestFlowCounter(unittest.TestCase):
    def test_forward_and_reverse_crossings(self) -> None:
        counter = build_counter()

        above = FakeObject("obj1", "person", [40, 20, 60, 40])
        below = FakeObject("obj1", "person", [40, 60, 60, 80])

        self.assertEqual(counter.process(0.0, [above]), [])
        crossings = counter.process(1.0, [below])

        self.assertEqual(len(crossings), 1)
        self.assertEqual(crossings[0].direction, "in")
        self.assertEqual(crossings[0].line, "gate")
        self.assertEqual(crossings[0].label, "person")

        crossings = counter.process(3.0, [above])

        self.assertEqual(len(crossings), 1)
        self.assertEqual(crossings[0].direction, "out")

    def test_label_filtering(self) -> None:
        counter = build_counter(labels=["person"])

        above = FakeObject("obj1", "car", [40, 20, 60, 40])
        below = FakeObject("obj1", "car", [40, 60, 60, 80])

        self.assertEqual(counter.process(0.0, [above]), [])
        self.assertEqual(counter.process(1.0, [below]), [])

    def test_hysteresis_suppresses_jitter(self) -> None:
        counter = build_counter(hysteresis=0.05)

        above = FakeObject("obj1", "person", [40, 20, 60, 40])
        near_line_above = FakeObject("obj1", "person", [40, 45, 60, 49])
        near_line_below = FakeObject("obj1", "person", [40, 51, 60, 52])

        self.assertEqual(counter.process(0.0, [above]), [])
        self.assertEqual(counter.process(1.0, [near_line_above]), [])
        self.assertEqual(counter.process(2.0, [near_line_below]), [])
        self.assertEqual(counter.process(3.0, [near_line_above]), [])

    def test_cooldown_suppresses_quick_return(self) -> None:
        counter = build_counter(cooldown=2.0)

        above = FakeObject("obj1", "person", [40, 20, 60, 40])
        below = FakeObject("obj1", "person", [40, 60, 60, 80])

        self.assertEqual(counter.process(0.0, [above]), [])
        self.assertEqual(len(counter.process(1.0, [below])), 1)
        self.assertEqual(counter.process(2.0, [above]), [])
        self.assertEqual(len(counter.process(4.0, [below])), 1)

    def test_state_cleared_when_object_disappears(self) -> None:
        counter = build_counter()

        above = FakeObject("obj1", "person", [40, 20, 60, 40])
        below = FakeObject("obj1", "person", [40, 60, 60, 80])

        self.assertEqual(counter.process(0.0, [above]), [])
        self.assertEqual(len(counter.process(1.0, [below])), 1)
        self.assertEqual(counter.process(2.0, []), [])
        self.assertEqual(counter.states, {})

        # A new object reusing the same ID starts from a clean state.
        self.assertEqual(counter.process(3.0, [above]), [])
        self.assertEqual(len(counter.process(4.0, [below])), 1)

    def test_center_anchor(self) -> None:
        counter = build_counter(anchor=FlowAnchorEnum.center)

        # The box bottom is below the line but the center is above it.
        above_center = FakeObject("obj1", "person", [40, 10, 60, 45])
        below_center = FakeObject("obj1", "person", [40, 55, 60, 90])

        self.assertEqual(counter.process(0.0, [above_center]), [])
        crossings = counter.process(1.0, [below_center])

        self.assertEqual(len(crossings), 1)
        self.assertEqual(crossings[0].direction, "in")

    def test_false_positive_objects_are_not_counted(self) -> None:
        counter = build_counter()

        above = FakeObject("obj1", "person", [40, 20, 60, 40], false_positive=True)
        below = FakeObject("obj1", "person", [40, 60, 60, 80], false_positive=True)

        self.assertEqual(counter.process(0.0, [above]), [])
        self.assertEqual(counter.process(1.0, [below]), [])

    def test_disabled_config_does_not_count(self) -> None:
        counter = build_counter()
        counter.config.enabled = False

        above = FakeObject("obj1", "person", [40, 20, 60, 40])
        below = FakeObject("obj1", "person", [40, 60, 60, 80])

        self.assertEqual(counter.process(0.0, [above]), [])
        self.assertEqual(counter.process(1.0, [below]), [])


if __name__ == "__main__":
    unittest.main()

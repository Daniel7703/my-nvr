"""Tests for refined debug-view drawing parameters."""

import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import cv2
import numpy as np

from frigate.camera.state import FLOW_LINE_COLOR, CameraState
from frigate.config import ZoomingModeEnum
from frigate.util.image import draw_box_with_label


def _tracked_object(
    *,
    frame_time: float = 100.0,
    stationary: bool = False,
    label: str = "person",
    obj_id: str = "1",
    current_attributes: list | None = None,
    current_zones: list[str] | None = None,
    path_data: list | None = None,
) -> SimpleNamespace:
    return SimpleNamespace(
        to_dict=lambda: {
            "frame_time": frame_time,
            "stationary": stationary,
            "label": label,
            "id": obj_id,
            "box": [20, 20, 80, 80],
            "sub_label": None,
            "recognized_license_plate": None,
            "score": 0.9,
            "area": 3600,
            "current_estimated_speed": 0.0,
            "current_attributes": current_attributes or [],
            "current_zones": current_zones or [],
            "path_data": path_data or [],
        }
    )


def _flow_line() -> SimpleNamespace:
    return SimpleNamespace(
        name="mid",
        enabled=True,
        coordinates=[[0.1, 0.5], [0.9, 0.5]],
    )


def _state(
    tracked_objects: dict | None = None,
    zones: dict | None = None,
    ptz: bool = False,
    zooming: ZoomingModeEnum = ZoomingModeEnum.disabled,
    motion_boxes: list | None = None,
    regions: list | None = None,
    flow_lines: list | None = None,
) -> CameraState:
    state = CameraState.__new__(CameraState)
    state.name = "test"
    state.model = SimpleNamespace(colormap={"person": (0, 255, 0)})
    state.camera_config = SimpleNamespace(
        motion=SimpleNamespace(rasterized_mask=None),
        detect=SimpleNamespace(width=320, height=180),
        zones=zones or {},
        flow_counting=SimpleNamespace(lines=flow_lines or []),
        onvif=SimpleNamespace(
            autotracking=SimpleNamespace(
                enabled=ptz,
                zooming=zooming,
                zoom_factor=1,
            )
        ),
    )
    state.ptz_autotracker_thread = SimpleNamespace(
        autotracker_init={"test": ptz},
        tracked_object={"test": SimpleNamespace(obj_data={"id": "1"}) if ptz else None},
    )
    state._current_frame = np.zeros((270, 320), np.uint8)
    state.current_frame_time = 100.0
    state.tracked_objects = tracked_objects or {}
    state.motion_boxes = motion_boxes or []
    state.regions = regions or []
    state.current_frame_lock = threading.Lock()
    return state


class TestDrawBoxWithLabelDefaults(unittest.TestCase):
    def test_default_parameters_match_explicit_line_8_and_thickness_two(self) -> None:
        default_frame = np.zeros((120, 160, 3), np.uint8)
        explicit_frame = np.zeros((120, 160, 3), np.uint8)

        draw_box_with_label(default_frame, 10, 20, 100, 90, "person", "90% 3600")
        draw_box_with_label(
            explicit_frame,
            10,
            20,
            100,
            90,
            "person",
            "90% 3600",
            line_type=cv2.LINE_8,
            text_thickness=2,
        )

        np.testing.assert_array_equal(default_frame, explicit_frame)


class TestDebugBoundingBoxDrawing(unittest.TestCase):
    def _draw(self, obj: SimpleNamespace, ptz: bool = False):
        state = _state({"1": obj}, ptz=ptz)
        with patch("frigate.camera.state.draw_box_with_label") as draw:
            state.get_current_frame({"bounding_boxes": 1})
        return draw.call_args_list

    def assert_crisp_box_with_smooth_label(self, call) -> None:
        self.assertEqual(call.kwargs["line_type"], cv2.LINE_8)
        self.assertEqual(call.kwargs["text_line_type"], cv2.LINE_AA)
        self.assertEqual(call.kwargs["text_thickness"], 1)

    def test_moving_box_uses_one_pixel_and_antialiasing(self) -> None:
        calls = self._draw(_tracked_object())

        self.assertEqual(calls[0].kwargs["thickness"], 1)
        self.assert_crisp_box_with_smooth_label(calls[0])
        self.assertEqual(calls[0].kwargs["color"], (0, 255, 0))

    def test_stationary_box_uses_one_pixel_and_antialiasing(self) -> None:
        calls = self._draw(_tracked_object(stationary=True))

        self.assertEqual(calls[0].kwargs["thickness"], 1)
        self.assert_crisp_box_with_smooth_label(calls[0])
        self.assertEqual(calls[0].kwargs["color"], (220, 220, 220))

    def test_stale_box_uses_one_pixel_and_antialiasing(self) -> None:
        calls = self._draw(_tracked_object(frame_time=50.0))

        self.assertEqual(calls[0].kwargs["thickness"], 1)
        self.assert_crisp_box_with_smooth_label(calls[0])
        self.assertEqual(calls[0].kwargs["color"], (255, 0, 0))

    def test_ptz_autotrack_box_is_at_most_two_pixels(self) -> None:
        calls = self._draw(_tracked_object(), ptz=True)

        self.assertLessEqual(calls[0].kwargs["thickness"], 2)
        self.assert_crisp_box_with_smooth_label(calls[0])

    def test_attribute_boxes_inherit_thin_antialiased_style(self) -> None:
        calls = self._draw(
            _tracked_object(
                current_attributes=[
                    {
                        "box": [30, 30, 50, 50],
                        "label": "face",
                        "score": 0.8,
                    }
                ]
            )
        )

        attribute_call = calls[1]
        self.assertEqual(attribute_call.kwargs["thickness"], 1)
        self.assert_crisp_box_with_smooth_label(attribute_call)


class TestOtherDebugOverlays(unittest.TestCase):
    def test_motion_boxes_use_one_pixel_crisp_outline(self) -> None:
        state = _state(motion_boxes=[(5, 5, 25, 25)])
        with patch("frigate.camera.state.cv2.rectangle") as draw:
            state.get_current_frame({"motion_boxes": 1})

        draw.assert_called_once()
        self.assertEqual(draw.call_args.args[4], 1)
        self.assertEqual(draw.call_args.kwargs["lineType"], cv2.LINE_8)

    def test_regions_use_one_pixel_crisp_outline(self) -> None:
        state = _state(regions=[(5, 5, 25, 25)])
        with patch("frigate.camera.state.cv2.rectangle") as draw:
            state.get_current_frame({"regions": 1})

        draw.assert_called_once()
        self.assertEqual(draw.call_args.args[4], 1)
        self.assertEqual(draw.call_args.kwargs["lineType"], cv2.LINE_8)

    def test_paths_use_small_dots_and_thin_lines(self) -> None:
        state = _state(
            {
                "1": _tracked_object(
                    path_data=[[(0.1, 0.2)], [(0.2, 0.3)]],
                )
            }
        )
        with (
            patch("frigate.camera.state.cv2.circle") as dot,
            patch("frigate.camera.state.cv2.line") as segment,
        ):
            state.get_current_frame({"paths": 1})

        self.assertEqual(dot.call_count, 2)
        for call in dot.call_args_list:
            self.assertEqual(call.args[2], 3)
        self.assertEqual(segment.call_count, 2)
        for call in segment.call_args_list:
            self.assertEqual(call.args[4], 1)
            self.assertEqual(call.kwargs["lineType"], cv2.LINE_AA)

    def test_flow_lines_use_thin_strokes(self) -> None:
        state = _state(flow_lines=[_flow_line()])
        with (
            patch("frigate.camera.state.cv2.line") as line,
            patch("frigate.camera.state.cv2.circle") as dot,
            patch("frigate.camera.state.cv2.arrowedLine") as arrow,
            patch("frigate.camera.state.cv2.putText") as text,
        ):
            state.get_current_frame({"flow": 1})

        line.assert_called_once()
        self.assertEqual(line.call_args.args[4], 1)
        self.assertEqual(line.call_args.kwargs["lineType"], cv2.LINE_AA)
        self.assertEqual(line.call_args.args[3], FLOW_LINE_COLOR)

        self.assertEqual(dot.call_count, 2)
        for call in dot.call_args_list:
            self.assertEqual(call.args[2], 3)

        arrow.assert_called_once()
        self.assertEqual(arrow.call_args.args[4], 1)
        self.assertEqual(arrow.call_args.args[5], cv2.LINE_AA)
        self.assertEqual(arrow.call_args.kwargs["tipLength"], 0.3)

        self.assertEqual(text.call_count, 2)
        self.assertEqual(text.call_args_list[0].args[6], 3)
        self.assertEqual(text.call_args_list[1].args[6], 1)

    def test_ptz_zoom_guide_uses_one_pixel(self) -> None:
        state = _state(
            {"1": _tracked_object()},
            ptz=True,
            zooming=ZoomingModeEnum.absolute,
        )
        with (
            patch("frigate.camera.state.draw_box_with_label"),
            patch("frigate.camera.state.cv2.rectangle") as draw,
        ):
            state.get_current_frame({"bounding_boxes": 1})

        draw.assert_called_once()
        self.assertEqual(draw.call_args.args[4], 1)
        self.assertEqual(draw.call_args.kwargs["lineType"], cv2.LINE_AA)


class TestDebugZoneDrawing(unittest.TestCase):
    def _draw(self, zones: dict, current_zones: list[str]):
        state = _state(
            {"1": _tracked_object(current_zones=current_zones)},
            zones=zones,
        )
        with patch("frigate.camera.state.cv2.drawContours") as draw:
            state.get_current_frame({"zones": 1})
        return draw

    def _zone(self, enabled: bool = True) -> SimpleNamespace:
        return SimpleNamespace(
            enabled=enabled,
            contour=np.array([[10, 10], [100, 10], [100, 100], [10, 100]]),
            color=(255, 0, 0),
        )

    def test_unoccupied_zone_uses_one_pixel_and_antialiasing(self) -> None:
        draw = self._draw({"yard": self._zone()}, [])

        draw.assert_called_once()
        self.assertEqual(draw.call_args.args[4], 1)
        self.assertEqual(draw.call_args.kwargs["lineType"], cv2.LINE_AA)

    def test_occupied_zone_stays_one_pixel(self) -> None:
        draw = self._draw({"yard": self._zone()}, ["yard"])

        draw.assert_called_once()
        self.assertEqual(draw.call_args.args[4], 1)
        self.assertEqual(draw.call_args.kwargs["lineType"], cv2.LINE_AA)

    def test_disabled_zone_is_not_drawn(self) -> None:
        draw = self._draw({"yard": self._zone(enabled=False)}, [])

        draw.assert_not_called()


if __name__ == "__main__":
    unittest.main()

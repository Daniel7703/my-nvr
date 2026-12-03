"""Tests for face and license plate target candidate construction."""

import unittest

import cv2
import numpy as np

from frigate.data_processing.common.face.detector import DetectionResult
from frigate.data_processing.common.license_plate.mixin import (
    LicensePlateProcessingMixin,
)
from frigate.data_processing.common.target_candidates import (
    FACE_KIND,
    PLATE_KIND,
    TargetCandidate,
    build_candidate,
    build_face_candidates,
    build_plate_candidates,
    candidate_score,
    expand_box,
    exposure_score,
    map_box_to_source,
    normalized_box,
    polygon_to_box,
    resize_for_detection,
    selection_padding,
    sharpness_score,
    sort_candidates,
)


class TestDetectionScaling(unittest.TestCase):
    def test_caps_face_detection_height(self):
        image = np.zeros((2160, 3840, 3), np.uint8)

        resized, scale = resize_for_detection(image, max_height=1080)

        self.assertEqual(resized.shape[:2], (1080, 1920))
        self.assertAlmostEqual(scale, 0.5)

    def test_caps_plate_detection_long_side(self):
        image = np.zeros((800, 1200, 3), np.uint8)

        resized, scale = resize_for_detection(image, max_side=960)

        self.assertEqual(resized.shape[:2], (640, 960))
        self.assertAlmostEqual(scale, 0.8)

    def test_small_images_are_not_resized(self):
        image = np.zeros((480, 640, 3), np.uint8)

        resized, scale = resize_for_detection(image, max_height=1080, max_side=960)

        self.assertIs(resized, image)
        self.assertEqual(scale, 1.0)

    def test_maps_4k_detection_boxes_back_within_one_pixel(self):
        scale = 1080 / 2160
        detection_box = (101, 203, 157, 261)

        mapped = map_box_to_source(detection_box, scale, 3840, 2160)

        self.assertLessEqual(abs(mapped[0] - 202), 1)
        self.assertLessEqual(abs(mapped[1] - 406), 1)
        self.assertLessEqual(abs(mapped[2] - 314), 1)
        self.assertLessEqual(abs(mapped[3] - 522), 1)

    def test_mapped_boxes_are_clamped_to_the_image(self):
        self.assertEqual(
            map_box_to_source((-10, -10, 5000, 5000), 1.0, 640, 480),
            (0, 0, 640, 480),
        )


class TestCandidateBuilding(unittest.TestCase):
    def test_polygon_to_box(self):
        points = np.array([[10, 20], [50, 18], [52, 40], [12, 42]])

        self.assertEqual(polygon_to_box(points), (10, 18, 52, 42))

    def test_builds_multiple_plate_candidates(self):
        image = np.zeros((200, 400, 3), np.uint8)
        boxes = [
            np.array([[10, 20], [60, 20], [60, 45], [10, 45]]),
            np.array([[200, 80], [280, 80], [280, 110], [200, 110]]),
        ]

        candidates = build_plate_candidates(image, boxes, [0.9, 0.8])

        self.assertEqual(len(candidates), 2)
        self.assertTrue(all(c.kind == PLATE_KIND for c in candidates))
        self.assertEqual({c.confidence for c in candidates}, {0.9, 0.8})
        self.assertEqual(
            {c.box for c in candidates}, {(10, 20, 60, 45), (200, 80, 280, 110)}
        )

    def test_builds_no_plate_candidates_for_empty_detections(self):
        image = np.zeros((200, 400, 3), np.uint8)

        self.assertEqual(build_plate_candidates(image, [], []), [])

    def test_builds_face_candidate_with_landmarks(self):
        image = np.zeros((200, 200, 3), np.uint8)
        landmarks = (
            (10.0, 10.0),
            (30.0, 10.0),
            (20.0, 20.0),
            (12.0, 30.0),
            (28.0, 30.0),
        )
        detection = DetectionResult(
            face=(5, 5, 45, 55), landmarks=landmarks, confidence=0.95
        )

        candidates = build_face_candidates(image, [detection])

        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0].kind, FACE_KIND)
        self.assertEqual(candidates[0].box, (5, 5, 45, 55))
        self.assertEqual(candidates[0].confidence, 0.95)
        self.assertEqual(candidates[0].landmarks, landmarks)

    def test_candidates_are_sorted_by_score_then_position(self):
        candidates = [
            TargetCandidate(PLATE_KIND, (0, 50, 10, 60), 0.5, score=0.5),
            TargetCandidate(PLATE_KIND, (0, 10, 10, 20), 0.9, score=0.9),
            TargetCandidate(PLATE_KIND, (20, 10, 30, 20), 0.9, score=0.9),
        ]

        sorted_candidates = sort_candidates(candidates)

        self.assertEqual(
            [c.box for c in sorted_candidates],
            [(0, 10, 10, 20), (20, 10, 30, 20), (0, 50, 10, 60)],
        )


class TestQualityScores(unittest.TestCase):
    def test_blurred_crops_score_lower_than_sharp_crops(self):
        sharp = np.zeros((100, 100, 3), np.uint8)
        sharp[::2, ::2] = 255
        blurred = cv2.GaussianBlur(sharp, (21, 21), 0)

        self.assertGreater(sharpness_score(sharp), sharpness_score(blurred))

    def test_mid_gray_exposure_scores_higher_than_clipped_images(self):
        mid = np.full((50, 50, 3), 127, np.uint8)
        dark = np.zeros((50, 50, 3), np.uint8)
        bright = np.full((50, 50, 3), 255, np.uint8)

        self.assertGreater(exposure_score(mid), exposure_score(dark))
        self.assertGreater(exposure_score(mid), exposure_score(bright))

    def test_candidate_score_stays_between_zero_and_one(self):
        scores = [
            candidate_score(FACE_KIND, (0, 0, 20, 20), 0.0, 0.0, 0.0),
            candidate_score(FACE_KIND, (0, 0, 500, 500), 1.0, 5000.0, 1.0),
            candidate_score(PLATE_KIND, (0, 0, 120, 60), 0.8, 250.0, 0.7),
        ]

        for score in scores:
            self.assertGreaterEqual(score, 0.0)
            self.assertLessEqual(score, 1.0)

    def test_larger_target_area_scores_higher(self):
        small = build_candidate(
            PLATE_KIND, (0, 0, 20, 10), 0.8, np.full((50, 50, 3), 127, np.uint8)
        )
        large = build_candidate(
            PLATE_KIND, (0, 0, 120, 60), 0.8, np.full((50, 50, 3), 127, np.uint8)
        )

        self.assertGreater(large.score, small.score)


class TestSelectionExpansion(unittest.TestCase):
    def test_face_padding_is_between_15_and_25_percent(self):
        self.assertGreaterEqual(selection_padding(FACE_KIND), 0.15)
        self.assertLessEqual(selection_padding(FACE_KIND), 0.25)

    def test_plate_padding_is_between_10_and_15_percent(self):
        self.assertGreaterEqual(selection_padding(PLATE_KIND), 0.10)
        self.assertLessEqual(selection_padding(PLATE_KIND), 0.15)

    def test_expands_face_box_on_every_side(self):
        self.assertEqual(
            expand_box((100, 100, 200, 220), 0.20, 1920, 1080),
            (80, 76, 220, 244),
        )

    def test_expanded_box_is_clamped_to_the_frame(self):
        self.assertEqual(
            expand_box((0, 0, 300, 200), 0.25, 320, 240),
            (0, 0, 320, 240),
        )
        self.assertEqual(
            expand_box((300, 220, 320, 240), 0.25, 320, 240),
            (295, 215, 320, 240),
        )

    def test_normalized_box_uses_source_dimensions(self):
        self.assertEqual(
            normalized_box((100, 50, 300, 250), 400, 500),
            (0.25, 0.1, 0.75, 0.5),
        )


class TestPlatePolygonFiltering(unittest.TestCase):
    def test_valid_polygons_keep_their_scores(self):
        processor = LicensePlateProcessingMixin.__new__(LicensePlateProcessingMixin)
        valid = np.array([[10, 20], [60, 20], [60, 45], [10, 45]], np.int32)
        out_of_bounds = np.array([[-10, 0], [10, 0], [10, 10], [-10, 10]], np.int32)

        boxes, scores = processor._filter_polygon_with_scores(
            [valid, out_of_bounds], [0.9, 0.4], (100, 100)
        )

        self.assertEqual(len(boxes), 1)
        self.assertEqual(scores, [0.9])
        np.testing.assert_array_equal(boxes[0], valid)


if __name__ == "__main__":
    unittest.main()

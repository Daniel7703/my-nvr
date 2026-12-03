"""Tests for pause frame candidate detection requests and dispatch."""

import base64
import json
import os
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

import cv2
import numpy as np
import zmq

from frigate.comms import embeddings_updater
from frigate.comms.embeddings_updater import (
    EmbeddingsRequestor,
    EmbeddingsResponder,
)
from frigate.data_processing.common.face.detector import DetectionResult
from frigate.data_processing.common.target_candidates import (
    FACE_KIND,
    PLATE_KIND,
    TARGET_CANDIDATE_TIMEOUT_MS,
)
from frigate.data_processing.real_time.face import FaceRealTimeProcessor
from frigate.data_processing.real_time.license_plate import (
    LicensePlateRealTimeProcessor,
)
from frigate.embeddings import EmbeddingsContext
from frigate.embeddings.maintainer import EmbeddingMaintainer


class StubFaceProcessor(FaceRealTimeProcessor):
    def __init__(self, detections: list[DetectionResult]) -> None:
        self.detections = detections

    def detect_faces(self, image, threshold=None):
        return self.detections


class StubPlateProcessor(LicensePlateRealTimeProcessor):
    def __init__(self, boxes, scores) -> None:
        self.boxes = boxes
        self.scores = scores

    def detect_plate_boxes(self, image):
        return self.boxes, self.scores


def _encode(image: np.ndarray) -> str:
    ok, buffer = cv2.imencode(".jpg", image)
    assert ok
    return base64.b64encode(buffer.tobytes()).decode("ascii")


def _face_row(box=(40, 50, 120, 150), confidence=0.9) -> DetectionResult:
    x1, y1, x2, y2 = box
    return DetectionResult(
        face=box,
        landmarks=(
            (x1 + 10.0, y1 + 10.0),
            (x2 - 10.0, y1 + 10.0),
            ((x1 + x2) / 2, (y1 + y2) / 2),
            (x1 + 10.0, y2 - 10.0),
            (x2 - 10.0, y2 - 10.0),
        ),
        confidence=confidence,
    )


def _maintainer(*processors) -> EmbeddingMaintainer:
    maintainer = EmbeddingMaintainer.__new__(EmbeddingMaintainer)
    maintainer.realtime_processors = list(processors)
    return maintainer


class TestFaceRecognitionResult(unittest.TestCase):
    def _processor(self, classified) -> FaceRealTimeProcessor:
        processor = FaceRealTimeProcessor.__new__(FaceRealTimeProcessor)
        processor.face_detector = Mock()
        processor.face_detector.detect.return_value = _face_row(box=(10, 10, 110, 130))
        processor.recognizer = Mock()
        processor.recognizer.classify.return_value = classified
        processor.face_config = Mock(unknown_score=0.8)
        return processor

    def test_low_confidence_is_marked_unknown(self):
        processor = self._processor(("Alice", np.float32(0.6)))
        image = np.full((160, 160, 3), 127, np.uint8)

        result = processor.handle_request("recognize_face", {"image": _encode(image)})

        self.assertIsInstance(result["is_unknown"], bool)
        self.assertIsInstance(result["score"], float)
        self.assertTrue(result["is_unknown"])
        self.assertEqual(result["face_name"], "unknown")
        json.dumps(result)

    def test_confident_match_is_not_unknown(self):
        processor = self._processor(("Alice", np.float32(0.95)))
        image = np.full((160, 160, 3), 127, np.uint8)

        result = processor.handle_request("recognize_face", {"image": _encode(image)})

        self.assertIsInstance(result["is_unknown"], bool)
        self.assertIsInstance(result["score"], float)
        self.assertFalse(result["is_unknown"])
        self.assertEqual(result["face_name"], "Alice")
        json.dumps(result)


class TestDetectTargetDispatch(unittest.TestCase):
    def test_returns_scored_face_candidates_with_source_crops(self):
        image = np.full((300, 400, 3), 127, np.uint8)
        maintainer = _maintainer(StubFaceProcessor([_face_row()]))

        result = maintainer._detect_targets(
            {
                "types": [FACE_KIND],
                "frames": [
                    {
                        "index": 0,
                        "frame_time": 1000.0,
                        "stream_type": "main",
                        "image": _encode(image),
                    }
                ],
            }
        )

        self.assertTrue(result["success"])
        self.assertEqual(result["unavailable_types"], [])
        frame = result["frames"][0]
        self.assertEqual((frame["width"], frame["height"]), (400, 300))
        self.assertEqual(frame["candidates"][0]["kind"], FACE_KIND)
        self.assertEqual(frame["candidates"][0]["box"], [40, 50, 120, 150])
        self.assertEqual(
            frame["candidates"][0]["normalized_box"], [0.1, 0.1667, 0.3, 0.5]
        )
        self.assertEqual(frame["candidates"][0]["selection_box"], [24, 30, 136, 170])
        self.assertEqual(frame["candidates"][0]["crop_width"], 112)
        self.assertEqual(frame["candidates"][0]["crop_height"], 140)

        crop = cv2.imdecode(
            np.frombuffer(
                base64.b64decode(frame["candidates"][0]["crop"]), dtype=np.uint8
            ),
            cv2.IMREAD_COLOR,
        )
        self.assertEqual(crop.shape[:2], (140, 112))

    def test_detects_faces_and_plates_in_the_same_frame(self):
        image = np.full((300, 400, 3), 127, np.uint8)
        plate = np.array([[200, 100], [300, 100], [300, 140], [200, 140]])
        maintainer = _maintainer(
            StubFaceProcessor([_face_row()]),
            StubPlateProcessor([plate], [0.8]),
        )

        result = maintainer._detect_targets(
            {
                "types": [FACE_KIND, PLATE_KIND],
                "frames": [
                    {
                        "index": 0,
                        "frame_time": 1000.0,
                        "stream_type": "main",
                        "image": _encode(image),
                    }
                ],
            }
        )

        candidates = result["frames"][0]["candidates"]
        self.assertEqual(
            {candidate["kind"] for candidate in candidates}, {FACE_KIND, PLATE_KIND}
        )
        self.assertTrue(
            all(0.0 <= candidate["score"] <= 1.0 for candidate in candidates)
        )

    def test_frames_are_sorted_by_best_candidate_score(self):
        image = np.full((300, 400, 3), 127, np.uint8)
        encoded = _encode(image)
        maintainer = _maintainer(StubFaceProcessor([_face_row(box=(20, 20, 60, 70))]))

        result = maintainer._detect_targets(
            {
                "types": [FACE_KIND],
                "frames": [
                    {"index": 0, "frame_time": 1001.0, "image": encoded},
                    {"index": 1, "frame_time": 1000.0, "image": encoded},
                ],
            }
        )

        # the stubbed detector returns the same face for both frames, so the
        # earlier frame wins the score tie
        self.assertEqual(
            [frame["frame_time"] for frame in result["frames"]], [1000.0, 1001.0]
        )

    def test_reports_types_without_a_loaded_model(self):
        image = np.full((100, 100, 3), 127, np.uint8)
        maintainer = _maintainer(StubFaceProcessor([]))

        result = maintainer._detect_targets(
            {
                "types": [FACE_KIND, PLATE_KIND],
                "frames": [{"index": 0, "frame_time": 1000.0, "image": _encode(image)}],
            }
        )

        self.assertEqual(result["unavailable_types"], [PLATE_KIND])

    def test_invalid_frame_reports_an_error_without_failing_the_request(self):
        maintainer = _maintainer(StubFaceProcessor([]))

        result = maintainer._detect_targets(
            {
                "types": [FACE_KIND],
                "frames": [{"index": 3, "frame_time": 1000.0, "image": "not-base64"}],
            }
        )

        self.assertTrue(result["success"])
        self.assertEqual(result["frames"][0]["error"], "Invalid image data")
        self.assertEqual(result["frames"][0]["candidates"], [])

    def test_frame_count_is_limited(self):
        image = np.zeros((50, 50, 3), np.uint8)
        encoded = _encode(image)
        maintainer = _maintainer(StubFaceProcessor([]))

        result = maintainer._detect_targets(
            {
                "types": [FACE_KIND],
                "frames": [
                    {"index": index, "frame_time": float(index), "image": encoded}
                    for index in range(8)
                ],
            }
        )

        self.assertEqual(len(result["frames"]), 5)


class TestEmbeddingsContextDetection(unittest.TestCase):
    def setUp(self):
        self.context = EmbeddingsContext.__new__(EmbeddingsContext)
        self.context.requestor = Mock()

    def test_sends_encoded_frames_and_bounds_the_wait(self):
        self.context.requestor.send_data.return_value = {
            "success": True,
            "frames": [],
        }

        result = self.context.detect_targets(
            [
                {
                    "frame_time": 1000.0,
                    "stream_type": "main",
                    "image": b"frame-bytes",
                }
            ],
            [FACE_KIND],
        )

        self.assertTrue(result["success"])
        topic, payload = self.context.requestor.send_data.call_args.args
        self.assertEqual(topic, "detect_targets")
        self.assertEqual(payload["types"], [FACE_KIND])
        self.assertEqual(payload["frames"][0]["index"], 0)
        self.assertEqual(payload["frames"][0]["stream_type"], "main")
        self.assertEqual(
            base64.b64decode(payload["frames"][0]["image"]), b"frame-bytes"
        )
        self.assertEqual(
            self.context.requestor.send_data.call_args.kwargs,
            {"timeout_ms": TARGET_CANDIDATE_TIMEOUT_MS},
        )

    def test_returns_none_when_the_request_times_out(self):
        self.context.requestor.send_data.return_value = ""

        self.assertIsNone(self.context.detect_targets([], [FACE_KIND]))

    def test_register_face_batch_encodes_every_sample(self):
        self.context.requestor.send_data.return_value = {"success": True}

        result = self.context.register_face_batch("Alice", [b"one", b"two", b"three"])

        self.assertTrue(result["success"])
        topic, payload = self.context.requestor.send_data.call_args.args
        self.assertEqual(topic, "register_face_batch")
        self.assertEqual(payload["face_name"], "Alice")
        self.assertEqual(
            [base64.b64decode(image) for image in payload["images"]],
            [b"one", b"two", b"three"],
        )


class TestDetectTargetsOverZMQ(unittest.TestCase):
    def test_round_trip_returns_candidate_structure(self):
        image = np.full((120, 160, 3), 127, np.uint8)
        maintainer = _maintainer(StubFaceProcessor([_face_row((20, 20, 80, 90))]))

        def handler(topic, data):
            if topic == "detect_targets":
                return maintainer._detect_targets(data)
            return None

        with tempfile.TemporaryDirectory() as tmp:
            address = f"ipc://{os.path.join(tmp, 'embeddings')}"

            with patch.object(embeddings_updater, "SOCKET_REP_REQ", address):
                responder = EmbeddingsResponder()
                requestor = EmbeddingsRequestor()

            stop = threading.Event()

            def serve() -> None:
                while not stop.is_set():
                    responder.check_for_request(handler)

            thread = threading.Thread(target=serve, daemon=True)
            thread.start()

            try:
                response = requestor.send_data(
                    "detect_targets",
                    {
                        "types": [FACE_KIND],
                        "frames": [
                            {
                                "index": 0,
                                "frame_time": 1000.0,
                                "stream_type": "main",
                                "image": base64.b64encode(
                                    cv2.imencode(".jpg", image)[1].tobytes()
                                ).decode("ascii"),
                            }
                        ],
                    },
                    timeout_ms=2000,
                )
            finally:
                stop.set()
                thread.join(timeout=2)
                requestor.stop()
                responder.stop()

        self.assertIsInstance(response, dict)
        self.assertTrue(response["success"])
        self.assertEqual(response["frames"][0]["candidates"][0]["kind"], FACE_KIND)

    def test_timeout_resets_the_request_socket(self):
        with tempfile.TemporaryDirectory() as tmp:
            address = f"ipc://{os.path.join(tmp, 'unresponsive')}"
            context = zmq.Context()
            server = context.socket(zmq.REP)
            server.bind(address)

            with patch.object(embeddings_updater, "SOCKET_REP_REQ", address):
                requestor = EmbeddingsRequestor()

            original_socket = requestor.socket
            result = requestor.send_data("detect_targets", {}, timeout_ms=50)

            self.assertEqual(result, "")
            self.assertIsNot(requestor.socket, original_socket)

            requestor.stop()
            server.close(linger=0)
            context.destroy(linger=0)


if __name__ == "__main__":
    unittest.main()

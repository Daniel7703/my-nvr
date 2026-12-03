"""Handle processing images for face detection and recognition."""

import base64
import logging
import secrets
from typing import Any

import cv2
import numpy as np

from frigate.comms.embeddings_updater import EmbeddingsRequestEnum
from frigate.comms.event_metadata_updater import EventMetadataPublisher
from frigate.comms.inter_process import InterProcessRequestor
from frigate.config import FrigateConfig
from frigate.data_processing.common.license_plate.mixin import (
    LicensePlateProcessingMixin,
)
from frigate.data_processing.common.license_plate.model import (
    LicensePlateModelRunner,
)

from ..types import DataProcessorMetrics
from .api import RealTimeProcessorApi

logger = logging.getLogger(__name__)


class LicensePlateRealTimeProcessor(LicensePlateProcessingMixin, RealTimeProcessorApi):
    def __init__(
        self,
        config: FrigateConfig,
        requestor: InterProcessRequestor,
        sub_label_publisher: EventMetadataPublisher,
        metrics: DataProcessorMetrics,
        model_runner: LicensePlateModelRunner,
        detected_license_plates: dict[str, dict[str, Any]],
    ):
        self.requestor = requestor
        self.detected_license_plates = detected_license_plates
        self.model_runner = model_runner
        self.lpr_config = config.lpr
        self.config = config
        self.sub_label_publisher = sub_label_publisher
        self.camera_current_cars: dict[str, list[str]] = {}
        super().__init__(config, metrics)

    CONFIG_UPDATE_TOPIC = "config/lpr"

    def update_config(self, topic: str, payload: Any) -> None:
        """Update LPR config at runtime."""
        if topic != self.CONFIG_UPDATE_TOPIC:
            return

        previous_min_area = self.config.lpr.min_area
        self.config.lpr = payload
        self.lpr_config = payload

        for camera_config in self.config.cameras.values():
            if camera_config.lpr.min_area == previous_min_area:
                camera_config.lpr.min_area = payload.min_area

        logger.debug("LPR config updated dynamically")

    def process_frame(
        self,
        obj_data: dict[str, Any],
        frame: np.ndarray,
        dedicated_lpr: bool = False,
    ) -> None:
        """Look for license plates in image."""
        self.lpr_process(obj_data, frame, dedicated_lpr)

    def handle_request(
        self, topic: str, request_data: dict[str, Any]
    ) -> dict[str, Any] | None:
        if topic == EmbeddingsRequestEnum.recognize_plate.value:
            return self._recognize_plate_crop(request_data)

        return None

    def detect_plate_boxes(
        self, image: np.ndarray
    ) -> tuple[list[np.ndarray], list[float]]:
        """Detect every license plate in a pause frame for target selection."""
        return self._detect_with_scores(image, 0)

    def _recognize_plate_crop(self, request_data: dict[str, Any]) -> dict[str, Any]:
        """Run OCR on a license plate crop selected in the review page."""
        encoded = request_data.get("image")

        if not encoded:
            return {"success": False, "message": "No image provided."}

        try:
            image = cv2.imdecode(
                np.frombuffer(base64.b64decode(encoded), dtype=np.uint8),
                cv2.IMREAD_COLOR,
            )
        except (TypeError, ValueError) as err:
            logger.warning("Unable to decode license plate crop: %s", err)
            return {"success": False, "message": "Invalid image data."}

        if image is None:
            return {  # type: ignore[unreachable]
                "success": False,
                "message": "Invalid image data.",
            }

        camera = request_data.get("camera")

        if camera not in self.config.cameras:
            camera = next(iter(self.config.cameras), "")

        if not camera:
            return {"success": False, "message": "No cameras configured."}

        crop_id = f"crop-{secrets.token_hex(4)}"
        plates, confidences, _ = self._process_license_plate(camera, crop_id, image, 0)

        if not plates:
            return {
                "success": False,
                "message": "No license plate detected in the selected region.",
            }

        scores = confidences[0] if confidences else []
        confidence = sum(scores) / len(scores) if scores else 0.0

        return {"success": True, "plate": plates[0], "confidence": confidence}

    def expire_object(self, object_id: str, camera: str) -> None:
        """Expire lpr objects."""
        self.lpr_expire(object_id, camera)

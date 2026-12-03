"""Build face and license plate candidates from detector output."""

from dataclasses import dataclass, replace

import cv2
import numpy as np

FACE_KIND = "face"
PLATE_KIND = "plate"

FACE_MAX_DETECTION_HEIGHT = 1080
PLATE_MAX_DETECTION_SIDE = 960

# candidate sampling limits for the pause frame endpoint
DEFAULT_TARGET_WINDOW = 0.5
MAX_TARGET_WINDOW = 2.0
DEFAULT_TARGET_FRAMES = 5
MAX_TARGET_FRAMES = 5
TARGET_CANDIDATE_TIMEOUT_MS = 15000

# selection padding is a fraction of the detected box on each side
FACE_SELECTION_PADDING = 0.20
PLATE_SELECTION_PADDING = 0.125

# Laplacian variance above this is treated as fully sharp when ranking
SHARPNESS_REFERENCE = 500.0

# Detected area above this is treated as fully sized when ranking
AREA_REFERENCE = {
    FACE_KIND: 40000.0,
    PLATE_KIND: 12000.0,
}

SCORE_WEIGHTS = {
    "sharpness": 0.35,
    "confidence": 0.30,
    "area": 0.20,
    "exposure": 0.15,
}


@dataclass(frozen=True)
class TargetCandidate:
    """A detected face or plate region in source image coordinates."""

    kind: str
    box: tuple[int, int, int, int]
    confidence: float
    landmarks: tuple[tuple[float, float], ...] | None = None
    sharpness: float = 0.0
    exposure: float = 0.0
    score: float = 0.0

    @property
    def width(self) -> int:
        return max(self.box[2] - self.box[0], 0)

    @property
    def height(self) -> int:
        return max(self.box[3] - self.box[1], 0)

    @property
    def area(self) -> int:
        return self.width * self.height


def resize_for_detection(
    image: np.ndarray,
    max_height: int | None = None,
    max_side: int | None = None,
) -> tuple[np.ndarray, float]:
    """Downscale an image to the detector limit.

    Returns the image to run detection on and the scale factor from source to
    detection coordinates. The factor is 1.0 when no downscale is needed.
    """
    height, width = image.shape[:2]
    scale = 1.0

    if max_height is not None and height > max_height:
        scale = max_height / height

    if max_side is not None and max(height, width) > max_side:
        scale = min(scale, max_side / max(height, width))

    if scale >= 1.0:
        return image, 1.0

    resized = cv2.resize(
        image,
        (max(1, int(width * scale)), max(1, int(height * scale))),
        interpolation=cv2.INTER_AREA,
    )
    return resized, scale


def map_box_to_source(
    box: tuple[int, int, int, int],
    scale: float,
    source_width: int,
    source_height: int,
) -> tuple[int, int, int, int]:
    """Map a detection coordinate box back to source pixels."""
    if scale <= 0:
        return (0, 0, 0, 0)

    x1, y1, x2, y2 = box
    return (
        max(int(round(x1 / scale)), 0),
        max(int(round(y1 / scale)), 0),
        min(int(round(x2 / scale)), source_width),
        min(int(round(y2 / scale)), source_height),
    )


def polygon_to_box(points: np.ndarray) -> tuple[int, int, int, int]:
    """Convert a four point polygon to an axis aligned box."""
    x_coords = points[:, 0]
    y_coords = points[:, 1]
    return (
        int(np.min(x_coords)),
        int(np.min(y_coords)),
        int(np.max(x_coords)),
        int(np.max(y_coords)),
    )


def crop_box(image: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    """Crop a box from an image, clamping it to the image bounds."""
    height, width = image.shape[:2]
    x1 = max(0, min(box[0], width))
    y1 = max(0, min(box[1], height))
    x2 = max(x1, min(box[2], width))
    y2 = max(y1, min(box[3], height))
    return image[y1:y2, x1:x2]


def selection_padding(kind: str) -> float:
    """Return the context padding used for a candidate kind."""
    return FACE_SELECTION_PADDING if kind == FACE_KIND else PLATE_SELECTION_PADDING


def expand_box(
    box: tuple[int, int, int, int],
    padding: float,
    source_width: int,
    source_height: int,
) -> tuple[int, int, int, int]:
    """Expand a box by a fraction of its size on every side, then clamp."""
    width = max(box[2] - box[0], 0)
    height = max(box[3] - box[1], 0)
    pad_x = int(round(width * padding))
    pad_y = int(round(height * padding))
    return (
        max(box[0] - pad_x, 0),
        max(box[1] - pad_y, 0),
        min(box[2] + pad_x, source_width),
        min(box[3] + pad_y, source_height),
    )


def normalized_box(
    box: tuple[int, int, int, int], source_width: int, source_height: int
) -> tuple[float, float, float, float]:
    """Normalize a pixel box to the 0 to 1 range of the source frame."""
    if source_width <= 0 or source_height <= 0:
        return (0.0, 0.0, 0.0, 0.0)

    return (
        round(box[0] / source_width, 4),
        round(box[1] / source_height, 4),
        round(box[2] / source_width, 4),
        round(box[3] / source_height, 4),
    )


def sharpness_score(image: np.ndarray) -> float:
    """Return the variance of the Laplacian, higher is sharper."""
    if image.size == 0:
        return 0.0

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    return float(cv2.Laplacian(gray, cv2.CV_64F).var())


def exposure_score(image: np.ndarray) -> float:
    """Return a 0 to 1 score that penalizes clipping and bad brightness."""
    if image.size == 0:
        return 0.0

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    mean = float(gray.mean())
    brightness = 1.0 - abs(mean - 127.5) / 127.5
    clipped_high = np.count_nonzero(gray >= 250) / gray.size
    clipped_low = np.count_nonzero(gray <= 5) / gray.size
    clipping_penalty = min(1.0, (clipped_high + clipped_low) * 4.0)
    return float(max(0.0, min(1.0, brightness * (1.0 - clipping_penalty))))


def normalized_area(kind: str, box: tuple[int, int, int, int]) -> float:
    """Return a 0 to 1 area score against the reference size for the kind."""
    width = max(box[2] - box[0], 0)
    height = max(box[3] - box[1], 0)
    reference = AREA_REFERENCE.get(kind, AREA_REFERENCE[FACE_KIND])
    return min(1.0, (width * height) / reference)


def candidate_score(
    kind: str,
    box: tuple[int, int, int, int],
    confidence: float,
    sharpness: float,
    exposure: float,
) -> float:
    """Combine sharpness, confidence, area, and exposure into a 0 to 1 score."""
    sharpness_part = min(1.0, max(0.0, sharpness) / SHARPNESS_REFERENCE)
    confidence_part = min(1.0, max(0.0, confidence))
    exposure_part = min(1.0, max(0.0, exposure))
    area_part = normalized_area(kind, box)

    score = (
        SCORE_WEIGHTS["sharpness"] * sharpness_part
        + SCORE_WEIGHTS["confidence"] * confidence_part
        + SCORE_WEIGHTS["area"] * area_part
        + SCORE_WEIGHTS["exposure"] * exposure_part
    )
    return round(min(1.0, max(0.0, score)), 4)


def build_candidate(
    kind: str,
    box: tuple[int, int, int, int],
    confidence: float,
    image: np.ndarray,
    landmarks: tuple[tuple[float, float], ...] | None = None,
) -> TargetCandidate:
    """Measure a detected region on the source image and score it."""
    crop = crop_box(image, box)
    sharpness = sharpness_score(crop)
    exposure = exposure_score(crop)
    score = candidate_score(kind, box, confidence, sharpness, exposure)

    return TargetCandidate(
        kind=kind,
        box=box,
        confidence=float(confidence),
        landmarks=landmarks,
        sharpness=sharpness,
        exposure=exposure,
        score=score,
    )


def build_face_candidates(
    image: np.ndarray,
    detections: list,
) -> list[TargetCandidate]:
    """Build scored face candidates from FaceDetector detections."""
    candidates = [
        build_candidate(
            FACE_KIND,
            detection.face,
            detection.confidence,
            image,
            detection.landmarks,
        )
        for detection in detections
    ]
    return sort_candidates(candidates)


def build_plate_candidates(
    image: np.ndarray,
    boxes: list[np.ndarray],
    scores: list[float],
) -> list[TargetCandidate]:
    """Build scored plate candidates from LPR detector polygons and scores."""
    candidates = [
        build_candidate(PLATE_KIND, polygon_to_box(box), score, image)
        for box, score in zip(boxes, scores)
    ]
    return sort_candidates(candidates)


def sort_candidates(candidates: list[TargetCandidate]) -> list[TargetCandidate]:
    """Sort by score, then position, for a stable order."""
    return sorted(candidates, key=lambda c: (-c.score, c.box[1], c.box[0]))


def update_candidate_score(
    candidate: TargetCandidate, confidence: float | None = None
) -> TargetCandidate:
    """Recompute a candidate's score after its confidence changes."""
    return replace(
        candidate,
        confidence=candidate.confidence if confidence is None else confidence,
        score=candidate_score(
            candidate.kind,
            candidate.box,
            candidate.confidence if confidence is None else confidence,
            candidate.sharpness,
            candidate.exposure,
        ),
    )

import type {
  TrackedTargetCandidate,
  TrackedTargetKind,
} from "../types/trackedTarget";

export type TargetCaptureQuality = {
  cropWidth: number;
  cropHeight: number;
  sharpness: number;
  confidence: number | null;
  source: "candidate" | "manual";
};

export type QualityIssueCode = "short_side" | "height" | "area" | "sharpness";
export type QualityIssueSeverity = "warning" | "blocked";

export type QualityIssue = {
  code: QualityIssueCode;
  severity: QualityIssueSeverity;
  value: number;
  threshold: number;
};

export type QualityReport = {
  status: "ok" | "warning" | "blocked";
  issues: QualityIssue[];
};

export type Box = [number, number, number, number];

export const MANUAL_SELECTION_PADDING = 0.15;
export const FACE_SELECTION_PADDING = 0.2;
export const PLATE_SELECTION_PADDING = 0.125;

export const FACE_WARNING_SHORT_SIDE = 64;
export const FACE_BLOCKED_SHORT_SIDE = 32;
export const PLATE_WARNING_HEIGHT = 32;
export const PLATE_BLOCKED_HEIGHT = 16;
export const FACE_SHARPNESS_WARNING = 80;
export const PLATE_SHARPNESS_WARNING = 100;

/**
 * Fixed v1 sharpness gates. They are intentionally separate from the
 * candidate scoring reference so ranking and capture quality can be tuned
 * independently.
 */
export function sharpnessWarningThreshold(kind: TrackedTargetKind): number {
  return kind === "face" ? FACE_SHARPNESS_WARNING : PLATE_SHARPNESS_WARNING;
}

export function selectionPadding(kind: TrackedTargetKind): number {
  return kind === "face" ? FACE_SELECTION_PADDING : PLATE_SELECTION_PADDING;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Expand a source-pixel box and clamp it to the frame, mirroring the backend. */
export function expandSelectionBox(
  box: Box,
  padding: number,
  width: number,
  height: number,
): Box {
  if (width <= 0 || height <= 0) {
    return [0, 0, 0, 0];
  }

  const [x1, y1, x2, y2] = box;
  const padX = Math.round(Math.max(x2 - x1, 0) * padding);
  const padY = Math.round(Math.max(y2 - y1, 0) * padding);

  return [
    clamp(x1 - padX, 0, width),
    clamp(y1 - padY, 0, height),
    clamp(x2 + padX, 0, width),
    clamp(y2 + padY, 0, height),
  ];
}

export function normalizedSelectionBox(
  box: Box,
  width: number,
  height: number,
) {
  if (width <= 0 || height <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  return {
    x: Number((box[0] / width).toFixed(4)),
    y: Number((box[1] / height).toFixed(4)),
    width: Number(((box[2] - box[0]) / width).toFixed(4)),
    height: Number(((box[3] - box[1]) / height).toFixed(4)),
  };
}

export function evaluateCaptureQuality({
  kind,
  width,
  height,
  sharpness,
  minArea,
}: {
  kind: TrackedTargetKind;
  width: number;
  height: number;
  sharpness: number;
  minArea: number;
}): QualityReport {
  const issues: QualityIssue[] = [];
  const area = Math.max(width, 0) * Math.max(height, 0);

  if (kind === "face") {
    const shortSide = Math.min(width, height);

    if (shortSide < FACE_BLOCKED_SHORT_SIDE) {
      issues.push({
        code: "short_side",
        severity: "blocked",
        value: shortSide,
        threshold: FACE_BLOCKED_SHORT_SIDE,
      });
    } else if (shortSide < FACE_WARNING_SHORT_SIDE) {
      issues.push({
        code: "short_side",
        severity: "warning",
        value: shortSide,
        threshold: FACE_WARNING_SHORT_SIDE,
      });
    }
  } else if (height < PLATE_BLOCKED_HEIGHT) {
    issues.push({
      code: "height",
      severity: "blocked",
      value: height,
      threshold: PLATE_BLOCKED_HEIGHT,
    });
  } else if (height < PLATE_WARNING_HEIGHT) {
    issues.push({
      code: "height",
      severity: "warning",
      value: height,
      threshold: PLATE_WARNING_HEIGHT,
    });
  }

  if (minArea > 0 && area < minArea) {
    issues.push({
      code: "area",
      severity: "warning",
      value: Math.round(area),
      threshold: Math.round(minArea),
    });
  }

  const sharpnessThreshold = sharpnessWarningThreshold(kind);

  if (sharpness < sharpnessThreshold) {
    issues.push({
      code: "sharpness",
      severity: "warning",
      value: Number(sharpness.toFixed(2)),
      threshold: sharpnessThreshold,
    });
  }

  if (issues.some((issue) => issue.severity === "blocked")) {
    return { status: "blocked", issues };
  }

  if (issues.length > 0) {
    return { status: "warning", issues };
  }

  return { status: "ok", issues: [] };
}

export function boxArea(box: Box): number {
  return Math.max(box[2] - box[0], 0) * Math.max(box[3] - box[1], 0);
}

export function boxIntersectionArea(first: Box, second: Box): number {
  const width = Math.min(first[2], second[2]) - Math.max(first[0], second[0]);
  const height = Math.min(first[3], second[3]) - Math.max(first[1], second[1]);

  if (width <= 0 || height <= 0) {
    return 0;
  }

  return width * height;
}

/** Pick the detected target that best overlaps a manual selection. */
export function findCandidateForSelection(
  candidates: TrackedTargetCandidate[],
  selection: Box,
): TrackedTargetCandidate | null {
  const selectionArea = boxArea(selection);

  if (selectionArea <= 0) {
    return null;
  }

  let best: TrackedTargetCandidate | null = null;
  let bestOverlap = 0;

  for (const candidate of candidates) {
    const overlap = boxIntersectionArea(selection, candidate.box);

    if (overlap <= 0) {
      continue;
    }

    const candidateArea = boxArea(candidate.box);
    const candidateCenterX = (candidate.box[0] + candidate.box[2]) / 2;
    const candidateCenterY = (candidate.box[1] + candidate.box[3]) / 2;
    const centerInside =
      candidateCenterX >= selection[0] &&
      candidateCenterX <= selection[2] &&
      candidateCenterY >= selection[1] &&
      candidateCenterY <= selection[3];
    const overlapRatio =
      overlap / Math.max(Math.min(selectionArea, candidateArea), 1);

    if (centerInside || overlapRatio >= 0.5) {
      if (overlap > bestOverlap) {
        best = candidate;
        bestOverlap = overlap;
      }
    }
  }

  return best;
}

export function boxesMatch(first: Box, second: Box): boolean {
  return (
    first[0] === second[0] &&
    first[1] === second[1] &&
    first[2] === second[2] &&
    first[3] === second[3]
  );
}

/**
 * Compute the Laplacian variance on the native-resolution crop, matching the
 * backend quality score closely enough for manual selections.
 */
export async function measureCropQuality(
  image: HTMLImageElement,
  box: Box,
): Promise<{ width: number; height: number; sharpness: number }> {
  const x1 = clamp(Math.round(box[0]), 0, image.naturalWidth);
  const y1 = clamp(Math.round(box[1]), 0, image.naturalHeight);
  const x2 = clamp(Math.round(box[2]), x1, image.naturalWidth);
  const y2 = clamp(Math.round(box[3]), y1, image.naturalHeight);
  const width = Math.max(x2 - x1, 1);
  const height = Math.max(y2 - y1, 1);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) {
    return { width, height, sharpness: 0 };
  }

  context.drawImage(image, x1, y1, width, height, 0, 0, width, height);

  let sharpness = 0;

  try {
    const data = context.getImageData(0, 0, width, height).data;
    const gray = new Float32Array(width * height);

    for (let index = 0; index < gray.length; index += 1) {
      const offset = index * 4;
      gray[index] =
        0.299 * data[offset] +
        0.587 * data[offset + 1] +
        0.114 * data[offset + 2];
    }

    let sum = 0;
    let sumSquares = 0;
    let count = 0;

    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        const laplacian =
          gray[index - width] +
          gray[index + width] +
          gray[index - 1] +
          gray[index + 1] -
          4 * gray[index];
        sum += laplacian;
        sumSquares += laplacian * laplacian;
        count += 1;
      }
    }

    if (count > 0) {
      const mean = sum / count;
      sharpness = Math.max(sumSquares / count - mean * mean, 0);
    }
  } catch {
    // A tainted canvas cannot be inspected. Treat it as a warning case.
    sharpness = 0;
  }

  return { width, height, sharpness };
}

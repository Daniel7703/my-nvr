import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FACE_SELECTION_PADDING,
  MANUAL_SELECTION_PADDING,
  PLATE_SELECTION_PADDING,
  boxArea,
  boxesMatch,
  evaluateCaptureQuality,
  expandSelectionBox,
  findCandidateForSelection,
} from "../../src/utils/targetQuality.ts";
import type { TrackedTargetCandidate } from "../../src/types/trackedTarget.ts";

const healthySharpness = 500;

test("face quality blocks below 32 px and warns below 64 px", () => {
  assert.equal(
    evaluateCaptureQuality({
      kind: "face",
      width: 31,
      height: 80,
      sharpness: healthySharpness,
      minArea: 0,
    }).status,
    "blocked",
  );

  const warning = evaluateCaptureQuality({
    kind: "face",
    width: 32,
    height: 80,
    sharpness: healthySharpness,
    minArea: 0,
  });
  assert.equal(warning.status, "warning");
  assert.deepEqual(warning.issues[0], {
    code: "short_side",
    severity: "warning",
    value: 32,
    threshold: 64,
  });

  assert.equal(
    evaluateCaptureQuality({
      kind: "face",
      width: 64,
      height: 80,
      sharpness: healthySharpness,
      minArea: 0,
    }).status,
    "ok",
  );
});

test("plate quality blocks below 16 px and warns below 32 px", () => {
  assert.equal(
    evaluateCaptureQuality({
      kind: "plate",
      width: 120,
      height: 15,
      sharpness: healthySharpness,
      minArea: 0,
    }).status,
    "blocked",
  );

  const warning = evaluateCaptureQuality({
    kind: "plate",
    width: 120,
    height: 16,
    sharpness: healthySharpness,
    minArea: 0,
  });
  assert.equal(warning.status, "warning");
  assert.deepEqual(warning.issues[0], {
    code: "height",
    severity: "warning",
    value: 16,
    threshold: 32,
  });

  assert.equal(
    evaluateCaptureQuality({
      kind: "plate",
      width: 120,
      height: 32,
      sharpness: healthySharpness,
      minArea: 0,
    }).status,
    "ok",
  );
});

test("area below the configured minimum is a warning", () => {
  const report = evaluateCaptureQuality({
    kind: "face",
    width: 80,
    height: 80,
    sharpness: healthySharpness,
    minArea: 10000,
  });

  assert.equal(report.status, "warning");
  assert.deepEqual(report.issues[0], {
    code: "area",
    severity: "warning",
    value: 6400,
    threshold: 10000,
  });
});

test("low sharpness warns at the face threshold", () => {
  const below = evaluateCaptureQuality({
    kind: "face",
    width: 80,
    height: 80,
    sharpness: 79.9,
    minArea: 0,
  });
  assert.equal(below.status, "warning");
  assert.equal(below.issues[0].code, "sharpness");

  assert.equal(
    evaluateCaptureQuality({
      kind: "face",
      width: 80,
      height: 80,
      sharpness: 80,
      minArea: 0,
    }).status,
    "ok",
  );
});

test("selection padding stays inside the agreed ranges", () => {
  assert.ok(FACE_SELECTION_PADDING >= 0.15 && FACE_SELECTION_PADDING <= 0.25);
  assert.ok(PLATE_SELECTION_PADDING >= 0.1 && PLATE_SELECTION_PADDING <= 0.15);
  assert.equal(MANUAL_SELECTION_PADDING, 0.15);
  assert.ok(
    MANUAL_SELECTION_PADDING >= 0.15 && MANUAL_SELECTION_PADDING <= 0.25,
  );
});

test("expandSelectionBox matches the backend rounding and clamps", () => {
  assert.deepEqual(
    expandSelectionBox([100, 100, 200, 220], 0.2, 1920, 1080),
    [80, 76, 220, 244],
  );
  assert.deepEqual(
    expandSelectionBox([0, 0, 300, 200], 0.25, 320, 240),
    [0, 0, 320, 240],
  );
  assert.deepEqual(
    expandSelectionBox([300, 220, 320, 240], 0.25, 320, 240),
    [295, 215, 320, 240],
  );
});

function candidate(
  box: [number, number, number, number],
  confidence = 0.9,
): TrackedTargetCandidate {
  return {
    kind: "face",
    box,
    normalized_box: [0, 0, 0, 0],
    selection_box: box,
    confidence,
    score: confidence,
    sharpness: 200,
    exposure: 0.5,
    crop_width: box[2] - box[0],
    crop_height: box[3] - box[1],
  };
}

test("findCandidateForSelection snaps overlapping candidates only", () => {
  const face = candidate([100, 100, 200, 200]);
  const plate = candidate([300, 100, 400, 140]);

  assert.equal(
    findCandidateForSelection([face, plate], [120, 110, 190, 190]),
    face,
  );
  assert.equal(
    findCandidateForSelection([face, plate], [280, 90, 420, 160]),
    plate,
  );
  assert.equal(findCandidateForSelection([face, plate], [0, 0, 50, 50]), null);
  assert.equal(boxArea(face.box), 10000);
  assert.equal(boxesMatch(face.box, [100, 100, 200, 200]), true);
});

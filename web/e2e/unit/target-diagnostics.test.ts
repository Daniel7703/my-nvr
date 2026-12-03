import assert from "node:assert/strict";
import { test } from "node:test";

import { buildTargetDiagnostics } from "../../src/utils/targetDiagnostics.ts";
import type { FrigateConfig } from "../../src/types/frigateConfig.ts";

type ConfigOptions = {
  faceEnabled?: boolean;
  cameraFaceEnabled?: boolean;
  plateEnabled?: boolean;
  cameraPlateEnabled?: boolean;
  detectEnabled?: boolean;
  width?: number;
  height?: number;
  faceMinArea?: number;
  plateMinArea?: number;
};

function makeConfig(options: ConfigOptions = {}): FrigateConfig {
  const {
    faceEnabled = true,
    cameraFaceEnabled = true,
    plateEnabled = true,
    cameraPlateEnabled = true,
    detectEnabled = true,
    width = 1280,
    height = 720,
    faceMinArea = 750,
    plateMinArea = 1000,
  } = options;

  return {
    face_recognition: {
      enabled: faceEnabled,
      model_size: "small",
      unknown_score: 0.8,
      detection_threshold: 0.7,
      recognition_threshold: 0.9,
      min_area: 750,
      min_faces: 1,
      save_attempts: 200,
      blur_confidence_filter: true,
      device: null,
    },
    lpr: {
      enabled: plateEnabled,
      model_size: "small",
      detection_threshold: 0.7,
      min_area: 1000,
      recognition_threshold: 0.9,
      min_plate_length: 4,
      format: null,
      match_distance: 1,
      enhancement: 0,
      debug_save_plates: false,
      device: null,
    },
    cameras: {
      front_door: {
        friendly_name: "Front Door",
        detect: { enabled: detectEnabled, width, height, fps: 5 },
        face_recognition: {
          enabled: cameraFaceEnabled,
          min_area: faceMinArea,
        },
        lpr: {
          enabled: cameraPlateEnabled,
          expire_time: 3,
          min_area: plateMinArea,
          enhancement: 0,
        },
      },
    },
  } as unknown as FrigateConfig;
}

test("derives the pixel reference table from detect height", () => {
  const [diagnostics] = buildTargetDiagnostics(makeConfig());

  assert.equal(diagnostics.camera, "front_door");
  assert.deepEqual(
    diagnostics.references.map((reference) => reference.percent),
    [5, 10, 20],
  );
  assert.deepEqual(
    diagnostics.references.map((reference) => reference.pixels),
    [36, 72, 144],
  );
  assert.deepEqual(
    diagnostics.references.map((reference) => reference.area),
    [1296, 5184, 20736],
  );
});

test("does not mutate the configuration", () => {
  const config = makeConfig();
  const before = JSON.stringify(config);

  buildTargetDiagnostics(config);

  assert.equal(JSON.stringify(config), before);
});

test("flags face recognition enabled globally but disabled on the camera", () => {
  const [diagnostics] = buildTargetDiagnostics(
    makeConfig({ cameraFaceEnabled: false }),
  );

  assert.equal(diagnostics.face.globalEnabled, true);
  assert.equal(diagnostics.face.cameraEnabled, false);
  assert.equal(diagnostics.face.enabled, false);
  assert.ok(
    diagnostics.risks.some((risk) => risk.code === "face_camera_disabled"),
  );
  assert.ok(
    !diagnostics.risks.some((risk) => risk.code === "face_global_disabled"),
  );
});

test("flags face recognition disabled globally", () => {
  const [diagnostics] = buildTargetDiagnostics(
    makeConfig({ faceEnabled: false }),
  );

  assert.equal(diagnostics.face.globalEnabled, false);
  assert.equal(diagnostics.face.enabled, false);
  assert.ok(
    diagnostics.risks.some((risk) => risk.code === "face_global_disabled"),
  );
  assert.ok(
    !diagnostics.risks.some((risk) => risk.code === "face_camera_disabled"),
  );
});

test("flags a low detect resolution and the small target reference", () => {
  const [diagnostics] = buildTargetDiagnostics(
    makeConfig({ width: 640, height: 360, faceMinArea: 5000 }),
  );

  const lowResolution = diagnostics.risks.find(
    (risk) => risk.code === "low_detect_resolution",
  );
  assert.equal(lowResolution?.width, 640);
  assert.equal(lowResolution?.height, 360);
  assert.deepEqual(
    diagnostics.references.map((reference) => reference.pixels),
    [18, 36, 72],
  );

  const smallTarget = diagnostics.risks.find(
    (risk) => risk.code === "face_small_target_reference",
  );
  assert.equal(smallTarget?.pixels, 36);
  assert.equal(smallTarget?.threshold, 5000);
});

import type { FrigateConfig } from "../types/frigateConfig";

export type TargetDiagnosticRiskCode =
  | "detect_disabled"
  | "low_detect_resolution"
  | "face_global_disabled"
  | "face_camera_disabled"
  | "lpr_global_disabled"
  | "lpr_camera_disabled"
  | "face_small_target_reference"
  | "plate_small_target_reference"
  | "night_imaging";

export type TargetDiagnosticRisk = {
  code: TargetDiagnosticRiskCode;
  severity: "warning" | "info";
  pixels?: number;
  area?: number;
  threshold?: number;
  width?: number;
  height?: number;
};

export type TargetPixelReference = {
  percent: number;
  pixels: number;
  area: number;
};

export type TargetFaceDiagnostics = {
  globalEnabled: boolean;
  cameraEnabled: boolean;
  enabled: boolean;
  minArea: number;
  globalMinArea: number;
  cameraMinArea: number;
  recognitionThreshold: number;
  unknownScore: number;
  minFaces: number;
  blurConfidenceFilter: boolean;
};

export type TargetPlateDiagnostics = {
  globalEnabled: boolean;
  cameraEnabled: boolean;
  enabled: boolean;
  minArea: number;
  globalMinArea: number;
  cameraMinArea: number;
  recognitionThreshold: number;
  enhancement: number;
  globalEnhancement: number;
  format: string | null;
  matchDistance: number;
};

export type TargetCameraDiagnostics = {
  camera: string;
  friendlyName: string;
  detect: {
    enabled: boolean;
    width: number;
    height: number;
    fps: number;
  };
  face: TargetFaceDiagnostics;
  plate: TargetPlateDiagnostics;
  references: TargetPixelReference[];
  risks: TargetDiagnosticRisk[];
};

const REFERENCE_PERCENTAGES = [5, 10, 20];
const RECOMMENDED_DETECT_WIDTH = 1280;
const RECOMMENDED_DETECT_HEIGHT = 720;
const NIGHT_REFERENCE_PERCENT = 10;

function pixelReferences(height: number): TargetPixelReference[] {
  return REFERENCE_PERCENTAGES.map((percent) => {
    const pixels = Math.round((height * percent) / 100);
    return { percent, pixels, area: pixels * pixels };
  });
}

/**
 * Derive read-only runtime accuracy diagnostics from the current config.
 *
 * Recognition runs on the detect stream. The result only reports what the
 * current config implies and never changes config values.
 */
export function buildTargetDiagnostics(
  config: FrigateConfig,
): TargetCameraDiagnostics[] {
  const globalFace = config.face_recognition;
  const globalPlate = config.lpr;

  return Object.entries(config.cameras ?? {})
    .map(([camera, cameraConfig]) => {
      const detect = {
        enabled: cameraConfig.detect?.enabled ?? false,
        width: cameraConfig.detect?.width ?? 0,
        height: cameraConfig.detect?.height ?? 0,
        fps: cameraConfig.detect?.fps ?? 0,
      };

      const globalFaceEnabled = globalFace?.enabled ?? false;
      const cameraFaceEnabled = cameraConfig.face_recognition?.enabled ?? false;
      const globalPlateEnabled = globalPlate?.enabled ?? false;
      const cameraPlateEnabled = cameraConfig.lpr?.enabled ?? false;

      const faceMinArea =
        cameraConfig.face_recognition?.min_area ?? globalFace?.min_area ?? 750;
      const plateMinArea =
        cameraConfig.lpr?.min_area ?? globalPlate?.min_area ?? 1000;
      const plateEnhancement =
        cameraConfig.lpr?.enhancement ?? globalPlate?.enhancement ?? 0;

      const face = {
        globalEnabled: globalFaceEnabled,
        cameraEnabled: cameraFaceEnabled,
        enabled: globalFaceEnabled && cameraFaceEnabled && detect.enabled,
        minArea: faceMinArea,
        globalMinArea: globalFace?.min_area ?? 750,
        cameraMinArea: cameraConfig.face_recognition?.min_area ?? 750,
        recognitionThreshold: globalFace?.recognition_threshold ?? 0.9,
        unknownScore: globalFace?.unknown_score ?? 0.8,
        minFaces: globalFace?.min_faces ?? 1,
        blurConfidenceFilter: globalFace?.blur_confidence_filter ?? true,
      };

      const plate = {
        globalEnabled: globalPlateEnabled,
        cameraEnabled: cameraPlateEnabled,
        enabled: globalPlateEnabled && cameraPlateEnabled && detect.enabled,
        minArea: plateMinArea,
        globalMinArea: globalPlate?.min_area ?? 1000,
        cameraMinArea: cameraConfig.lpr?.min_area ?? 1000,
        recognitionThreshold: globalPlate?.recognition_threshold ?? 0.9,
        enhancement: plateEnhancement,
        globalEnhancement: globalPlate?.enhancement ?? 0,
        format: globalPlate?.format ?? null,
        matchDistance: globalPlate?.match_distance ?? 1,
      };

      const references = pixelReferences(detect.height);
      const nightReference =
        references.find(
          (reference) => reference.percent === NIGHT_REFERENCE_PERCENT,
        ) ?? references[references.length - 1];
      const risks: TargetDiagnosticRisk[] = [];

      if (!detect.enabled) {
        risks.push({ code: "detect_disabled", severity: "warning" });
      } else if (
        detect.width < RECOMMENDED_DETECT_WIDTH ||
        detect.height < RECOMMENDED_DETECT_HEIGHT
      ) {
        risks.push({
          code: "low_detect_resolution",
          severity: "warning",
          width: detect.width,
          height: detect.height,
        });
      }

      if (!face.globalEnabled) {
        risks.push({ code: "face_global_disabled", severity: "warning" });
      } else if (!face.cameraEnabled) {
        risks.push({ code: "face_camera_disabled", severity: "warning" });
      }

      if (!plate.globalEnabled) {
        risks.push({ code: "lpr_global_disabled", severity: "warning" });
      } else if (!plate.cameraEnabled) {
        risks.push({ code: "lpr_camera_disabled", severity: "warning" });
      }

      if (
        face.enabled &&
        nightReference &&
        face.minArea > nightReference.area
      ) {
        risks.push({
          code: "face_small_target_reference",
          severity: "warning",
          pixels: nightReference.pixels,
          area: nightReference.area,
          threshold: face.minArea,
        });
      }

      if (
        plate.enabled &&
        nightReference &&
        plate.minArea > nightReference.area
      ) {
        risks.push({
          code: "plate_small_target_reference",
          severity: "warning",
          pixels: nightReference.pixels,
          area: nightReference.area,
          threshold: plate.minArea,
        });
      }

      if (face.enabled || plate.enabled) {
        risks.push({ code: "night_imaging", severity: "info" });
      }

      return {
        camera,
        friendlyName: cameraConfig.friendly_name ?? camera,
        detect,
        face,
        plate,
        references,
        risks,
      };
    })
    .sort((a, b) => a.camera.localeCompare(b.camera));
}

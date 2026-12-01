/**
 * Shared helpers for the detection model manager.
 *
 * The manager merges configured models from `/config` with imported assets
 * from `/models`. Keeping the merge rules here makes the catalog and the
 * assignment table agree on which model a camera runs.
 */

import type {
  DetectionModelAsset,
  DetectionModelSource,
} from "@/types/detectionModels";
import {
  getAssetReferencedCameras,
  getAssetScenes,
} from "@/types/detectionModels";
import type {
  DetectionModelConfig,
  FrigateConfig,
} from "@/types/frigateConfig";
import type { DetectorRuntimeState, FrigateStats } from "@/types/stats";
import { runnerNames } from "@/utils/health";
import { DEFAULT_SCENE, getModelForCamera } from "@/utils/modelUtil";
import { isReplayCamera } from "@/utils/cameraUtil";

/** `/config` serializes private model fields, so `input_dtype` is present. */
export type RuntimeDetectionModel = DetectionModelConfig & {
  input_dtype?: string;
};

export type DetectionModelConfigPayload = {
  scene: string;
  devices: string[];
  path: string | null;
  labelmap_path: string | null;
  width: number;
  height: number;
  labelmap?: Record<string, unknown>;
  attributes_map?: Record<string, string[]>;
  input_tensor: string;
  input_pixel_format: string;
  input_dtype?: string;
  model_type: string;
};

export type DetectionModelCatalogRow = {
  key: string;
  scene: string;
  model?: RuntimeDetectionModel;
  asset?: DetectionModelAsset;
  source: DetectionModelSource;
  configured: boolean;
  cameras: string[];
  devices: string[];
  state: DetectorRuntimeState;
  reporting: boolean;
  inferenceSpeed?: number;
};

export function getRuntimeModels(
  config: FrigateConfig | undefined,
): RuntimeDetectionModel[] {
  return (config?.models ?? []) as RuntimeDetectionModel[];
}

/**
 * Strip runtime-only fields before writing the models list back.
 *
 * `/config` includes `colormap` and `all_attributes`; sending them back would
 * fail validation because neither is a configuration field.
 */
export function toModelConfigPayload(
  model: RuntimeDetectionModel,
): DetectionModelConfigPayload {
  return {
    scene: model.scene || DEFAULT_SCENE,
    devices: model.devices ?? [],
    path: model.path ?? null,
    labelmap_path: model.labelmap_path ?? null,
    width: model.width ?? 320,
    height: model.height ?? 320,
    labelmap: model.labelmap ?? {},
    attributes_map: model.attributes_map ?? {},
    input_tensor: model.input_tensor ?? "nhwc",
    input_pixel_format: model.input_pixel_format ?? "rgb",
    ...(model.input_dtype ? { input_dtype: model.input_dtype } : {}),
    model_type: model.model_type ?? "ssd",
  };
}

export function modelsToConfigPayload(
  models: RuntimeDetectionModel[],
): DetectionModelConfigPayload[] {
  return models.map(toModelConfigPayload);
}

export function payloadToRuntimeModel(
  model: DetectionModelConfigPayload,
): RuntimeDetectionModel {
  return {
    ...model,
    labelmap: model.labelmap ?? {},
    attributes_map: model.attributes_map ?? {},
    colormap: {},
    all_attributes: [],
  };
}

/** Resolve `.` and `..` segments so two spellings of a path compare equal. */
export function normalizeModelPath(path: string | null | undefined): string {
  if (!path) {
    return "";
  }

  const parts: string[] = [];

  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") {
      continue;
    }

    if (part === "..") {
      parts.pop();
      continue;
    }

    parts.push(part);
  }

  return `/${parts.join("/")}`;
}

export function findAssetForModel(
  model: RuntimeDetectionModel,
  assets: DetectionModelAsset[] | undefined,
): DetectionModelAsset | undefined {
  const modelPath = normalizeModelPath(model.path);

  if (!modelPath) {
    return undefined;
  }

  return (assets ?? []).find(
    (asset) => normalizeModelPath(asset.path) === modelPath,
  );
}

export function camerasForModel(
  config: FrigateConfig | undefined,
  model: RuntimeDetectionModel,
): string[] {
  if (!config?.cameras) {
    return [];
  }

  return Object.keys(config.cameras).filter(
    (camera) =>
      !isReplayCamera(camera) && getModelForCamera(config, camera) === model,
  );
}

export function getDefaultModel(
  config: FrigateConfig | undefined,
): RuntimeDetectionModel | undefined {
  const models = getRuntimeModels(config);

  return models.find((model) => model.scene === DEFAULT_SCENE) ?? models[0];
}

export function getModelForScene(
  config: FrigateConfig | undefined,
  scene: string | undefined,
): RuntimeDetectionModel | undefined {
  const models = getRuntimeModels(config);

  if (scene) {
    return models.find((model) => model.scene === scene);
  }

  return models.find((model) => model.scene === DEFAULT_SCENE) ?? models[0];
}

/**
 * Detector names and the average inference speed for a model.
 *
 * Stats are keyed by detector process, not by model. When a model runs on
 * several processes the average is the closest available value; callers must
 * label it as device level.
 */
export function getModelDetectorStats(
  config: FrigateConfig | undefined,
  model: RuntimeDetectionModel,
  stats: FrigateStats | undefined,
): {
  names: string[];
  state: DetectorRuntimeState;
  reporting: boolean;
  inferenceSpeed?: number;
} {
  const models = getRuntimeModels(config);
  const names = runnerNames(models);
  const index = models.indexOf(model);

  if (index < 0) {
    return { names: [], state: "unknown", reporting: false };
  }

  let cursor = 0;

  for (let current = 0; current < index; current += 1) {
    cursor += models[current].devices?.length ?? 0;
  }

  const modelNames = names.slice(cursor, cursor + (model.devices?.length ?? 0));
  const detectors = stats?.detectors;
  const states = modelNames.map(
    (name) => detectors?.[name]?.state ?? "unknown",
  );
  let state: DetectorRuntimeState = "unknown";

  if (states.includes("error")) {
    state = "error";
  } else if (states.includes("starting")) {
    state = "starting";
  } else if (states.includes("stopping")) {
    state = "stopping";
  } else if (
    states.length > 0 &&
    states.every((value) => value === "stopped")
  ) {
    state = "stopped";
  } else if (
    states.length > 0 &&
    states.every((value) => value === "running")
  ) {
    state = "running";
  }

  const speeds = modelNames
    .map((name) => detectors?.[name]?.inference_speed)
    .filter(
      (speed): speed is number =>
        typeof speed === "number" && Number.isFinite(speed) && speed > 0,
    );
  const reporting = state === "running";
  const inferenceSpeed =
    reporting && speeds.length > 0
      ? speeds.reduce((total, speed) => total + speed, 0) / speeds.length
      : undefined;

  return { names: modelNames, state, reporting, inferenceSpeed };
}

export function buildCatalogRows(
  config: FrigateConfig | undefined,
  assets: DetectionModelAsset[] | undefined,
  stats: FrigateStats | undefined,
): DetectionModelCatalogRow[] {
  const models = getRuntimeModels(config);
  const rows: DetectionModelCatalogRow[] = [];
  const matchedAssets = new Set<string>();

  models.forEach((model, index) => {
    const asset = findAssetForModel(model, assets);

    if (asset) {
      matchedAssets.add(asset.model_id);
    }

    const detectorStats = getModelDetectorStats(config, model, stats);

    rows.push({
      key: `model:${model.scene}:${index}`,
      scene: model.scene || DEFAULT_SCENE,
      model,
      asset,
      source: model.plus
        ? "plus"
        : asset?.source === "upload" || asset?.source === "url"
          ? asset.source
          : "config",
      configured: true,
      cameras: camerasForModel(config, model),
      devices: model.devices ?? [],
      state: detectorStats.state,
      reporting: detectorStats.reporting,
      inferenceSpeed: detectorStats.inferenceSpeed,
    });
  });

  (assets ?? []).forEach((asset) => {
    if (matchedAssets.has(asset.model_id)) {
      return;
    }

    rows.push({
      key: `asset:${asset.model_id}`,
      scene: "",
      asset,
      source: "imported",
      configured: false,
      cameras: getAssetReferencedCameras(asset),
      devices: [],
      state: "unknown",
      reporting: false,
    });
  });

  return rows;
}

/**
 * Scenes and cameras that use an imported asset.
 *
 * The asset flags from the API can lag behind a config write that still needs
 * a restart, so prefer the configuration that is currently on screen.
 */
export function getAssetUsage(
  config: FrigateConfig | undefined,
  asset: DetectionModelAsset,
): { scenes: string[]; cameras: string[] } {
  const assetPath = normalizeModelPath(asset.path);
  const models = getRuntimeModels(config).filter(
    (model) => normalizeModelPath(model.path) === assetPath,
  );

  if (models.length === 0) {
    return {
      scenes: getAssetScenes(asset),
      cameras: getAssetReferencedCameras(asset),
    };
  }

  const cameras = new Set<string>();
  models.forEach((model) => {
    camerasForModel(config, model).forEach((camera) => cameras.add(camera));
  });

  return {
    scenes: models.map((model) => model.scene || DEFAULT_SCENE),
    cameras: [...cameras],
  };
}

export function modelFileLabel(
  model: DetectionModelConfig | undefined,
  asset: DetectionModelAsset | undefined,
): string {
  return (
    asset?.original_filename ??
    asset?.model_file ??
    model?.path?.replaceAll("\\", "/").split("/").pop() ??
    ""
  );
}

export function assetInputSize(asset: DetectionModelAsset): {
  width: number;
  height: number;
} {
  const shape = asset.input_shape;

  if (!shape || shape.length !== 4) {
    return { width: 320, height: 320 };
  }

  const layout = (asset.input_layout ?? "nchw").toLowerCase();

  if (layout === "nchw") {
    return {
      width: shape[3] > 0 ? shape[3] : 320,
      height: shape[2] > 0 ? shape[2] : 320,
    };
  }

  return {
    width: shape[2] > 0 ? shape[2] : 320,
    height: shape[1] > 0 ? shape[1] : 320,
  };
}

export function buildModelFromAsset(
  asset: DetectionModelAsset,
  scene: string,
  devices: string[],
): DetectionModelConfigPayload {
  const { width, height } = assetInputSize(asset);

  return {
    scene,
    devices,
    path: asset.path ?? null,
    labelmap_path: asset.labelmap_path ?? null,
    width,
    height,
    input_tensor: asset.input_layout ?? "nchw",
    input_pixel_format: asset.input_pixel_format ?? "rgb",
    input_dtype: asset.input_dtype ?? "float",
    model_type: asset.model_type ?? "yolo-generic",
  };
}

/**
 * Turn an imported filename into a scene name.
 *
 * Scene names are limited to letters, numbers, `_`, and `-`. A name that
 * would collide with the default scene starts from the fallback instead.
 */
export function sceneFromFilename(
  filename: string | undefined,
  fallback: string,
): string {
  const base = (filename ?? "").replace(/\.[^.]+$/, "");
  const candidate = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);

  if (!candidate || candidate === DEFAULT_SCENE) {
    return fallback;
  }

  return candidate;
}

export function formatSpeed(speed: number | undefined): string | undefined {
  if (speed === undefined) {
    return undefined;
  }

  return `${speed.toFixed(1)} ms`;
}

export function formatBytes(bytes: number | undefined): string | undefined {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return undefined;
  }

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];

  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }

  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
}

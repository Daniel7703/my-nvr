/**
 * Client for the detection model asset manager API.
 *
 * Model assignment still uses the existing `/config/set` endpoint; this module
 * only covers importing, validating, listing, and deleting model files.
 */

import axios from "axios";
import type {
  DetectionModelAsset,
  DetectionModelErrorDetails,
  DetectionModelImportResponse,
  DetectionModelLifecycleResult,
  DetectionModelMetadata,
  DetectionModelUploadImport,
  DetectionModelUrlImport,
  DetectionModelValidateResponse,
  DetectionModelValidation,
} from "@/types/detectionModels";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readMessage(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (typeof value.message === "string" && value.message.trim()) {
    return value.message;
  }

  if (typeof value.detail === "string" && value.detail.trim()) {
    return value.detail;
  }

  if (Array.isArray(value.detail)) {
    const messages = value.detail
      .map((entry) => {
        if (!isRecord(entry)) {
          return undefined;
        }
        return typeof entry.msg === "string" ? entry.msg : undefined;
      })
      .filter((entry): entry is string => !!entry);

    if (messages.length > 0) {
      return messages.join("; ");
    }
  }

  return undefined;
}

function readStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const entries = value.filter(
    (entry): entry is string => typeof entry === "string",
  );

  return entries.length > 0 ? entries : undefined;
}

/** Extract the message and conflict details from a failed API request. */
export function getDetectionModelError(
  error: unknown,
): DetectionModelErrorDetails {
  if (axios.isAxiosError(error)) {
    const data: unknown = error.response?.data;

    if (isRecord(data)) {
      return {
        message: readMessage(data),
        configuredScenes: readStringList(data.configured_scenes),
        referencedCameras:
          readStringList(data.referenced_by) ??
          readStringList(data.referenced_by_cameras),
      };
    }
  }

  if (error instanceof Error && error.message) {
    return { message: error.message };
  }

  return {};
}

export async function listDetectionModels(): Promise<DetectionModelAsset[]> {
  const response = await axios.get<DetectionModelAsset[]>("models");

  // The endpoint normally returns an array, but accept a wrapped list so a
  // slightly different backend shape does not break the whole page.
  const data: unknown = response.data;

  if (Array.isArray(data)) {
    return data.filter(
      (entry): entry is DetectionModelAsset =>
        isRecord(entry) && typeof entry.model_id === "string",
    );
  }

  if (isRecord(data) && Array.isArray(data.models)) {
    return data.models.filter(
      (entry): entry is DetectionModelAsset =>
        isRecord(entry) && typeof entry.model_id === "string",
    );
  }

  return [];
}

function appendMetadata(
  formData: FormData,
  metadata: DetectionModelMetadata | undefined,
) {
  if (!metadata) {
    return;
  }

  const entries = Object.entries(metadata).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );

  if (entries.length > 0) {
    formData.append("metadata", JSON.stringify(Object.fromEntries(entries)));
  }
}

export async function importDetectionModelFromUpload({
  model,
  model_bin,
  labelmap,
  metadata,
  onUploadProgress,
}: DetectionModelUploadImport): Promise<DetectionModelImportResponse> {
  const formData = new FormData();
  formData.append("model", model);

  if (model_bin) {
    formData.append("model_bin", model_bin);
  }

  if (labelmap) {
    formData.append("labelmap", labelmap);
  }

  appendMetadata(formData, metadata);

  const response = await axios.post<DetectionModelImportResponse>(
    "models/import/upload",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      onUploadProgress: (event) => {
        if (!onUploadProgress || !event.total) {
          return;
        }

        onUploadProgress(
          Math.min(100, Math.round((event.loaded / event.total) * 100)),
        );
      },
    },
  );

  return response.data;
}

export async function importDetectionModelFromUrl(
  body: DetectionModelUrlImport,
): Promise<DetectionModelImportResponse> {
  const response = await axios.post<DetectionModelImportResponse>(
    "models/import/url",
    body,
  );

  return response.data;
}

export async function validateDetectionModel(
  modelId: string,
  labelmapText?: string,
): Promise<{
  model?: DetectionModelAsset;
  validation?: DetectionModelValidation;
}> {
  const response = await axios.post<DetectionModelValidateResponse>(
    "models/validate",
    {
      model_id: modelId,
      ...(labelmapText ? { labelmap_text: labelmapText } : {}),
    },
  );

  return {
    model: response.data.model,
    validation: response.data.validation,
  };
}

export async function deleteDetectionModel(modelId: string): Promise<void> {
  await axios.delete(`models/${encodeURIComponent(modelId)}`);
}

export async function startDetectionModel(
  scene: string,
): Promise<DetectionModelLifecycleResult> {
  const response = await axios.post<DetectionModelLifecycleResult>(
    `models/${encodeURIComponent(scene)}/start`,
  );

  return response.data;
}

export async function stopDetectionModel(
  scene: string,
): Promise<DetectionModelLifecycleResult> {
  const response = await axios.post<DetectionModelLifecycleResult>(
    `models/${encodeURIComponent(scene)}/stop`,
  );

  return response.data;
}

// Shared object label candidates for the object tracking and flow counting
// settings. Labels come from the detection model, saved track lists, unsaved
// form values, and any extra labels already configured on the entity.
import i18n, { getTranslatedLabel } from "@/utils/i18n";
import type { CameraConfig, FrigateConfig } from "@/types/frigateConfig";
import type { JsonObject } from "@/types/configForm";

type ObjectLabelSources = {
  /** Full config, used for the model labelmap and global track labels. */
  fullConfig?: Pick<FrigateConfig, "models" | "objects">;
  /** Current camera config, used for camera-level track labels. */
  cameraConfig?: Pick<CameraConfig, "objects">;
  /** Unsaved objects sections (camera, global, or current form data). */
  objectsValues?: unknown[];
  /** Labels already configured elsewhere, such as other flow counting lines. */
  extraLabels?: Iterable<string>;
};

// Normalize a label list that may be a comma-separated string from an older
// config or an array from the current config model.
export function normalizeLabelList(value: unknown): string[] {
  if (typeof value === "string") {
    return value
      .split(",")
      .map((label) => label.trim())
      .filter(Boolean);
  }

  if (Array.isArray(value)) {
    return value
      .filter((label): label is string => typeof label === "string")
      .map((label) => label.trim())
      .filter(Boolean);
  }

  return [];
}

// Collect the human-readable labels from a model labelmap.
function collectLabelmapLabels(labelmap: unknown, labels: Set<string>) {
  if (!labelmap || typeof labelmap !== "object") {
    return;
  }

  Object.values(labelmap as JsonObject).forEach((value) => {
    if (typeof value === "string" && value.trim().length > 0) {
      labels.add(value);
    }
  });
}

// Extract track labels from an objects section value.
export function extractTrackLabels(value: unknown): string[] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return normalizeLabelList((value as JsonObject).track);
  }

  return [];
}

export function getObjectLabelDisplayName(label: string): string {
  return getTranslatedLabel(label, "object");
}

/**
 * Build the label switch options from every supported source:
 *
 * - labels in each detection model's labelmap
 * - global `objects.track` labels
 * - camera `objects.track` labels
 * - labels from unsaved objects form values
 * - extra labels already configured on the current entity
 *
 * Unknown labels are kept so historical or custom values remain visible and
 * can be removed instead of being silently dropped.
 */
export function buildObjectLabelOptions({
  fullConfig,
  cameraConfig,
  objectsValues = [],
  extraLabels = [],
}: ObjectLabelSources): string[] {
  const labels = new Set<string>();

  fullConfig?.models?.forEach((model) => {
    if (model?.labelmap) {
      collectLabelmapLabels(model.labelmap, labels);
    }
  });

  extractTrackLabels(fullConfig?.objects).forEach((label) => labels.add(label));
  extractTrackLabels(cameraConfig?.objects).forEach((label) =>
    labels.add(label),
  );

  objectsValues.forEach((value) => {
    extractTrackLabels(value).forEach((label) => labels.add(label));
  });

  for (const label of extraLabels) {
    const trimmed = label.trim();
    if (trimmed) {
      labels.add(trimmed);
    }
  }

  return [...labels].sort((a, b) =>
    getObjectLabelDisplayName(a).localeCompare(
      getObjectLabelDisplayName(b),
      i18n.language,
    ),
  );
}

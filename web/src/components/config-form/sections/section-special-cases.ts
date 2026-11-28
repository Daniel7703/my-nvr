/**
 * Special case handling for config sections with schema/default issues.
 *
 * Some sections have schema patterns that cause false "Modified" indicators
 * when navigating to them due to how defaults are applied. This utility
 * centralizes the logic for detecting and handling these cases.
 */

import { RJSFSchema } from "@rjsf/utils";
import { cloneDeep, get, omit, set } from "lodash";
import { applySchemaDefaults } from "@/lib/config-schema";
import { isJsonObject } from "@/lib/utils";
import { HiddenFieldContext, JsonObject, JsonValue } from "@/types/configForm";
import { getEffectiveAttributeLabels } from "@/utils/configUtil";
import { getSupportedPreferredLanguageNames } from "@/utils/languageUtil";
import { getSceneChoices } from "@/utils/modelUtil";

/**
 * Sections that require special handling at the global level.
 * Add new section paths here as needed.
 */
const SPECIAL_CASE_SECTIONS = ["motion", "genai"] as const;

/**
 * Check if a section requires special case handling.
 */
export function isSpecialCaseSection(
  sectionPath: string,
  level: string,
): boolean {
  return (
    level === "global" &&
    SPECIAL_CASE_SECTIONS.includes(
      sectionPath as (typeof SPECIAL_CASE_SECTIONS)[number],
    )
  );
}

/**
 * Modify schema for sections that need defaults stripped or other modifications.
 *
 * - genai: Inject a default provider value on the additionalProperties shape.
 * - detect: Scenes are free-form names, so offer the configured model scenes
 *   (and a saved scene no model uses) as the choices for `scene`.
 * - objects: Promote tracked attribute labels (face, license_plate, courier
 *   logos) from `filters.additionalProperties` to explicit
 *   `filters.properties.<attr>` entries with a restricted FilterConfig
 *   shape, so RJSF renders just that one field for
 *   attribute filters. Non-attribute tracked labels (person, car, …)
 *   keep flowing through the unmodified `additionalProperties` and render
 *   the full FilterConfig form.
 */
export function modifySchemaForSection(
  sectionPath: string,
  level: string,
  schema: RJSFSchema | undefined,
  ctx?: HiddenFieldContext,
): RJSFSchema | undefined {
  if (!schema) return schema;

  if (sectionPath === "objects") {
    return modifyObjectsSchema(schema, ctx);
  }

  if (sectionPath === "detect") {
    return modifyDetectSchema(schema, ctx);
  }

  if (sectionPath === "review") {
    return modifyReviewSchema(schema, ctx);
  }

  if (!isSpecialCaseSection(sectionPath, level)) {
    return schema;
  }

  if (sectionPath === "genai") {
    const additional = schema.additionalProperties;
    if (
      additional &&
      typeof additional === "object" &&
      !Array.isArray(additional)
    ) {
      const props = (additional as RJSFSchema).properties;
      if (props && typeof props.provider === "object") {
        return {
          ...schema,
          additionalProperties: {
            ...additional,
            properties: {
              ...props,
              provider: { ...(props.provider as object), default: "openai" },
            },
          },
        };
      }
    }
  }

  return schema;
}

function modifyDetectSchema(
  schema: RJSFSchema,
  ctx: HiddenFieldContext | undefined,
): RJSFSchema {
  const properties = (schema as { properties?: Record<string, RJSFSchema> })
    .properties;

  if (!ctx || !properties?.scene) return schema;

  return {
    ...schema,
    properties: {
      ...properties,
      scene: { ...properties.scene, enum: getSceneChoices(ctx) },
    },
  };
}

/**
 * `activity_context` is typed `ActivityContextEnum | str`, which Pydantic
 * emits as `anyOf: [<enum>, <string>]`. On its own that renders as a type
 * selector plus a free-text input. Flatten it to a single enum so the form
 * shows one select, and include names from `activity_context_templates` so
 * custom templates can be picked without dropping to YAML.
 */
function getActivityContextField(schema: RJSFSchema): RJSFSchema | undefined {
  const properties = (schema as { properties?: Record<string, RJSFSchema> })
    .properties;
  const genai = properties?.genai as
    { properties?: Record<string, RJSFSchema> } | undefined;
  return genai?.properties?.activity_context;
}

function getActivityContextEnumValues(field: RJSFSchema): string[] {
  const values: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string" && value.length > 0) values.push(value);
  };

  if (Array.isArray(field.enum)) field.enum.forEach(add);
  if (Array.isArray(field.anyOf)) {
    field.anyOf.forEach((branch) => {
      if (isJsonObject(branch) && Array.isArray(branch.enum)) {
        branch.enum.forEach(add);
      }
    });
  }
  return values;
}

/**
 * Build the selectable activity contexts: the built-in template names from
 * the schema enum, then custom template names, then the current value.
 * Keeping the current value means a template deleted from the map while
 * still selected stays visible instead of turning the select blank.
 */
export function buildActivityContextChoices(
  schema: RJSFSchema | undefined,
  templates: unknown,
  currentValue: unknown,
): string[] {
  const field = schema ? getActivityContextField(schema) : undefined;
  const choices: string[] = [];
  const add = (value: unknown) => {
    if (typeof value !== "string" || value.length === 0) return;
    if (!choices.includes(value)) choices.push(value);
  };

  if (field) getActivityContextEnumValues(field).forEach(add);
  if (isJsonObject(templates)) Object.keys(templates).forEach(add);
  add(currentValue);
  return choices;
}

/**
 * Replace `activity_context` with a flat string field carrying `choices`.
 * Returns the original schema when the choices are unchanged so RJSF does
 * not rebuild the form (and lose focus) on every keystroke.
 */
export function withActivityContextChoices(
  schema: RJSFSchema | undefined,
  choices: string[],
): RJSFSchema | undefined {
  if (!schema) return schema;

  const properties = (schema as { properties?: Record<string, RJSFSchema> })
    .properties;
  const genai = properties?.genai as
    { properties?: Record<string, RJSFSchema> } | undefined;
  const field = genai?.properties?.activity_context;
  if (!properties || !genai?.properties || !field) return schema;

  const existing = field.enum;
  if (
    Array.isArray(existing) &&
    existing.length === choices.length &&
    existing.every((value, index) => value === choices[index])
  ) {
    return schema;
  }

  const { anyOf: _anyOf, ...rest } = field as {
    anyOf?: unknown;
    [key: string]: unknown;
  };

  return {
    ...schema,
    properties: {
      ...properties,
      genai: {
        ...genai,
        properties: {
          ...genai.properties,
          activity_context: {
            ...rest,
            type: "string",
            enum: choices,
          } as RJSFSchema,
        },
      },
    },
  };
}

export type ActivityContextCatalogEntry = {
  name: string;
  prompt?: string;
};

export type ActivityContextFillResult =
  | { action: "keep" }
  | { action: "unavailable"; scene: string }
  | { action: "missing"; scene: string }
  | { action: "fill"; data: JsonObject; scene: string; prompt: string }
  | { action: "confirm"; data: JsonObject; scene: string; prompt: string };

export type ActivityContextResolution =
  | { status: "ok"; prompt: string }
  | { status: "catalog-unavailable" }
  | { status: "missing" };

const isBlankPrompt = (value: unknown) =>
  typeof value !== "string" || value.trim().length === 0;

/**
 * Resolve the prompt body a scene name stands for. Built-in scenes win over
 * custom ones, matching how the backend resolves the selected scene.
 */
export function resolveActivityContextPrompt(
  name: unknown,
  templates: unknown,
  catalog: ActivityContextCatalogEntry[] | undefined,
): ActivityContextResolution {
  if (typeof name !== "string" || name.length === 0) {
    return { status: "missing" };
  }

  const builtIn = catalog?.find((entry) => entry.name === name);
  const customPrompt = isJsonObject(templates) ? templates[name] : undefined;
  const prompt = builtIn?.prompt ? builtIn.prompt : customPrompt;

  if (typeof prompt === "string" && prompt.trim().length > 0) {
    return { status: "ok", prompt };
  }

  return catalog === undefined
    ? { status: "catalog-unavailable" }
    : { status: "missing" };
}

/**
 * Fill the activity context prompt when the selected scene changes.
 *
 * An empty prompt is filled directly. A prompt the user already wrote is kept
 * unless they confirm the overwrite, so the caller decides when `confirm` is
 * returned. Scenes without a prompt body leave the field untouched.
 */
export function applyActivityContextFill(
  previousData: JsonObject | undefined,
  nextData: JsonObject,
  catalog: ActivityContextCatalogEntry[] | undefined,
): ActivityContextFillResult {
  const previousScene = get(previousData, "genai.activity_context");
  const nextScene = get(nextData, "genai.activity_context");

  if (
    previousScene === nextScene ||
    typeof nextScene !== "string" ||
    nextScene.length === 0
  ) {
    return { action: "keep" };
  }

  const resolution = resolveActivityContextPrompt(
    nextScene,
    get(nextData, "genai.activity_context_templates"),
    catalog,
  );

  if (resolution.status === "catalog-unavailable") {
    return { action: "unavailable", scene: nextScene };
  }
  if (resolution.status === "missing") {
    return { action: "missing", scene: nextScene };
  }

  const { prompt } = resolution;
  if (!isBlankPrompt(get(previousData, "genai.activity_context_prompt"))) {
    return { action: "confirm", data: nextData, scene: nextScene, prompt };
  }

  const data = cloneDeep(nextData) as JsonObject;
  set(data, "genai.activity_context_prompt", prompt);
  return { action: "fill", data, scene: nextScene, prompt };
}

function modifyReviewSchema(
  schema: RJSFSchema,
  ctx: HiddenFieldContext | undefined,
): RJSFSchema {
  if (!ctx) return schema;

  const genai =
    (ctx.level === "camera"
      ? ctx.fullCameraConfig?.review?.genai
      : undefined) ?? ctx.fullConfig.review?.genai;

  const withActivityContext =
    withActivityContextChoices(
      schema,
      buildActivityContextChoices(
        schema,
        genai?.activity_context_templates,
        genai?.activity_context,
      ),
    ) ?? schema;

  return (
    withPreferredLanguageChoices(
      withActivityContext,
      buildPreferredLanguageChoices(genai?.preferred_language),
    ) ?? withActivityContext
  );
}

/**
 * `preferred_language` is typed `str | None`, so it renders as a free-text
 * input. Offer the same languages as the settings page as choices while still
 * keeping any already-saved value that is not in that list.
 */
function getPreferredLanguageField(schema: RJSFSchema): RJSFSchema | undefined {
  const properties = (schema as { properties?: Record<string, RJSFSchema> })
    .properties;
  const genai = properties?.genai as
    { properties?: Record<string, RJSFSchema> } | undefined;
  return genai?.properties?.preferred_language;
}

export function buildPreferredLanguageChoices(currentValue: unknown): string[] {
  const choices = getSupportedPreferredLanguageNames();
  if (
    typeof currentValue === "string" &&
    currentValue.length > 0 &&
    !choices.includes(currentValue)
  ) {
    choices.push(currentValue);
  }
  return choices;
}

/**
 * Replace `preferred_language` with a flat string field carrying `choices`.
 * Returns the original schema when the choices are unchanged so RJSF does not
 * rebuild the form on every keystroke.
 */
export function withPreferredLanguageChoices(
  schema: RJSFSchema | undefined,
  choices: string[],
): RJSFSchema | undefined {
  if (!schema) return schema;

  const properties = (schema as { properties?: Record<string, RJSFSchema> })
    .properties;
  const genai = properties?.genai as
    { properties?: Record<string, RJSFSchema> } | undefined;
  const field = getPreferredLanguageField(schema);
  if (!properties || !genai?.properties || !field) return schema;

  const existing = field.enum;
  if (
    Array.isArray(existing) &&
    existing.length === choices.length &&
    existing.every((value, index) => value === choices[index])
  ) {
    return schema;
  }

  const { anyOf: _anyOf, ...rest } = field as {
    anyOf?: unknown;
    [key: string]: unknown;
  };

  return {
    ...schema,
    properties: {
      ...properties,
      genai: {
        ...genai,
        properties: {
          ...genai.properties,
          preferred_language: {
            ...rest,
            type: "string",
            enum: choices,
          } as RJSFSchema,
        },
      },
    },
  };
}

/**
 * Build a stripped FilterConfig schema for tracked attribute filters
 * (face, license_plate, etc.). Keeps only the fields meaningful for
 * attribute detections — `min_score`, `min_area`, `max_area`. `threshold`
 * and the ratio fields aren't exposed: attributes don't flow through
 * `_is_false_positive` (no median-of-history check), and aspect-ratio
 * filtering isn't a typical attribute-tuning knob.
 *
 * `min_area` and `max_area` are `Union[int, float]` in Pydantic which
 * emits as `anyOf` in JSON schema; we flatten to a plain `number` so RJSF
 * doesn't render the int/float type-selector dropdown for each attribute
 * filter. The backend still accepts either int (pixels) or float
 * (percentage) since the underlying FilterConfig union is unchanged.
 */
function buildAttributeFilterSchema(
  filterConfigSchema: RJSFSchema,
  attributeLabel: string,
): RJSFSchema {
  const props = isJsonObject(
    (filterConfigSchema as { properties?: unknown }).properties,
  )
    ? (filterConfigSchema as { properties: Record<string, RJSFSchema> })
        .properties
    : undefined;

  const minScoreSchema =
    props && props.min_score ? props.min_score : { type: "number" };

  const flattenToNumber = (src: RJSFSchema | undefined): RJSFSchema => {
    if (!src) return { type: "number" };
    const { anyOf: _anyOf, ...rest } = src as {
      anyOf?: unknown;
      [k: string]: unknown;
    };
    return { ...rest, type: "number" } as RJSFSchema;
  };

  return {
    type: "object",
    title: attributeLabel,
    properties: {
      min_score: minScoreSchema,
      min_area: flattenToNumber(props && props.min_area),
      max_area: flattenToNumber(props && props.max_area),
    },
    additionalProperties: false,
  } as RJSFSchema;
}

function modifyObjectsSchema(
  schema: RJSFSchema,
  ctx: HiddenFieldContext | undefined,
): RJSFSchema {
  if (!ctx) return schema;

  const allAttributes = getEffectiveAttributeLabels(
    ctx.fullConfig,
    ctx.fullCameraConfig,
    ctx.level,
  );

  // Resolve effective track at this scope, falling back through camera
  // config then global config (matches hideAttributeFilters in objects.ts).
  const trackFromForm = Array.isArray(
    (ctx.formData as { track?: unknown } | undefined)?.track,
  )
    ? (ctx.formData as { track: string[] }).track
    : undefined;
  const track =
    trackFromForm ??
    (ctx.level !== "global"
      ? ctx.fullCameraConfig?.objects?.track
      : undefined) ??
    ctx.fullConfig.objects?.track ??
    [];

  // Also promote any label that has a saved filter entry but isn't in
  // `track` (e.g. the user toggled an object off but left a customized
  // filter in YAML). Without this, RJSF falls back to the additional-
  // properties Key/Value editor for those orphans.
  const filtersSaved =
    (ctx.level !== "global"
      ? ctx.fullCameraConfig?.objects?.filters
      : undefined) ??
    ctx.fullConfig.objects?.filters ??
    {};

  if (track.length === 0 && Object.keys(filtersSaved).length === 0) {
    return schema;
  }

  const schemaProperties = isJsonObject(
    (schema as { properties?: unknown }).properties,
  )
    ? (schema as { properties: Record<string, RJSFSchema> }).properties
    : undefined;
  const filtersSchema =
    schemaProperties && schemaProperties.filters
      ? schemaProperties.filters
      : undefined;
  if (!filtersSchema) return schema;

  const filterEntrySchema = isJsonObject(
    (filtersSchema as { additionalProperties?: unknown }).additionalProperties,
  )
    ? (filtersSchema as { additionalProperties: RJSFSchema })
        .additionalProperties
    : undefined;
  if (!filterEntrySchema) return schema;

  const attributeSet = new Set(allAttributes);
  const existingProperties = isJsonObject(
    (filtersSchema as { properties?: unknown }).properties,
  )
    ? (filtersSchema as { properties: Record<string, RJSFSchema> }).properties
    : {};

  // Promote every tracked label (and any orphaned filter entry) to an
  // explicit property entry so RJSF renders it as a normal collapsible
  // (no additionalProperties key/value editor UI). Attribute labels get a
  // restricted shape with only `min_score`/`min_area`/`max_area`;
  // non-attribute labels get the full FilterConfig. Sorted alphabetically
  // so the filter collapsibles match the order of the sibling `track`
  // switches.
  const labelsToPromote = new Set<string>();
  for (const label of track) {
    if (typeof label === "string") labelsToPromote.add(label);
  }
  for (const key of Object.keys(filtersSaved)) {
    // Skip attribute labels that aren't tracked — those are hidden
    // entirely via hideAttributeFilters; promoting them would surface a
    // collapsible we then have to hide separately.
    if (attributeSet.has(key) && !labelsToPromote.has(key)) continue;
    labelsToPromote.add(key);
  }
  const sortedTrackedLabels = [...labelsToPromote].sort((a, b) =>
    a.localeCompare(b),
  );
  const updatedFilterProperties: Record<string, RJSFSchema> = {
    ...existingProperties,
  };
  for (const label of sortedTrackedLabels) {
    if (attributeSet.has(label)) {
      updatedFilterProperties[label] = buildAttributeFilterSchema(
        filterEntrySchema,
        label,
      );
    } else {
      updatedFilterProperties[label] = {
        ...filterEntrySchema,
        title: label,
      } as RJSFSchema;
    }
  }

  const updatedFiltersSchema: RJSFSchema = {
    ...filtersSchema,
    properties: updatedFilterProperties,
  };

  return {
    ...schema,
    properties: {
      ...schemaProperties,
      filters: updatedFiltersSchema,
    },
  };
}

/**
 * Get effective defaults for sections with special schema patterns.
 *
 * - motion: Has anyOf schema with [null, MotionConfig]. When stored value is
 *   null, derive defaults from the non-null anyOf branch to avoid showing
 *   changes when navigating to the page.
 */
export function getEffectiveDefaultsForSection(
  sectionPath: string,
  level: string,
  schema: RJSFSchema | undefined,
  schemaDefaults: unknown,
): unknown {
  if (!isSpecialCaseSection(sectionPath, level) || !schema) {
    return schemaDefaults;
  }

  // motion: Derive defaults from non-null anyOf branch
  if (sectionPath === "motion") {
    const anyOfSchemas = (schema as { anyOf?: unknown[] }).anyOf;
    if (!anyOfSchemas || !Array.isArray(anyOfSchemas)) {
      return schemaDefaults;
    }

    // Find the non-null motion config schema
    const motionSchema = anyOfSchemas.find(
      (s) =>
        typeof s === "object" &&
        s !== null &&
        (s as { type?: string }).type !== "null",
    );

    if (!motionSchema) {
      return schemaDefaults;
    }

    return applySchemaDefaults(motionSchema as RJSFSchema, {});
  }

  return schemaDefaults;
}

// Sections whose `filters` dict is keyed by a sibling list field. The backend
// auto-populates these filters at config init but doesn't re-run after profile
// merges, so we synthesize the missing entries on the frontend.
const FILTER_SECTIONS: Record<string, { listField: string }> = {
  objects: { listField: "track" },
  audio: { listField: "listen" },
};

/**
 * Add default filter entries for any label in the section's list field
 * (e.g. `objects.track`, `audio.listen`) that isn't already in `filters`, so
 * each label gets a collapsible. The backend only auto-populates filters at
 * config init, not after profile merges.
 */
export function synthesizeMissingFilters(
  sectionPath: string,
  data: unknown,
  sectionSchema: RJSFSchema | undefined,
): unknown {
  const sectionConfig = FILTER_SECTIONS[sectionPath];
  if (!sectionConfig) return data;
  if (!isJsonObject(data)) return data;

  const listValue = (data as JsonObject)[sectionConfig.listField];
  if (!Array.isArray(listValue) || listValue.length === 0) return data;

  const properties = (sectionSchema as { properties?: Record<string, unknown> })
    ?.properties;
  const filtersSchema = isJsonObject(properties)
    ? (properties.filters as { additionalProperties?: unknown } | undefined)
    : undefined;
  const filterEntrySchema = isJsonObject(filtersSchema?.additionalProperties)
    ? (filtersSchema.additionalProperties as RJSFSchema)
    : undefined;

  const existingFilters = isJsonObject((data as JsonObject).filters)
    ? ((data as JsonObject).filters as JsonObject)
    : {};

  const newFilters: JsonObject = { ...existingFilters };
  let added = false;
  for (const label of listValue) {
    if (typeof label !== "string") continue;
    if (Object.prototype.hasOwnProperty.call(newFilters, label)) continue;
    newFilters[label] = (
      filterEntrySchema ? applySchemaDefaults(filterEntrySchema, {}) : {}
    ) as JsonValue;
    added = true;
  }

  if (!added) return data;
  return { ...(data as JsonObject), filters: newFilters };
}

// a Frigate+ model's config comes from its model info, so these are either
// redundant or stale leftovers from a custom model. A missing input_dtype
// in the model info means the int default.
const PLUS_SUPPLIED_MODEL_FIELDS = [
  "width",
  "height",
  "input_tensor",
  "input_pixel_format",
  "input_dtype",
  "model_type",
];

/**
 * Sanitize overrides payloads for section-specific quirks.
 */
export function sanitizeOverridesForSection(
  sectionPath: string,
  level: string,
  overrides: unknown,
): unknown {
  // the models list is saved whole
  if (sectionPath === "models" && Array.isArray(overrides)) {
    return overrides.map((model) => {
      if (
        !isJsonObject(model) ||
        typeof model.path !== "string" ||
        !model.path.startsWith("plus://")
      ) {
        return model;
      }

      return omit(model, PLUS_SUPPLIED_MODEL_FIELDS);
    });
  }

  if (!overrides || !isJsonObject(overrides)) {
    return overrides;
  }

  if (sectionPath === "ffmpeg" && level === "camera") {
    const overridesObj = overrides as JsonObject;
    const inputs = overridesObj.inputs;
    if (!Array.isArray(inputs)) {
      return overrides;
    }

    const cleanedInputs = inputs.map((input) => {
      if (!isJsonObject(input)) {
        return input;
      }

      const cleanedInput = { ...input } as JsonObject;
      ["global_args", "hwaccel_args", "input_args"].forEach((key) => {
        const value = cleanedInput[key];
        if (Array.isArray(value) && value.length === 0) {
          delete cleanedInput[key];
        }
      });

      return cleanedInput;
    });

    return {
      ...overridesObj,
      inputs: cleanedInputs,
    };
  }

  const flattenRecordWithDots = (
    value: JsonObject,
    prefix: string = "",
  ): JsonObject => {
    const flattened: JsonObject = {};
    Object.entries(value).forEach(([key, entry]) => {
      const nextKey = prefix ? `${prefix}.${key}` : key;
      if (isJsonObject(entry)) {
        Object.assign(flattened, flattenRecordWithDots(entry, nextKey));
      } else {
        flattened[nextKey] = entry as JsonValue;
      }
    });
    return flattened;
  };

  if (sectionPath === "logger") {
    const overridesObj = overrides as JsonObject;
    const logs = overridesObj.logs;
    if (isJsonObject(logs)) {
      return {
        ...overridesObj,
        logs: flattenRecordWithDots(logs),
      };
    }
  }

  if (sectionPath === "environment_vars") {
    const overridesObj = overrides as JsonObject;
    return flattenRecordWithDots(overridesObj);
  }

  return overrides;
}

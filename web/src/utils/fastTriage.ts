import type {
  FastTriageResult,
  FastTriageStatus,
  LegacyFastTriageBehaviors,
} from "@/types/review";

export type NormalizedFastBehaviorFinding = {
  title?: string;
  titleKey?: string;
  confidence: number;
  evidence: string;
};

export type NormalizedFastTriageResult = {
  status: FastTriageStatus;
  title?: string;
  titleKey?: string;
  summary?: string;
  description?: string;
  behaviors: NormalizedFastBehaviorFinding[];
  needs_review: boolean;
  score: number;
  risk_level: number;
  reason?: string | null;
  frames: number;
  generated_at?: number;
};

const STATUSES: FastTriageStatus[] = [
  "success",
  "timeout",
  "failed",
  "unavailable",
  "skipped",
];

const LEGACY_BEHAVIORS: {
  key: keyof LegacyFastTriageBehaviors;
  titleKey: string;
}[] = [
  { key: "possible_fall", titleKey: "behavior.fall" },
  { key: "possible_fight", titleKey: "behavior.fight" },
  { key: "possible_climb", titleKey: "behavior.climb" },
  { key: "possible_fare_evasion", titleKey: "behavior.fareEvasion" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toConfidence(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }

  return Math.min(1, Math.max(0, value));
}

function fallbackScore(behaviors: NormalizedFastBehaviorFinding[]): number {
  return behaviors.reduce(
    (highest, behavior) => Math.max(highest, behavior.confidence),
    0,
  );
}

function normalizeScore(
  value: unknown,
  behaviors: NormalizedFastBehaviorFinding[],
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallbackScore(behaviors);
  }

  return Math.min(1, Math.max(0, value));
}

function normalizeRiskLevel(
  value: unknown,
  behaviors: NormalizedFastBehaviorFinding[],
): number {
  if (behaviors.length === 0) {
    return 0;
  }

  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 2
  ) {
    return 1;
  }

  return value;
}

function normalizeNewBehaviors(
  value: unknown,
): NormalizedFastBehaviorFinding[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const findings: NormalizedFastBehaviorFinding[] = [];

  for (const entry of value) {
    if (!isRecord(entry)) {
      continue;
    }

    const title = cleanText(entry.title);
    if (!title) {
      continue;
    }

    findings.push({
      title,
      confidence: toConfidence(entry.confidence),
      evidence: cleanText(entry.evidence) ?? "",
    });
  }

  return findings;
}

function normalizeLegacyBehaviors(
  value: unknown,
): NormalizedFastBehaviorFinding[] {
  if (!isRecord(value)) {
    return [];
  }

  const findings: NormalizedFastBehaviorFinding[] = [];

  for (const { key, titleKey } of LEGACY_BEHAVIORS) {
    const entry = value[key];
    if (!isRecord(entry) || entry.detected !== true) {
      continue;
    }

    findings.push({
      titleKey,
      confidence: toConfidence(entry.confidence),
      evidence: cleanText(entry.evidence) ?? "",
    });
  }

  return findings;
}

/**
 * Normalize a stored fast triage result.
 *
 * New results use a `title` and a `behaviors` list. Historical results used
 * four fixed behavior fields, so both shapes are accepted here and the UI can
 * render them without guessing.
 */
export function normalizeFastTriageResult(
  result: FastTriageResult,
): NormalizedFastTriageResult {
  const status = STATUSES.includes(result.status) ? result.status : "failed";
  const behaviors = Array.isArray(result.behaviors)
    ? normalizeNewBehaviors(result.behaviors)
    : normalizeLegacyBehaviors(result.behaviors);

  let title = cleanText(result.title);
  const summary = cleanText(result.summary);
  const reason = typeof result.reason === "string" ? result.reason : null;
  let titleKey: string | undefined;

  if (!title) {
    if (summary) {
      title = summary;
    } else if (cleanText(reason)) {
      title = cleanText(reason);
    } else if (behaviors[0]?.title) {
      title = behaviors[0].title;
    } else if (behaviors[0]?.titleKey) {
      titleKey = behaviors[0].titleKey;
    }
  }

  const score = normalizeScore(result.score, behaviors);
  const risk_level = normalizeRiskLevel(result.risk_level, behaviors);
  const generated_at =
    typeof result.generated_at === "number" &&
    Number.isFinite(result.generated_at)
      ? result.generated_at
      : undefined;

  return {
    status,
    title,
    titleKey,
    summary,
    description: summary ?? (behaviors[0]?.evidence || behaviors[0]?.title),
    behaviors,
    needs_review: status === "success" && behaviors.length > 0,
    score,
    risk_level,
    reason,
    frames: Number.isFinite(result.frames) ? result.frames : 0,
    generated_at,
  };
}

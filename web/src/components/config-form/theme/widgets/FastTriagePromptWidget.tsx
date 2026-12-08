// Fast triage prompt editor with a merged built-in and custom prompt.
// Used by the camera review GenAI configuration.

import { useEffect, useRef, useState } from "react";
import type { WidgetProps } from "@rjsf/utils";
import axios from "axios";
import { useTranslation } from "react-i18next";
import {
  LuCheck,
  LuLanguages,
  LuRefreshCw,
  LuRotateCcw,
  LuX,
} from "react-icons/lu";
import { toast } from "sonner";
import useSWR from "swr";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GenAIRolesResponse } from "@/types/chat";
import { getPreferredLanguageName } from "@/utils/languageUtil";
import { TextareaWidget } from "./TextareaWidget";

type FastTriagePromptVariable = {
  name: string;
  description: string;
};

type FastTriagePromptResponse = {
  template?: string;
  placeholders?: FastTriagePromptVariable[];
};

type TranslationResponse = {
  markdown?: string;
  message?: string;
};

const PROMPT_MAX_LENGTH = 20000;

const VARIABLE_I18N_KEYS: Record<string, string> = {
  camera: "camera",
  review_start: "reviewStart",
  zones: "zones",
  people_tracked: "peopleTracked",
  frame_times: "frameTimes",
  preferred_language: "preferredLanguage",
};

function extractPromptVariables(text: string): string[] {
  const matches = text.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g);
  return Array.from(new Set(Array.from(matches, (match) => match[1])));
}

export function FastTriagePromptWidget(props: WidgetProps) {
  const { value, disabled, readonly, onChange, options } = props;
  const { t, i18n } = useTranslation(["views/settings"]);
  const {
    data,
    error,
    isLoading,
    mutate: retryTemplate,
  } = useSWR<FastTriagePromptResponse>("genai/fast_triage_prompt", {
    revalidateOnFocus: false,
  });
  const {
    data: genaiRoles,
    error: genaiRolesError,
    isLoading: genaiRolesLoading,
    mutate: mutateGenaiRoles,
  } = useSWR<GenAIRolesResponse>("genai/roles", {
    revalidateOnFocus: false,
  });

  const text = typeof value === "string" ? value : "";
  const isEditable = !disabled && !readonly;
  const template = data?.template;
  const variables = data?.placeholders ?? [];
  const usesCustomPrompt = text.trim().length > 0;
  const hasChatRole = Boolean(genaiRoles?.chat);
  const rolesFailed = Boolean(genaiRolesError);

  const [draft, setDraft] = useState(text);
  const lastEmittedRef = useRef<string | null | undefined>(undefined);
  const hasEmittedRef = useRef(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewSource, setPreviewSource] = useState<string | null>(null);

  useEffect(() => {
    if (hasEmittedRef.current && value === lastEmittedRef.current) {
      return;
    }

    const nextValue = typeof value === "string" ? value : "";
    setDraft(nextValue.length > 0 ? nextValue : (template ?? ""));
  }, [value, template]);

  const isTooLong = draft.length > PROMPT_MAX_LENGTH;
  const previewIsStale =
    preview !== null && previewSource !== null && previewSource !== draft;

  const handleDraftChange = (next: string) => {
    setDraft(next);
    const emitted = next === "" ? null : next;
    lastEmittedRef.current = emitted;
    hasEmittedRef.current = true;
    onChange(emitted);
  };

  const handleRestore = () => {
    setDraft(template ?? "");
    lastEmittedRef.current = null;
    hasEmittedRef.current = true;
    onChange(null);
    setPreview(null);
    setPreviewSource(null);
  };

  const handleTranslate = async () => {
    if (isTranslating) {
      return;
    }

    if (rolesFailed) {
      toast.error(t("cameraReview.fastTriage.prompt.translationRolesFailed"), {
        action: {
          label: t("cameraReview.fastTriage.prompt.retry"),
          onClick: () => {
            void mutateGenaiRoles();
          },
        },
      });
      return;
    }

    if (draft.trim().length === 0) {
      toast.info(t("cameraReview.fastTriage.prompt.translationEmpty"));
      return;
    }

    if (!hasChatRole) {
      toast.warning(t("cameraReview.fastTriage.prompt.translationNoChatRole"));
      return;
    }

    if (draft.length > PROMPT_MAX_LENGTH) {
      toast.error(
        t("cameraReview.fastTriage.prompt.translationTooLong", {
          current: draft.length,
          max: PROMPT_MAX_LENGTH,
        }),
      );
      return;
    }

    const source = draft;
    const sourceVariables = extractPromptVariables(source);
    setPreview(null);
    setPreviewSource(null);
    setIsTranslating(true);

    try {
      const response = await axios.post<TranslationResponse>("genai/polish", {
        text: source,
        language: getPreferredLanguageName(i18n.language),
        prompt_type: "fast_triage",
      });
      const translated = response.data.markdown?.trim();

      if (!translated) {
        toast.error(t("cameraReview.fastTriage.prompt.translationNoResult"));
        return;
      }

      if (translated.length > PROMPT_MAX_LENGTH) {
        toast.error(
          t("cameraReview.fastTriage.prompt.translationTooLong", {
            current: translated.length,
            max: PROMPT_MAX_LENGTH,
          }),
        );
        return;
      }

      const translatedVariables = extractPromptVariables(translated);
      const missingVariables = sourceVariables.filter(
        (name) => !translatedVariables.includes(name),
      );

      if (missingVariables.length > 0) {
        toast.error(
          t("cameraReview.fastTriage.prompt.translationMissingVariables", {
            variables: missingVariables.map((name) => `$${name}`).join(", "),
          }),
        );
        return;
      }

      setPreview(translated);
      setPreviewSource(source);
    } catch (error) {
      if (
        axios.isAxiosError(error) &&
        (error.code === "ECONNABORTED" || error.response?.status === 504)
      ) {
        toast.error(t("cameraReview.fastTriage.prompt.translationTimeout"));
      } else {
        const message =
          axios.isAxiosError(error) &&
          typeof error.response?.data?.message === "string"
            ? error.response.data.message
            : error instanceof Error
              ? error.message
              : t("cameraReview.fastTriage.prompt.translationNoResult");
        toast.error(
          t("cameraReview.fastTriage.prompt.translationFailed", {
            error: message,
          }),
        );
      }
    } finally {
      setIsTranslating(false);
    }
  };

  const handleApplyTranslation = () => {
    if (!preview || previewIsStale) {
      return;
    }

    setDraft(preview);
    lastEmittedRef.current = preview;
    hasEmittedRef.current = true;
    onChange(preview);
    setPreview(null);
    setPreviewSource(null);
    toast.success(t("cameraReview.fastTriage.prompt.translationApplied"));
  };

  const translateLabel = isTranslating
    ? t("cameraReview.fastTriage.prompt.translating")
    : t("cameraReview.fastTriage.prompt.translate");
  const translateTitle = genaiRolesLoading
    ? t("cameraReview.fastTriage.prompt.translationRolesLoading")
    : rolesFailed
      ? t("cameraReview.fastTriage.prompt.translationRolesFailed")
      : !hasChatRole
        ? t("cameraReview.fastTriage.prompt.translationNoChatRole")
        : translateLabel;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg bg-secondary/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium">
            {t("cameraReview.fastTriage.prompt.editorTitle")}
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs",
              usesCustomPrompt
                ? "bg-unsaved/20 text-foreground"
                : "bg-secondary text-muted-foreground",
            )}
          >
            {usesCustomPrompt
              ? t("cameraReview.fastTriage.prompt.usingCustom")
              : t("cameraReview.fastTriage.prompt.usingBuiltin")}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("cameraReview.fastTriage.prompt.editorDescription")}
        </p>

        {isLoading && (
          <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
            <ActivityIndicator size={16} />
            {t("cameraReview.fastTriage.prompt.loading")}
          </div>
        )}

        {!isLoading && error && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-background p-3">
            <p className="text-sm text-danger">
              {t("cameraReview.fastTriage.prompt.loadFailed")}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              aria-label={t("cameraReview.fastTriage.prompt.retry")}
              title={t("cameraReview.fastTriage.prompt.retry")}
              onClick={() => {
                void retryTemplate();
              }}
            >
              <LuRefreshCw className="size-4" />
            </Button>
          </div>
        )}

        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label={translateLabel}
            title={translateTitle}
            disabled={!isEditable || isTranslating || genaiRolesLoading}
            onClick={() => {
              void handleTranslate();
            }}
          >
            {isTranslating ? (
              <ActivityIndicator size={14} />
            ) : (
              <LuLanguages className="size-4" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label={t("cameraReview.fastTriage.prompt.restore")}
            title={t("cameraReview.fastTriage.prompt.restore")}
            disabled={!isEditable || !template || isLoading}
            onClick={handleRestore}
          >
            <LuRotateCcw className="size-4" />
          </Button>
        </div>

        <TextareaWidget
          {...props}
          value={draft}
          onChange={handleDraftChange}
          options={{
            ...options,
            rows: 10,
            placeholder: t("cameraReview.fastTriage.prompt.placeholder"),
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={cn("text-muted-foreground", isTooLong && "text-danger")}
          >
            {t("cameraReview.fastTriage.prompt.characterCount", {
              current: draft.length,
              max: PROMPT_MAX_LENGTH,
            })}
          </span>
          {isTooLong && (
            <span className="text-danger">
              {t("cameraReview.fastTriage.prompt.tooLong", {
                max: PROMPT_MAX_LENGTH,
              })}
            </span>
          )}
        </div>

        {usesCustomPrompt && (
          <div className="space-y-1 rounded-md bg-unsaved/10 p-3 text-xs">
            <p className="font-medium text-foreground">
              {t("cameraReview.fastTriage.prompt.replacementWarning")}
            </p>
            <p className="text-muted-foreground">
              {t("cameraReview.fastTriage.prompt.replacementHelp")}
            </p>
          </div>
        )}

        {variables.length > 0 && (
          <div className="space-y-1">
            <div className="text-xs font-medium">
              {t("cameraReview.fastTriage.prompt.variablesTitle")}
            </div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {variables.map((variable) => (
                <li key={variable.name}>
                  <code className="rounded bg-background px-1 py-0.5 font-mono">
                    ${variable.name}
                  </code>
                  {" - "}
                  {t(
                    `cameraReview.fastTriage.prompt.variables.${
                      VARIABLE_I18N_KEYS[variable.name] ?? variable.name
                    }`,
                    { defaultValue: variable.description },
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              {t("cameraReview.fastTriage.prompt.unknownVariables")}
            </p>
          </div>
        )}
      </div>

      {preview && (
        <div className="space-y-3 rounded-lg bg-secondary p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium">
              {t("cameraReview.fastTriage.prompt.translationPreviewTitle")}
            </div>
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-foreground"
                aria-label={t(
                  "cameraReview.fastTriage.prompt.cancelTranslation",
                )}
                title={t("cameraReview.fastTriage.prompt.cancelTranslation")}
                onClick={() => {
                  setPreview(null);
                  setPreviewSource(null);
                }}
              >
                <LuX className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-foreground"
                aria-label={t(
                  "cameraReview.fastTriage.prompt.applyTranslation",
                )}
                title={t("cameraReview.fastTriage.prompt.applyTranslation")}
                disabled={!isEditable || previewIsStale}
                onClick={handleApplyTranslation}
              >
                <LuCheck className="size-4" />
              </Button>
            </div>
          </div>
          {previewIsStale && (
            <p className="rounded-md bg-unsaved/20 p-2 text-xs text-foreground">
              {t("cameraReview.fastTriage.prompt.translationPreviewStale")}
            </p>
          )}
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-background p-3 font-mono text-xs leading-relaxed">
            {preview}
          </pre>
        </div>
      )}
    </div>
  );
}

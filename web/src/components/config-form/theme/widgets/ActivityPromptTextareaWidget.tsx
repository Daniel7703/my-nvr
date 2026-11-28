// Activity prompt textarea with a model polish action
// Used by the review GenAI config for activity context prompts.

import { useState } from "react";
import type { WidgetProps } from "@rjsf/utils";
import axios from "axios";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LuSparkles } from "react-icons/lu";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GenAIRolesResponse } from "@/types/chat";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { getPreferredLanguageName } from "@/utils/languageUtil";
import { resolvePolishNamespace } from "../polishNamespace";
import { TextareaWidget } from "./TextareaWidget";

type PolishResponse = {
  markdown?: string;
  message?: string;
};

const markdownComponents = {
  h1: (props: React.HTMLAttributes<HTMLHeadingElement>) => (
    <h1 className="mb-1 mt-3 text-base font-semibold" {...props} />
  ),
  h2: (props: React.HTMLAttributes<HTMLHeadingElement>) => (
    <h2 className="mb-1 mt-3 text-sm font-semibold" {...props} />
  ),
  h3: (props: React.HTMLAttributes<HTMLHeadingElement>) => (
    <h3 className="mb-1 mt-2 text-sm font-medium" {...props} />
  ),
  p: (props: React.HTMLAttributes<HTMLParagraphElement>) => (
    <p className="text-sm leading-relaxed" {...props} />
  ),
  ul: (props: React.HTMLAttributes<HTMLUListElement>) => (
    <ul className="list-disc space-y-1 pl-5 text-sm" {...props} />
  ),
  ol: (props: React.HTMLAttributes<HTMLOListElement>) => (
    <ol className="list-decimal space-y-1 pl-5 text-sm" {...props} />
  ),
  code: (props: React.HTMLAttributes<HTMLElement>) => (
    <code
      className="rounded bg-background px-1 py-0.5 font-mono text-xs"
      {...props}
    />
  ),
  pre: (props: React.HTMLAttributes<HTMLPreElement>) => (
    <pre
      className="overflow-auto rounded-md bg-background p-3 font-mono text-xs"
      {...props}
    />
  ),
};

export function ActivityPromptTextareaWidget(props: WidgetProps) {
  const { value, disabled, readonly, onChange, options } = props;
  // Widgets share the same polish copy by default; a caller can point at a
  // different prefix and pick which backend polish instruction to use.
  const polishPrefix =
    typeof options.polishI18nPrefix === "string" && options.polishI18nPrefix
      ? options.polishI18nPrefix
      : "review.activityPromptPolish";
  // The settings page is the default owner of the polish copy. Other screens
  // can reuse the widget by pointing at their own namespace.
  const polishNamespace = resolvePolishNamespace(options);
  const polishPromptType =
    options.polishPromptType === "object_caption"
      ? "object_caption"
      : "activity_context";
  const { t, i18n } = useTranslation([polishNamespace]);
  const {
    data: genaiRoles,
    error: genaiRolesError,
    isLoading: genaiRolesLoading,
    mutate: mutateGenaiRoles,
  } = useSWR<GenAIRolesResponse>("genai/roles", {
    revalidateOnFocus: false,
  });

  const [isPolishing, setIsPolishing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewSourceText, setPreviewSourceText] = useState<string | null>(
    null,
  );

  const hasChatRole = Boolean(genaiRoles?.chat);
  const rolesFailed = Boolean(genaiRolesError);
  const text = typeof value === "string" ? value : "";
  const isEditable = !disabled && !readonly;
  const previewIsStale =
    preview !== null &&
    previewSourceText !== null &&
    previewSourceText !== text;

  const polish = async () => {
    if (isPolishing) return;

    if (rolesFailed) {
      toast.error(t(`${polishPrefix}.rolesFailed`, { ns: polishNamespace }), {
        action: {
          label: t(`${polishPrefix}.retry`, { ns: polishNamespace }),
          onClick: () => {
            void mutateGenaiRoles();
          },
        },
      });
      return;
    }

    if (text.trim().length === 0) {
      toast.info(t(`${polishPrefix}.emptyText`, { ns: polishNamespace }));
      return;
    }

    if (!hasChatRole) {
      toast.warning(t(`${polishPrefix}.noChatRole`, { ns: polishNamespace }));
      return;
    }

    const sourceText = text;
    setPreview(null);
    setPreviewSourceText(null);
    setIsPolishing(true);
    try {
      const response = await axios.post<PolishResponse>("genai/polish", {
        text: sourceText,
        language: getPreferredLanguageName(i18n.language),
        prompt_type: polishPromptType,
      });
      const markdown = response.data?.markdown;
      if (!markdown) throw new Error("empty response");
      setPreview(markdown);
      setPreviewSourceText(sourceText);
    } catch (error) {
      const isTimeout =
        axios.isAxiosError(error) &&
        (error.code === "ECONNABORTED" || error.response?.status === 504);
      if (isTimeout) {
        toast.error(t(`${polishPrefix}.timeout`, { ns: polishNamespace }));
      } else {
        const message =
          axios.isAxiosError(error) && error.response?.data?.message
            ? error.response.data.message
            : error instanceof Error
              ? error.message
              : "Unknown error";
        toast.error(
          t(`${polishPrefix}.failed`, {
            ns: polishNamespace,
            error: message,
          }),
        );
      }
    } finally {
      setIsPolishing(false);
    }
  };

  const buttonLabel = isPolishing
    ? t(`${polishPrefix}.polishing`, { ns: polishNamespace })
    : t(`${polishPrefix}.button`, { ns: polishNamespace });
  const buttonTitle = genaiRolesLoading
    ? t(`${polishPrefix}.rolesLoading`, { ns: polishNamespace })
    : rolesFailed
      ? t(`${polishPrefix}.rolesFailed`, { ns: polishNamespace })
      : hasChatRole
        ? buttonLabel
        : t(`${polishPrefix}.noChatRole`, { ns: polishNamespace });

  return (
    <div className="relative space-y-2">
      {isEditable && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            "absolute right-0 size-7 text-muted-foreground hover:text-foreground",
            // additional property cards add a larger gap above the field, so
            // the button needs to rise further to sit on the label row
            options.additionalPropertyLayout === "stacked"
              ? "-top-10"
              : "-top-8",
          )}
          disabled={isPolishing || genaiRolesLoading}
          aria-label={buttonLabel}
          title={buttonTitle}
          onClick={polish}
        >
          {isPolishing ? (
            <ActivityIndicator size={14} />
          ) : (
            <LuSparkles className="size-4" />
          )}
        </Button>
      )}

      <TextareaWidget {...props} options={options} />

      {preview && (
        <div className="space-y-2 rounded-lg bg-secondary p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t(`${polishPrefix}.previewTitle`, {
              ns: polishNamespace,
            })}
          </div>
          {previewIsStale && (
            <div className="rounded-md bg-unsaved/20 p-2 text-xs text-foreground">
              {t(`${polishPrefix}.previewStale`, {
                ns: polishNamespace,
              })}
            </div>
          )}
          <div
            className={cn(
              "max-h-80 space-y-1 overflow-auto rounded-md bg-background p-3",
            )}
          >
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={markdownComponents}
            >
              {preview}
            </ReactMarkdown>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setPreview(null);
                setPreviewSourceText(null);
              }}
            >
              {t(`${polishPrefix}.cancel`, {
                ns: polishNamespace,
              })}
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-selected text-white hover:bg-selected/90"
              disabled={previewIsStale}
              onClick={() => {
                if (previewIsStale) return;
                onChange(preview);
                setPreview(null);
                setPreviewSourceText(null);
              }}
            >
              {t(`${polishPrefix}.apply`, { ns: polishNamespace })}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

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
  const { t, i18n } = useTranslation(["views/settings"]);
  const { data: genaiRoles } = useSWR<GenAIRolesResponse>("genai/roles", {
    revalidateOnFocus: false,
  });

  const [isPolishing, setIsPolishing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const hasChatRole = Boolean(genaiRoles?.chat);
  const text = typeof value === "string" ? value : "";
  const isEditable = !disabled && !readonly;

  const polish = async () => {
    if (isPolishing) return;

    if (text.trim().length === 0) {
      toast.info(
        t("review.activityPromptPolish.emptyText", { ns: "views/settings" }),
      );
      return;
    }

    if (!hasChatRole) {
      toast.warning(
        t("review.activityPromptPolish.noChatRole", { ns: "views/settings" }),
      );
      return;
    }

    setIsPolishing(true);
    try {
      const response = await axios.post<PolishResponse>("genai/polish", {
        text,
        language: i18n.language,
      });
      const markdown = response.data?.markdown;
      if (!markdown) throw new Error("empty response");
      setPreview(markdown);
    } catch (error) {
      const message =
        axios.isAxiosError(error) && error.response?.data?.message
          ? error.response.data.message
          : error instanceof Error
            ? error.message
            : "Unknown error";
      toast.error(
        t("review.activityPromptPolish.failed", {
          ns: "views/settings",
          error: message,
        }),
      );
    } finally {
      setIsPolishing(false);
    }
  };

  const buttonLabel = isPolishing
    ? t("review.activityPromptPolish.polishing", { ns: "views/settings" })
    : t("review.activityPromptPolish.button", { ns: "views/settings" });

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
          disabled={isPolishing || !genaiRoles}
          aria-label={buttonLabel}
          title={
            hasChatRole
              ? buttonLabel
              : t("review.activityPromptPolish.noChatRole", {
                  ns: "views/settings",
                })
          }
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
            {t("review.activityPromptPolish.previewTitle", {
              ns: "views/settings",
            })}
          </div>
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
              onClick={() => setPreview(null)}
            >
              {t("review.activityPromptPolish.cancel", {
                ns: "views/settings",
              })}
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-selected text-white hover:bg-selected/90"
              onClick={() => {
                onChange(preview);
                setPreview(null);
              }}
            >
              {t("review.activityPromptPolish.apply", { ns: "views/settings" })}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

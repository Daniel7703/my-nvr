import { useMemo } from "react";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import type { SectionRendererProps } from "./registry";

type ActivityContextTemplate = {
  name: string;
  title: string;
  description: string;
  prompt: string;
  concerns: string[];
};

type GenAIActivityContextFormData = {
  genai?: {
    activity_context?: string;
    activity_context_prompt?: string;
    activity_context_templates?: Record<string, string>;
  };
};

/**
 * Show the prompt a selected activity context template sends to the model.
 *
 * The template text lives in the backend so this preview never keeps a second
 * copy. It reads the live form data, so switching the selector updates the
 * preview before the section is saved. This component is read-only and never
 * writes to the form.
 */
export default function ActivityContextPreview({
  formContext,
}: SectionRendererProps) {
  const { t } = useTranslation("views/settings");
  const { data: catalog } = useSWR<ActivityContextTemplate[]>(
    "genai/activity_contexts",
  );

  const genai = (
    formContext?.formData as GenAIActivityContextFormData | undefined
  )?.genai;
  const selected = genai?.activity_context?.trim() ?? "";
  const overridePrompt = genai?.activity_context_prompt?.trim() ?? "";

  const builtin = useMemo(
    () => catalog?.find((entry) => entry.name === selected),
    [catalog, selected],
  );

  const customPrompt = useMemo(() => {
    if (!selected || builtin) {
      return "";
    }
    return (genai?.activity_context_templates?.[selected] ?? "").trim();
  }, [builtin, genai?.activity_context_templates, selected]);

  if (!selected) {
    return null;
  }

  const prompt = builtin?.prompt?.trim() || customPrompt;
  const concerns = builtin?.concerns ?? [];
  const displayName = builtin
    ? t(`review.activityContext.${builtin.name}`, {
        defaultValue: builtin.title,
      })
    : selected;

  return (
    <div className="mt-3 max-w-3xl space-y-2 rounded-lg bg-secondary p-4">
      <div className="text-sm font-medium">
        {t("review.activityContextPreview.title", { name: displayName })}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("review.activityContextPreview.englishOnly")}
      </p>
      {overridePrompt && (
        <p className="rounded-md bg-background p-2 text-xs">
          {t("review.activityContextPreview.overrideNote")}
        </p>
      )}
      {prompt ? (
        <>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-background p-3 font-mono text-xs leading-relaxed">
            {prompt}
          </pre>
          {concerns.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-medium">
                {t("review.activityContextPreview.defaultConcerns")}
              </div>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {concerns.map((concern) => (
                  <li key={concern}>{concern}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("review.activityContextPreview.undefinedTemplate", {
            name: selected,
          })}
        </p>
      )}
    </div>
  );
}

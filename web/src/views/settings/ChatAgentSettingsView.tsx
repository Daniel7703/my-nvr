import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR, { useSWRConfig } from "swr";
import axios from "axios";
import { toast } from "sonner";
import { LuCheck, LuRefreshCw, LuTriangleAlert, LuX } from "react-icons/lu";

import ActivityIndicator from "@/components/indicators/activity-indicator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  fetchChatHarnessStatus,
  fetchChatSkills,
  probeChatHarness,
  type ChatHarnessProbeResponse,
  type ChatHarnessStatus,
  type ChatSkillsResponse,
} from "@/api/chatSettings";
import { cn } from "@/lib/utils";
import type { ChatConfig, FrigateConfig } from "@/types/frigateConfig";

type ChatFormState = {
  enabled: boolean;
  url: string;
  mcpHost: string;
  mcpPort: number;
  mcpUrl: string;
  skillsAll: boolean;
  selectedSkills: string[];
};

function formFromChat(chat: ChatConfig): ChatFormState {
  const harness = chat.harness;

  return {
    enabled: harness.enabled,
    url: harness.url,
    mcpHost: harness.mcp_host,
    mcpPort: harness.mcp_port,
    mcpUrl: harness.mcp_url,
    skillsAll: chat.skills.enabled.length === 0,
    selectedSkills: [...chat.skills.enabled],
  };
}

function errorDetail(error: unknown): string {
  return (
    (
      error as {
        response?: { data?: { message?: string; detail?: string } };
        message?: string;
      }
    )?.response?.data?.message ||
    (
      error as {
        response?: { data?: { message?: string; detail?: string } };
      }
    )?.response?.data?.detail ||
    (error as Error).message ||
    ""
  );
}

function urlIsValid(value: string): boolean {
  if (!value.trim()) {
    return false;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export default function ChatAgentSettingsView() {
  const { t } = useTranslation(["views/settings", "common"]);
  const { mutate: globalMutate } = useSWRConfig();
  const { data: config, mutate: mutateConfig } =
    useSWR<FrigateConfig>("config");
  const {
    data: status,
    error: statusError,
    isLoading: statusLoading,
    mutate: mutateStatus,
  } = useSWR<ChatHarnessStatus>("chat/harness/status", fetchChatHarnessStatus, {
    refreshInterval: 30000,
  });
  const {
    data: skills,
    error: skillsError,
    isLoading: skillsLoading,
    mutate: mutateSkills,
  } = useSWR<ChatSkillsResponse>("chat/skills", fetchChatSkills);

  const [form, setForm] = useState<ChatFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [probe, setProbe] = useState<ChatHarnessProbeResponse | null>(null);
  const [restartMessage, setRestartMessage] = useState<string | null>(null);

  const chat = config?.chat;

  useEffect(() => {
    if (!chat) {
      return;
    }

    setForm(formFromChat(chat));
  }, [chat]);

  const update = useCallback(
    <K extends keyof ChatFormState>(key: K, value: ChatFormState[K]) => {
      setForm((current) => (current ? { ...current, [key]: value } : current));
      setFieldErrors((current) => {
        if (!current[key]) {
          return current;
        }
        const next = { ...current };
        delete next[key];
        return next;
      });
    },
    [],
  );

  const validSkills = useMemo(() => skills?.skills ?? [], [skills]);
  const problems = skills?.problems ?? [];

  const missingEnabled = useMemo(() => {
    if (!form || form.skillsAll) {
      return [];
    }

    const known = new Set(validSkills.map((skill) => skill.name));
    return form.selectedSkills.filter((name) => !known.has(name));
  }, [form, validSkills]);

  const validate = useCallback((): boolean => {
    if (!form) return false;

    const errors: Record<string, string> = {};

    if (form.enabled && !urlIsValid(form.url)) {
      errors.url = t("chatAgent.errors.url");
    }

    if (form.mcpUrl.trim() && !urlIsValid(form.mcpUrl)) {
      errors.mcpUrl = t("chatAgent.errors.mcpUrl");
    }

    if (form.mcpPort < 1 || form.mcpPort > 65535) {
      errors.mcpPort = t("chatAgent.errors.mcpPort");
    }

    if (!form.skillsAll && form.selectedSkills.length === 0) {
      errors.skills = t("chatAgent.errors.skills");
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }, [form, t]);

  const save = useCallback(async () => {
    if (!form || saving || !validate()) {
      return;
    }

    setSaving(true);
    setFormError(null);
    setRestartMessage(null);

    try {
      const response = await axios.put("config/set", {
        requires_restart: 0,
        config_data: {
          chat: {
            harness: {
              enabled: form.enabled,
              url: form.url.trim(),
              mcp_host: form.mcpHost.trim(),
              mcp_port: form.mcpPort,
              mcp_url: form.mcpUrl.trim(),
            },
            skills: {
              enabled: form.skillsAll ? [] : form.selectedSkills,
            },
          },
        },
      });

      if (response.data?.restart_required) {
        setRestartMessage(
          response.data.restart_message || t("chatAgent.restartHint"),
        );
      }

      await Promise.all([
        mutateConfig(),
        mutateStatus(),
        mutateSkills(),
        globalMutate("config"),
      ]);

      toast.success(t("toast.save.success", { ns: "common" }), {
        position: "top-center",
      });
    } catch (error) {
      setFormError(errorDetail(error) || t("chatAgent.errors.saveFailed"));
    } finally {
      setSaving(false);
    }
  }, [
    form,
    globalMutate,
    mutateConfig,
    mutateSkills,
    mutateStatus,
    saving,
    t,
    validate,
  ]);

  const testConnection = useCallback(async () => {
    if (!form || testing) return;

    if (!urlIsValid(form.url)) {
      setFieldErrors((current) => ({
        ...current,
        url: t("chatAgent.errors.url"),
      }));
      return;
    }

    setTesting(true);
    setProbe(null);

    try {
      const result = await probeChatHarness({
        url: form.url.trim(),
        model: null,
        runtime: null,
      });
      setProbe(result);
    } catch (error) {
      setProbe({
        success: false,
        reachable: false,
        model: null,
        latency_ms: 0,
        error: errorDetail(error) || t("chatAgent.errors.probeFailed"),
      });
    } finally {
      setTesting(false);
    }
  }, [form, t, testing]);

  const toggleSkill = useCallback(
    (name: string, checked: boolean, allNames: string[]) => {
      setForm((current) => {
        if (!current) return current;
        // When "all" is enabled the individual boxes are checked but the
        // explicit selection is empty. Start from every installed skill so
        // unchecking one skill keeps the rest selected instead of clearing all.
        const selected = new Set(
          current.skillsAll ? allNames : current.selectedSkills,
        );

        if (checked) {
          selected.add(name);
        } else {
          selected.delete(name);
        }

        return {
          ...current,
          skillsAll: false,
          selectedSkills: [...selected],
        };
      });
      setFieldErrors((current) => {
        if (!current.skills) return current;
        const next = { ...current };
        delete next.skills;
        return next;
      });
    },
    [],
  );

  if (!form) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <ActivityIndicator className="size-4" />
        {t("chatAgent.loading")}
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-5xl space-y-6"
      data-testid="chat-agent-settings"
    >
      <div>
        <h2 className="text-lg font-medium">{t("chatAgent.title")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("chatAgent.description")}
        </p>
      </div>

      <section className="space-y-3 rounded-lg border border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">{t("chatAgent.status.title")}</h3>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => mutateStatus()}
            disabled={statusLoading}
            aria-label={t("chatAgent.status.refresh")}
          >
            <LuRefreshCw className="size-3.5" />
          </Button>
        </div>

        {statusError ? (
          <div className="flex items-start gap-2 text-sm text-danger">
            <LuTriangleAlert className="mt-0.5 size-4 shrink-0" />
            {t("chatAgent.status.loadError")}
          </div>
        ) : statusLoading && !status ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ActivityIndicator className="size-4" />
            {t("chatAgent.status.loading")}
          </div>
        ) : (
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <StatusRow label={t("chatAgent.status.enabled")}>
              <Badge variant={status?.enabled ? "default" : "secondary"}>
                {status?.enabled
                  ? t("chatAgent.status.on")
                  : t("chatAgent.status.off")}
              </Badge>
            </StatusRow>
            <StatusRow label={t("chatAgent.status.reachable")}>
              {status?.reachable === null ? (
                t("chatAgent.status.unknown")
              ) : (
                <Badge variant={status?.reachable ? "default" : "destructive"}>
                  {status?.reachable
                    ? t("chatAgent.status.online")
                    : t("chatAgent.status.offline")}
                </Badge>
              )}
            </StatusRow>
            <StatusRow label={t("chatAgent.status.modelProvider")}>
              {status?.model_provider || t("chatAgent.status.unknown")}
            </StatusRow>
            <StatusRow label={t("chatAgent.status.modelName")}>
              {status?.model_name || t("chatAgent.status.unknown")}
            </StatusRow>
            <StatusRow label={t("chatAgent.status.skillCount")}>
              {status?.skill_count ?? 0}
            </StatusRow>
            <StatusRow label={t("chatAgent.status.mcpUrl")}>
              <span className="break-all">{status?.mcp_url || "—"}</span>
            </StatusRow>
            {status?.last_error && (
              <div className="flex items-start gap-2 text-sm text-danger sm:col-span-2">
                <LuTriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span className="break-words">{status.last_error}</span>
              </div>
            )}
          </div>
        )}

        {!status?.model_provider && (
          <div className="rounded-md bg-secondary p-3 text-sm text-muted-foreground">
            {t("chatAgent.status.noModel")}
          </div>
        )}

        {!form.enabled && (
          <div className="rounded-md bg-secondary p-3 text-sm text-muted-foreground">
            {t("chatAgent.status.builtInHint")}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-lg border border-border p-4">
        <div>
          <h3 className="font-medium">{t("chatAgent.connection.title")}</h3>
          <p className="text-sm text-muted-foreground">
            {t("chatAgent.connection.description")}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <Label htmlFor="chat-enabled">
              {t("chatAgent.connection.enabled")}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t("chatAgent.connection.enabledHelp")}
            </p>
          </div>
          <Switch
            id="chat-enabled"
            checked={form.enabled}
            onCheckedChange={(checked) => update("enabled", checked)}
          />
        </div>

        <Field
          label={t("chatAgent.connection.url")}
          error={fieldErrors.url}
          help={t("chatAgent.connection.urlHelp")}
        >
          <Input
            value={form.url}
            onChange={(event) => update("url", event.target.value)}
            placeholder="http://chat-agent:8000"
          />
        </Field>

        <Field
          label={t("chatAgent.connection.mcpUrl")}
          error={fieldErrors.mcpUrl}
          help={t("chatAgent.connection.mcpUrlHelp")}
        >
          <Input
            value={form.mcpUrl}
            onChange={(event) => update("mcpUrl", event.target.value)}
            placeholder="http://127.0.0.1:5002/mcp"
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t("chatAgent.connection.mcpHost")}
            help={t("chatAgent.connection.mcpHostHelp")}
          >
            <Input
              value={form.mcpHost}
              onChange={(event) => update("mcpHost", event.target.value)}
            />
          </Field>
          <Field
            label={t("chatAgent.connection.mcpPort")}
            error={fieldErrors.mcpPort}
          >
            <Input
              type="number"
              min={1}
              max={65535}
              value={form.mcpPort}
              onChange={(event) =>
                update("mcpPort", Number(event.target.value))
              }
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={testConnection}
            disabled={testing}
          >
            {testing && <ActivityIndicator className="mr-2 size-4" />}
            {t("chatAgent.connection.test")}
          </Button>
          {probe && (
            <div
              className={cn(
                "flex items-start gap-2 text-sm",
                probe.success ? "text-success" : "text-danger",
              )}
              role="status"
            >
              {probe.success ? (
                <LuCheck className="mt-0.5 size-4 shrink-0" />
              ) : (
                <LuX className="mt-0.5 size-4 shrink-0" />
              )}
              <span>
                {probe.success
                  ? t("chatAgent.connection.testSuccess", {
                      model: probe.model || t("chatAgent.status.unknown"),
                      latency: Math.round(probe.latency_ms),
                    })
                  : probe.error || t("chatAgent.errors.probeFailed")}
              </span>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-4 rounded-lg border border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-medium">{t("chatAgent.skills.title")}</h3>
            <p className="text-sm text-muted-foreground">
              {t("chatAgent.skills.description")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => mutateSkills()}
            disabled={skillsLoading}
            aria-label={t("chatAgent.skills.refresh")}
          >
            <LuRefreshCw className="size-3.5" />
          </Button>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={form.skillsAll}
            onCheckedChange={(checked) => {
              update("skillsAll", checked === true);
              if (checked === true) {
                update("selectedSkills", []);
              }
            }}
          />
          {t("chatAgent.skills.all")}
        </label>

        {skillsError ? (
          <div className="text-sm text-danger">
            {t("chatAgent.skills.loadError")}
          </div>
        ) : skillsLoading && !skills ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ActivityIndicator className="size-4" />
            {t("chatAgent.skills.loading")}
          </div>
        ) : (
          <div className="space-y-2">
            {validSkills.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t("chatAgent.skills.empty")}
              </p>
            )}
            {validSkills.map((skill) => {
              const checked =
                form.skillsAll || form.selectedSkills.includes(skill.name);

              return (
                <label
                  key={skill.name}
                  className="flex items-start gap-2 rounded-md border border-border p-2 text-sm"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(value) =>
                      toggleSkill(
                        skill.name,
                        value === true,
                        validSkills.map((item) => item.name),
                      )
                    }
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{skill.name}</span>
                      <Badge variant="outline">
                        {t(`chatAgent.skills.source.${skill.source}`, {
                          defaultValue: skill.source,
                        })}
                      </Badge>
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {skill.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {problems.length > 0 && (
          <div className="space-y-1 rounded-md bg-secondary p-3 text-sm">
            <div className="font-medium">{t("chatAgent.skills.problems")}</div>
            {problems.map((problem) => (
              <div key={problem.name} className="text-xs text-danger">
                {problem.name}: {problem.reason}
              </div>
            ))}
          </div>
        )}

        {missingEnabled.length > 0 && (
          <div className="text-xs text-danger">
            {t("chatAgent.skills.missing", {
              skills: missingEnabled.join(", "),
            })}
          </div>
        )}
        {fieldErrors.skills && (
          <div className="text-xs text-danger">{fieldErrors.skills}</div>
        )}
      </section>

      {formError && (
        <div className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          <LuTriangleAlert className="mt-0.5 size-4 shrink-0" />
          {formError}
        </div>
      )}
      {restartMessage && (
        <div className="flex items-start gap-2 rounded-md border border-selected/40 bg-selected/10 p-3 text-sm">
          <LuTriangleAlert className="mt-0.5 size-4 shrink-0 text-selected" />
          {restartMessage}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setForm(chat ? formFromChat(chat) : null);
            setFormError(null);
            setFieldErrors({});
            setProbe(null);
            setRestartMessage(null);
            mutateConfig();
          }}
          disabled={saving}
        >
          {t("button.cancel", { ns: "common" })}
        </Button>
        <Button type="button" variant="select" onClick={save} disabled={saving}>
          {saving && <ActivityIndicator className="mr-2 size-4" />}
          {t("button.save", { ns: "common" })}
        </Button>
      </div>
    </div>
  );
}

function StatusRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </div>
  );
}

function Field({
  label,
  help,
  error,
  children,
}: {
  label: string;
  help?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
      {help && !error && (
        <p className="text-xs text-muted-foreground">{help}</p>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

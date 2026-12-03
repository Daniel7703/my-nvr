import { useCallback, useMemo, useState } from "react";
import axios from "axios";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { LuCrosshair, LuPencil, LuPlus, LuTrash2 } from "react-icons/lu";

import { useIsAdmin } from "@/hooks/use-is-admin";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FrigateConfig } from "@/types/frigateConfig";
import TargetDiagnosticsPanel from "@/components/trackedTargets/TargetDiagnosticsPanel";
import {
  TrackedTarget,
  TrackedTargetHit,
  TrackedTargetKind,
  TrackedTargetMatchMode,
} from "@/types/trackedTarget";

type FormState = {
  id?: string;
  name: string;
  kind: TrackedTargetKind;
  enabled: boolean;
  cameras: string[];
  face_name: string;
  plate_pattern: string;
  match_mode: TrackedTargetMatchMode;
  match_distance: string;
  cooldown: string;
  notify: boolean;
  notes: string;
};

const EMPTY_FORM: FormState = {
  name: "",
  kind: "face",
  enabled: true,
  cameras: [],
  face_name: "",
  plate_pattern: "",
  match_mode: "exact",
  match_distance: "",
  cooldown: "60",
  notify: true,
  notes: "",
};

const inputClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function formatTime(timestamp?: number) {
  if (!timestamp) {
    return "-";
  }

  return new Date(timestamp * 1000).toLocaleString();
}

export default function TrackedTargets() {
  const { t } = useTranslation(["views/trackedTargets"]);
  const isAdmin = useIsAdmin();
  const { data: config } = useSWR<FrigateConfig>("config");
  const {
    data: targets,
    isLoading: targetsLoading,
    error: targetsError,
    mutate: mutateTargets,
  } = useSWR<TrackedTarget[]>("tracked_targets");
  const { data: hitsData, mutate: mutateHits } = useSWR<{
    hits: TrackedTargetHit[];
    total: number;
  }>("tracked_targets/hits?limit=100");

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<"all" | TrackedTargetKind>(
    "all",
  );

  const cameras = useMemo(
    () => Object.keys(config?.cameras ?? {}).sort(),
    [config],
  );

  const lastHitByTarget = useMemo(() => {
    const result: Record<string, number> = {};

    for (const hit of hitsData?.hits ?? []) {
      result[hit.target_id] = Math.max(
        result[hit.target_id] ?? 0,
        hit.timestamp,
      );
    }

    return result;
  }, [hitsData]);

  const targetNameById = useMemo(() => {
    const result: Record<string, string> = {};

    for (const target of targets ?? []) {
      result[target.id] = target.name;
    }

    return result;
  }, [targets]);

  const visibleTargets = useMemo(() => {
    if (kindFilter === "all") {
      return targets ?? [];
    }

    return (targets ?? []).filter((target) => target.kind === kindFilter);
  }, [targets, kindFilter]);

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
    setError(null);
    setDialogOpen(true);
  }, []);

  const openEdit = useCallback((target: TrackedTarget) => {
    setForm({
      id: target.id,
      name: target.name,
      kind: target.kind,
      enabled: target.enabled,
      cameras: target.cameras ?? [],
      face_name: target.face_name ?? "",
      plate_pattern: target.plate_pattern ?? "",
      match_mode: target.match_mode,
      match_distance:
        target.match_distance == null ? "" : String(target.match_distance),
      cooldown: String(target.cooldown),
      notify: target.notify,
      notes: target.notes ?? "",
    });
    setError(null);
    setDialogOpen(true);
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([mutateTargets(), mutateHits()]);
  }, [mutateTargets, mutateHits]);

  const handleSave = useCallback(async () => {
    if (!form.name.trim()) {
      setError(t("capture.name_required"));
      return;
    }

    if (form.kind === "face" && !form.face_name.trim()) {
      setError(t("capture.name_required"));
      return;
    }

    if (form.kind === "plate" && !form.plate_pattern.trim()) {
      setError(t("capture.plate_required"));
      return;
    }

    setSaving(true);
    setError(null);

    const cameraScope = form.cameras;

    try {
      if (form.id) {
        await axios.put(`tracked_targets/${form.id}`, {
          name: form.name.trim(),
          enabled: form.enabled,
          cameras: cameraScope,
          plate_pattern:
            form.kind === "plate"
              ? form.plate_pattern.trim().toUpperCase()
              : undefined,
          match_mode: form.match_mode,
          match_distance:
            form.kind === "plate" &&
            form.match_mode === "fuzzy" &&
            form.match_distance !== ""
              ? Number(form.match_distance)
              : undefined,
          cooldown: Number(form.cooldown) || 0,
          notify: form.notify,
          notes: form.notes,
        });
      } else {
        await axios.post("tracked_targets", {
          name: form.name.trim(),
          kind: form.kind,
          enabled: form.enabled,
          cameras: cameraScope,
          face_name: form.kind === "face" ? form.face_name.trim() : undefined,
          plate_pattern:
            form.kind === "plate"
              ? form.plate_pattern.trim().toUpperCase()
              : undefined,
          match_mode: form.match_mode,
          match_distance:
            form.kind === "plate" &&
            form.match_mode === "fuzzy" &&
            form.match_distance !== ""
              ? Number(form.match_distance)
              : undefined,
          cooldown: Number(form.cooldown) || 0,
          notify: form.notify,
          notes: form.notes,
        });
      }

      setDialogOpen(false);
      await refresh();
    } catch (err) {
      const message =
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : t("capture.error_generic");
      setError(message);
    } finally {
      setSaving(false);
    }
  }, [form, refresh, t]);

  const handleToggle = useCallback(
    async (target: TrackedTarget) => {
      try {
        await axios.put(`tracked_targets/${target.id}`, {
          enabled: !target.enabled,
        });
        await refresh();
      } catch {
        setError(t("page.error_save"));
      }
    },
    [refresh, t],
  );

  const handleDelete = useCallback(
    async (target: TrackedTarget) => {
      if (!window.confirm(t("page.delete_confirm"))) {
        return;
      }

      try {
        await axios.delete(`tracked_targets/${target.id}`);
        await refresh();
      } catch {
        setError(t("page.error_delete"));
      }
    },
    [refresh, t],
  );

  const toggleCamera = useCallback((camera: string) => {
    setForm((current) => ({
      ...current,
      cameras: current.cameras.includes(camera)
        ? current.cameras.filter((item) => item !== camera)
        : [...current.cameras, camera],
    }));
  }, []);

  return (
    <div className="flex size-full flex-col gap-4 overflow-auto p-2 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <LuCrosshair className="size-6" />
            {t("page.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("page.description")}
          </p>
        </div>
        {isAdmin && (
          <Button onClick={openCreate}>
            <LuPlus className="mr-2 size-4" />
            {t("page.add")}
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-500 p-2 text-sm text-red-500">
          {error}
        </div>
      )}

      {targetsError && (
        <div className="text-sm text-red-500">{t("page.error_load")}</div>
      )}

      {config && <TargetDiagnosticsPanel config={config} isAdmin={isAdmin} />}

      <div className="flex items-center gap-2">
        <label className="text-sm" htmlFor="kind-filter">
          {t("page.kind")}
        </label>
        <select
          id="kind-filter"
          className={inputClass + " max-w-48"}
          value={kindFilter}
          onChange={(event) =>
            setKindFilter(event.target.value as "all" | TrackedTargetKind)
          }
        >
          <option value="all">{t("page.all_kinds")}</option>
          <option value="face">{t("page.face")}</option>
          <option value="plate">{t("page.plate")}</option>
        </select>
      </div>

      {targetsLoading ? (
        <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {t("page.loading")}
        </div>
      ) : visibleTargets.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="font-medium">{t("page.empty")}</p>
          <p className="text-sm text-muted-foreground">
            {t("page.empty_desc")}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="p-2">{t("page.name")}</th>
                <th className="p-2">{t("page.kind")}</th>
                <th className="p-2">{t("page.status")}</th>
                <th className="p-2">{t("page.cameras")}</th>
                <th className="p-2">{t("page.last_hit")}</th>
                {isAdmin && <th className="p-2" />}
              </tr>
            </thead>
            <tbody>
              {visibleTargets.map((target) => (
                <tr key={target.id} className="border-t">
                  <td className="p-2 font-medium">{target.name}</td>
                  <td className="p-2">
                    {target.kind === "face" ? t("page.face") : t("page.plate")}
                  </td>
                  <td className="p-2">
                    <button
                      type="button"
                      disabled={!isAdmin}
                      className={
                        target.enabled
                          ? "rounded bg-green-500/20 px-2 py-0.5 text-green-600"
                          : "rounded bg-muted px-2 py-0.5 text-muted-foreground"
                      }
                      onClick={() => handleToggle(target)}
                    >
                      {target.enabled ? t("page.enabled") : t("page.disabled")}
                    </button>
                  </td>
                  <td className="p-2">
                    {target.cameras.length === 0
                      ? t("page.all_cameras")
                      : target.cameras.join(", ")}
                  </td>
                  <td className="p-2">
                    {formatTime(lastHitByTarget[target.id])}
                  </td>
                  {isAdmin && (
                    <td className="flex gap-1 p-2">
                      <button
                        type="button"
                        aria-label={t("page.edit")}
                        onClick={() => openEdit(target)}
                      >
                        <LuPencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("page.delete")}
                        onClick={() => handleDelete(target)}
                      >
                        <LuTrash2 className="size-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2">
        <h2 className="mb-2 text-lg font-semibold">{t("page.hits")}</h2>
        {(hitsData?.hits?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">{t("page.no_hits")}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="p-2">{t("page.time")}</th>
                  <th className="p-2">{t("page.name")}</th>
                  <th className="p-2">{t("page.camera")}</th>
                  <th className="p-2">{t("page.value")}</th>
                  <th className="p-2">{t("page.score")}</th>
                </tr>
              </thead>
              <tbody>
                {hitsData?.hits?.map((hit) => (
                  <tr key={hit.id} className="border-t">
                    <td className="p-2">{formatTime(hit.timestamp)}</td>
                    <td className="p-2">
                      {targetNameById[hit.target_id] ?? hit.target_id}
                    </td>
                    <td className="p-2">{hit.camera}</td>
                    <td className="p-2">{hit.value}</td>
                    <td className="p-2">
                      {hit.score == null ? "-" : hit.score.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {form.id ? t("page.edit") : t("page.add")}
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("page.name")}
              <input
                className={inputClass}
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </label>

            <label className="flex flex-col gap-1 text-sm">
              {t("page.kind")}
              <select
                className={inputClass}
                value={form.kind}
                disabled={!!form.id}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    kind: event.target.value as TrackedTargetKind,
                  }))
                }
              >
                <option value="face">{t("page.face")}</option>
                <option value="plate">{t("page.plate")}</option>
              </select>
            </label>

            {form.kind === "face" ? (
              <label className="flex flex-col gap-1 text-sm">
                {t("capture.face_name")}
                <input
                  className={inputClass}
                  value={form.face_name}
                  disabled={!!form.id}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      face_name: event.target.value,
                    }))
                  }
                />
              </label>
            ) : (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  {t("capture.plate_pattern")}
                  <input
                    className={inputClass}
                    value={form.plate_pattern}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        plate_pattern: event.target.value,
                      }))
                    }
                  />
                </label>
                <div className="flex gap-2">
                  <label className="flex flex-1 flex-col gap-1 text-sm">
                    {t("capture.match_mode")}
                    <select
                      className={inputClass}
                      value={form.match_mode}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          match_mode: event.target
                            .value as TrackedTargetMatchMode,
                        }))
                      }
                    >
                      <option value="exact">{t("capture.exact")}</option>
                      <option value="fuzzy">{t("capture.fuzzy")}</option>
                    </select>
                  </label>
                  {form.match_mode === "fuzzy" && (
                    <label className="flex flex-1 flex-col gap-1 text-sm">
                      {t("capture.match_distance")}
                      <input
                        type="number"
                        min={0}
                        max={10}
                        className={inputClass}
                        value={form.match_distance}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            match_distance: event.target.value,
                          }))
                        }
                      />
                    </label>
                  )}
                </div>
              </>
            )}

            <div className="flex flex-col gap-1 text-sm">
              {t("page.cameras")}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.cameras.length === 0}
                  onChange={() =>
                    setForm((current) => ({ ...current, cameras: [] }))
                  }
                />
                {t("page.all_cameras")}
              </label>
              {cameras.map((camera) => (
                <label key={camera} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.cameras.includes(camera)}
                    onChange={() => toggleCamera(camera)}
                  />
                  {camera}
                </label>
              ))}
            </div>

            <label className="flex flex-col gap-1 text-sm">
              {t("capture.cooldown")}
              <input
                type="number"
                min={0}
                className={inputClass}
                value={form.cooldown}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    cooldown: event.target.value,
                  }))
                }
              />
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.notify}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    notify: event.target.checked,
                  }))
                }
              />
              {t("capture.notify")}
            </label>

            <label className="flex flex-col gap-1 text-sm">
              {t("capture.notes")}
              <textarea
                className={inputClass}
                rows={3}
                value={form.notes}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))
                }
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border px-3 py-2 text-sm"
                onClick={() => setDialogOpen(false)}
              >
                {t("page.cancel")}
              </button>
              <Button onClick={handleSave} disabled={saving}>
                {saving ? t("page.saving") : t("page.save")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

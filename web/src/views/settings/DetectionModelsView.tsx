import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import { toast } from "sonner";
import useSWR from "swr";
import { LuArrowRight, LuPlus, LuRefreshCw } from "react-icons/lu";
import { useLocation } from "react-router-dom";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import RestartDialog from "@/components/overlay/dialog/RestartDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Heading from "@/components/ui/heading";
import {
  getDetectionModelError,
  listDetectionModels,
  startDetectionModel,
  stopDetectionModel,
  validateDetectionModel,
} from "@/api/detectionModels";
import { useRestart } from "@/api/ws";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { resolveCameraName } from "@/hooks/use-camera-friendly-name";
import type { DetectionModelAsset } from "@/types/detectionModels";
import type { FrigateConfig } from "@/types/frigateConfig";
import type { FrigateStats } from "@/types/stats";
import { isReplayCamera } from "@/utils/cameraUtil";
import { DEFAULT_SCENE, getSceneLabel } from "@/utils/modelUtil";
import {
  SingleSectionPage,
  type SettingsPageProps,
} from "@/views/settings/SingleSectionPage";
import AddModelDialog from "./detection-models/AddModelDialog";
import CameraAssignmentCard from "./detection-models/CameraAssignmentCard";
import DeleteModelDialog from "./detection-models/DeleteModelDialog";
import GlobalDefaultCard from "./detection-models/GlobalDefaultCard";
import ImportModelDialog from "./detection-models/ImportModelDialog";
import ModelCatalogTable from "./detection-models/ModelCatalogTable";
import { StopModelDialog } from "./detection-models/StopModelDialog";
import {
  buildCatalogRows,
  getAssetUsage,
  getDefaultModel,
  getRuntimeModels,
  modelsToConfigPayload,
  payloadToRuntimeModel,
  type DetectionModelConfigPayload,
  type RuntimeDetectionModel,
} from "./detection-models/utils";

type TabValue = "manage" | "advanced";

type DetectionModelsLocationState = {
  detectionModelsTab?: TabValue;
};

type SaveChange = {
  camera: string;
  from: string;
  to: string;
};

export default function DetectionModelsView(props: SettingsPageProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const isAdmin = useIsAdmin();
  const { send: sendRestart } = useRestart();
  const location = useLocation();

  const [tab, setTab] = useState<TabValue>(() => {
    const state = location.state as DetectionModelsLocationState | null;
    return state?.detectionModelsTab ?? "manage";
  });
  const [pendingScenes, setPendingScenes] = useState<Record<string, string>>(
    {},
  );
  const [baselineScenes, setBaselineScenes] = useState<Record<string, string>>(
    {},
  );
  const [selectedCameras, setSelectedCameras] = useState<Set<string>>(
    new Set(),
  );
  const [modelsOverride, setModelsOverride] = useState<
    RuntimeDetectionModel[] | undefined
  >();
  const [awaitingRestart, setAwaitingRestart] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [defaultTarget, setDefaultTarget] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [addAsset, setAddAsset] = useState<DetectionModelAsset | null>(null);
  const [deleteAsset, setDeleteAsset] = useState<DetectionModelAsset | null>(
    null,
  );
  const [validatingId, setValidatingId] = useState<string>();
  const [restartDialogOpen, setRestartDialogOpen] = useState(false);
  const [stopTarget, setStopTarget] = useState<{
    scene: string;
    cameras: string[];
  } | null>(null);
  const [lifecycleBusyScene, setLifecycleBusyScene] = useState<string>();
  const lastSceneSignature = useRef("");

  const {
    data: config,
    error: configError,
    mutate: mutateConfig,
  } = useSWR<FrigateConfig>("config");
  const { data: stats, mutate: mutateStats } = useSWR<FrigateStats>("stats", {
    refreshInterval: (latest) =>
      Object.values(latest?.detectors ?? {}).some(
        (detector) =>
          detector.state === "starting" || detector.state === "stopping",
      )
        ? 2000
        : 0,
  });
  const {
    data: assets,
    error: assetsError,
    mutate: mutateAssets,
  } = useSWR<DetectionModelAsset[]>("models", listDetectionModels, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  useEffect(() => {
    document.title = t("documentTitle.detectorsAndModel");
  }, [t]);

  const effectiveConfig = useMemo<FrigateConfig | undefined>(() => {
    if (!config) {
      return undefined;
    }

    if (!modelsOverride) {
      return config;
    }

    return { ...config, models: modelsOverride };
  }, [config, modelsOverride]);

  const cameraScenes = useMemo(() => {
    const scenes: Record<string, string> = {};

    Object.entries(config?.cameras ?? {}).forEach(([name, camera]) => {
      if (isReplayCamera(name)) {
        return;
      }

      scenes[name] = camera.detect?.scene ?? DEFAULT_SCENE;
    });

    return scenes;
  }, [config]);

  const sceneSignature = useMemo(
    () => JSON.stringify(cameraScenes),
    [cameraScenes],
  );

  useEffect(() => {
    if (awaitingRestart || !config) {
      return;
    }

    if (lastSceneSignature.current === sceneSignature) {
      return;
    }

    lastSceneSignature.current = sceneSignature;
    setPendingScenes(cameraScenes);
    setBaselineScenes(cameraScenes);
  }, [awaitingRestart, cameraScenes, config, sceneSignature]);

  useEffect(() => {
    if (!awaitingRestart) {
      setModelsOverride(undefined);
    }
  }, [awaitingRestart, sceneSignature]);

  const models = useMemo(
    () => getRuntimeModels(effectiveConfig),
    [effectiveConfig],
  );

  const catalogRows = useMemo(
    () => buildCatalogRows(effectiveConfig, assets, stats),
    [assets, effectiveConfig, stats],
  );

  const dirtyCameras = useMemo(() => {
    return Object.keys(cameraScenes).filter((name) => {
      const pending = pendingScenes[name] ?? cameraScenes[name] ?? "";
      const saved = baselineScenes[name] ?? cameraScenes[name] ?? "";
      return pending !== saved;
    });
  }, [baselineScenes, cameraScenes, pendingScenes]);

  const invalidCameras = useMemo(
    () =>
      Object.keys(cameraScenes).filter((name) => {
        const pending = pendingScenes[name] ?? DEFAULT_SCENE;
        return (
          pending !== DEFAULT_SCENE &&
          !models.some((model) => model.scene === pending)
        );
      }),
    [cameraScenes, models, pendingScenes],
  );

  const saveChanges = useMemo<SaveChange[]>(
    () =>
      dirtyCameras.map((camera) => ({
        camera,
        from: baselineScenes[camera] ?? cameraScenes[camera] ?? DEFAULT_SCENE,
        to: pendingScenes[camera] ?? cameraScenes[camera] ?? DEFAULT_SCENE,
      })),
    [baselineScenes, cameraScenes, dirtyCameras, pendingScenes],
  );

  const handleRequestSetDefault = useCallback(
    (scene: string) => {
      if (dirtyCameras.length > 0) {
        toast.warning(t("detectionModels.manage.default.unsavedAssignments"), {
          position: "top-center",
        });
        return;
      }

      setDefaultTarget(scene);
    },
    [dirtyCameras.length, t],
  );

  const handleStart = useCallback(
    async (scene: string) => {
      setLifecycleBusyScene(scene);

      try {
        const result = await startDetectionModel(scene);

        if (result.state === "error") {
          toast.error(t("detectionModels.manage.lifecycle.startFailed"), {
            position: "top-center",
          });
        } else {
          toast.success(t("detectionModels.manage.lifecycle.startRequested"), {
            position: "top-center",
          });
        }
      } catch (error) {
        toast.error(
          getDetectionModelError(error).message ??
            t("detectionModels.manage.lifecycle.startFailed"),
          { position: "top-center" },
        );
      } finally {
        setLifecycleBusyScene(undefined);
        void mutateStats();
      }
    },
    [mutateStats, t],
  );

  const handleStop = useCallback(
    (scene: string) => {
      const row = catalogRows.find(
        (candidate) => candidate.configured && candidate.scene === scene,
      );

      setStopTarget({
        scene,
        cameras: (row?.cameras ?? []).map((camera) =>
          resolveCameraName(effectiveConfig, camera),
        ),
      });
    },
    [catalogRows, effectiveConfig],
  );

  const handleConfirmStop = useCallback(
    async (scene: string) => {
      setLifecycleBusyScene(scene);

      try {
        await stopDetectionModel(scene);
        toast.success(t("detectionModels.manage.lifecycle.stopSuccess"), {
          position: "top-center",
        });
        return true;
      } catch (error) {
        toast.error(
          getDetectionModelError(error).message ??
            t("detectionModels.manage.lifecycle.stopFailed"),
          { position: "top-center" },
        );
        return false;
      } finally {
        setLifecycleBusyScene(undefined);
        void mutateStats();
      }
    },
    [mutateStats, t],
  );

  const handleSetDefault = useCallback(async () => {
    if (!defaultTarget || !effectiveConfig) {
      return;
    }

    const currentModels = getRuntimeModels(effectiveConfig);
    const oldDefault = getDefaultModel(effectiveConfig);

    if (!oldDefault || defaultTarget === oldDefault.scene) {
      setDefaultTarget(null);
      return;
    }

    setSaving(true);

    try {
      const targetScene = defaultTarget;

      const updatedModels = currentModels.map((model) => {
        if (model.scene === targetScene) {
          return { ...model, scene: DEFAULT_SCENE };
        }

        if (model.scene === oldDefault.scene) {
          return { ...model, scene: targetScene };
        }

        return model;
      });

      const cameraUpdates: Record<string, { detect: { scene: string } }> = {};
      Object.entries(cameraScenes).forEach(([name, scene]) => {
        if (scene === targetScene) {
          cameraUpdates[name] = { detect: { scene: DEFAULT_SCENE } };
        }
      });

      await axios.put("config/set", {
        config_data: {
          models: modelsToConfigPayload(updatedModels),
          ...(Object.keys(cameraUpdates).length > 0
            ? { cameras: cameraUpdates }
            : {}),
        },
        requires_restart: 1,
      });

      const nextScenes = { ...pendingScenes };
      Object.keys(cameraUpdates).forEach((name) => {
        nextScenes[name] = DEFAULT_SCENE;
      });

      setModelsOverride(updatedModels);
      setPendingScenes(nextScenes);
      setBaselineScenes(nextScenes);
      setAwaitingRestart(true);
      setDefaultTarget(null);
      toast.success(t("detectionModels.manage.default.saved"), {
        position: "top-center",
      });
      setRestartDialogOpen(true);
      void mutateConfig();
    } catch (error) {
      const details = getDetectionModelError(error);
      toast.error(
        details.message ?? t("detectionModels.manage.default.failed"),
        { position: "top-center" },
      );
    } finally {
      setSaving(false);
    }
  }, [
    cameraScenes,
    defaultTarget,
    effectiveConfig,
    mutateConfig,
    pendingScenes,
    t,
  ]);

  const handleSaveAssignments = useCallback(async () => {
    if (saveChanges.length === 0) {
      setShowSaveConfirm(false);
      return;
    }

    setSaving(true);
    setSaveError(null);

    try {
      const cameraUpdates: Record<string, { detect: { scene: string } }> = {};
      saveChanges.forEach(({ camera, to }) => {
        cameraUpdates[camera] = { detect: { scene: to || DEFAULT_SCENE } };
      });

      await axios.put("config/set", {
        config_data: { cameras: cameraUpdates },
        requires_restart: 1,
      });

      setBaselineScenes((current) => ({ ...current, ...pendingScenes }));
      setAwaitingRestart(true);
      setShowSaveConfirm(false);
      toast.success(
        t("detectionModels.manage.assignments.saved", {
          count: saveChanges.length,
        }),
        { position: "top-center" },
      );
      setRestartDialogOpen(true);
      void mutateConfig();
    } catch (error) {
      const details = getDetectionModelError(error);
      setSaveError(
        details.message ?? t("detectionModels.manage.assignments.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  }, [mutateConfig, pendingScenes, saveChanges, t]);

  const handleValidate = useCallback(
    async (asset: DetectionModelAsset) => {
      setValidatingId(asset.model_id);

      try {
        const { validation } = await validateDetectionModel(asset.model_id);
        await mutateAssets();

        if (!validation) {
          toast.success(
            t("detectionModels.manage.catalog.validatedNoDetails", {
              model: asset.original_filename ?? asset.model_id,
            }),
            { position: "top-center" },
          );
          return;
        }

        toast.success(
          t("detectionModels.manage.catalog.validated", {
            model: asset.original_filename ?? asset.model_id,
            format: validation.format ?? "-",
            input: validation.input_shape?.join(" x ") ?? "-",
          }),
          {
            position: "top-center",
            description: t("detectionModels.manage.catalog.validatedDetails", {
              classes: validation.class_count ?? "-",
              modelType: validation.model_type ?? "-",
            }),
          },
        );
      } catch (error) {
        const details = getDetectionModelError(error);
        toast.error(
          details.message ?? t("detectionModels.manage.catalog.validateFailed"),
          { position: "top-center" },
        );
      } finally {
        setValidatingId(undefined);
      }
    },
    [mutateAssets, t],
  );

  const handleDeleted = useCallback(
    async (asset: DetectionModelAsset) => {
      setDeleteAsset(null);
      await mutateAssets();
      void mutateConfig();
      toast.success(
        t("detectionModels.manage.delete.deleted", {
          model: asset.original_filename ?? asset.model_id,
        }),
        { position: "top-center" },
      );
    },
    [mutateAssets, mutateConfig, t],
  );

  const handleAddSaved = useCallback(
    (model: DetectionModelConfigPayload) => {
      setModelsOverride((current) => [
        ...(current ?? models),
        payloadToRuntimeModel(model),
      ]);
      setAwaitingRestart(true);
      setAddAsset(null);
      void mutateAssets();
      void mutateConfig();
      setRestartDialogOpen(true);
    },
    [models, mutateAssets, mutateConfig],
  );

  if (configError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("detectionModels.manage.configErrorTitle")}</AlertTitle>
        <AlertDescription>
          {t("detectionModels.manage.configErrorDescription")}
        </AlertDescription>
      </Alert>
    );
  }

  if (!config || !effectiveConfig) {
    return <ActivityIndicator />;
  }

  const deleteTarget = deleteAsset
    ? (() => {
        const usage = getAssetUsage(effectiveConfig, deleteAsset);

        return {
          ...deleteAsset,
          configured: usage.scenes.length > 0,
          configured_scenes: usage.scenes,
          referenced_by: usage.cameras,
        };
      })()
    : null;

  return (
    <div className="flex size-full flex-col md:pr-2">
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as TabValue)}
        className="flex size-full flex-col"
      >
        <div className="flex flex-col gap-4 pt-2">
          <div className="flex flex-col gap-0">
            <Heading as="h4" className="mb-2">
              {t("detectionModels.title")}
            </Heading>
            <p className="text-sm text-muted-foreground">
              {t("detectionModels.description")}
            </p>
          </div>
          <TabsList className="w-fit">
            <TabsTrigger value="manage">
              {t("detectionModels.manage.tabs.manage")}
            </TabsTrigger>
            <TabsTrigger value="advanced">
              {t("detectionModels.manage.tabs.advanced")}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="manage"
          forceMount
          className="mt-4 space-y-4 data-[state=inactive]:hidden"
        >
          {!isAdmin ? (
            <Alert>
              <AlertTitle>
                {t("detectionModels.manage.readOnlyTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("detectionModels.manage.readOnlyDescription")}
              </AlertDescription>
            </Alert>
          ) : null}

          {assetsError ? (
            <Alert>
              <AlertTitle>
                {t("detectionModels.manage.libraryUnavailableTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("detectionModels.manage.libraryUnavailableDescription")}
              </AlertDescription>
            </Alert>
          ) : null}

          {awaitingRestart ? (
            <Alert>
              <AlertTitle>
                {t("detectionModels.manage.restart.title")}
              </AlertTitle>
              <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span>{t("detectionModels.manage.restart.description")}</span>
                <Button
                  type="button"
                  size="sm"
                  className="w-fit gap-2"
                  onClick={() => setRestartDialogOpen(true)}
                >
                  {t("detectionModels.manage.restart.action")}
                  <LuArrowRight className="size-4" />
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {saveError ? (
            <Alert variant="destructive">
              <AlertTitle>
                {t("detectionModels.manage.assignments.saveFailedTitle")}
              </AlertTitle>
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium">
                {t("detectionModels.manage.catalog.title")}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("detectionModels.manage.catalog.description")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isAdmin ? (
                <Button
                  type="button"
                  className="gap-2"
                  onClick={() => setImportOpen(true)}
                >
                  <LuPlus className="size-4" />
                  {t("detectionModels.manage.importModel")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                onClick={() => setTab("advanced")}
              >
                {t("detectionModels.manage.openAdvanced")}
                <LuArrowRight className="size-4" />
              </Button>
            </div>
          </div>

          <ModelCatalogTable
            config={effectiveConfig}
            rows={catalogRows}
            isAdmin={isAdmin}
            validatingId={validatingId}
            onImport={() => setImportOpen(true)}
            onOpenAdvanced={() => setTab("advanced")}
            onAdd={setAddAsset}
            onDelete={setDeleteAsset}
            onValidate={handleValidate}
            onSetDefault={handleRequestSetDefault}
            lifecycleBusyScene={lifecycleBusyScene}
            onStart={handleStart}
            onStop={handleStop}
          />

          <GlobalDefaultCard
            config={effectiveConfig}
            readOnly={!isAdmin}
            onSetDefault={handleRequestSetDefault}
          />

          <CameraAssignmentCard
            config={effectiveConfig}
            pendingScenes={pendingScenes}
            selectedCameras={selectedCameras}
            dirtyCameras={dirtyCameras}
            invalidCameras={invalidCameras}
            saving={saving}
            readOnly={!isAdmin}
            onPendingSceneChange={(camera, scene) => {
              setPendingScenes((current) => ({ ...current, [camera]: scene }));
            }}
            onSelectionChange={(camera, selected) => {
              setSelectedCameras((current) => {
                const next = new Set(current);
                if (selected) {
                  next.add(camera);
                } else {
                  next.delete(camera);
                }
                return next;
              });
            }}
            onSelectAll={(selected) => {
              setSelectedCameras(
                selected
                  ? new Set(
                      Object.keys(config.cameras).filter(
                        (name) => !isReplayCamera(name),
                      ),
                    )
                  : new Set(),
              );
            }}
            onBatchApply={(scene) => {
              setPendingScenes((current) => {
                const next = { ...current };
                selectedCameras.forEach((camera) => {
                  next[camera] = scene;
                });
                return next;
              });
              setSelectedCameras(new Set());
            }}
            onReset={() => {
              setPendingScenes({ ...baselineScenes });
              setSaveError(null);
            }}
            onSave={() => setShowSaveConfirm(true)}
          />
        </TabsContent>

        <TabsContent
          value="advanced"
          forceMount
          className="mt-4 data-[state=inactive]:hidden"
        >
          <SingleSectionPage sectionKey="models" level="global" {...props} />
        </TabsContent>
      </Tabs>

      <ImportModelDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void mutateAssets();
        }}
      />

      <AddModelDialog
        open={addAsset !== null}
        asset={addAsset}
        config={effectiveConfig}
        onClose={() => setAddAsset(null)}
        onSaved={handleAddSaved}
      />

      <DeleteModelDialog
        open={deleteTarget !== null}
        asset={deleteTarget}
        onClose={() => setDeleteAsset(null)}
        onDeleted={handleDeleted}
      />
      <StopModelDialog
        open={stopTarget !== null}
        scene={stopTarget?.scene ?? null}
        cameras={stopTarget?.cameras ?? []}
        onClose={() => setStopTarget(null)}
        onConfirm={handleConfirmStop}
      />

      <AlertDialog
        open={showSaveConfirm}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setShowSaveConfirm(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("detectionModels.manage.assignments.confirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("detectionModels.manage.assignments.confirmDescription", {
                count: saveChanges.length,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="scrollbar-container max-h-64 space-y-2 overflow-y-auto">
            {saveChanges.map(({ camera, from, to }) => (
              <div
                key={camera}
                className="flex flex-col gap-1 rounded-md border p-2 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="font-medium">
                  {resolveCameraName(config, camera)}
                </span>
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span>{getSceneLabel(t, from)}</span>
                  <LuArrowRight className="size-3" />
                  <span className="text-foreground">
                    {to
                      ? getSceneLabel(t, to)
                      : t("detectionModels.scenes.default")}
                  </span>
                </span>
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              {t("button.cancel", { ns: "common" })}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={(event) => {
                event.preventDefault();
                void handleSaveAssignments();
              }}
            >
              {saving
                ? t("detectionModels.manage.assignments.saving")
                : t("detectionModels.manage.assignments.confirmSave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={defaultTarget !== null}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setDefaultTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("detectionModels.manage.default.confirmTitle", {
                scene: defaultTarget ? getSceneLabel(t, defaultTarget) : "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("detectionModels.manage.default.confirmDescription", {
                scene: defaultTarget ? getSceneLabel(t, defaultTarget) : "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              {t("button.cancel", { ns: "common" })}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={saving || !isAdmin}
              onClick={(event) => {
                event.preventDefault();
                void handleSetDefault();
              }}
            >
              {saving
                ? t("detectionModels.manage.default.saving")
                : t("detectionModels.manage.default.setDefault")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RestartDialog
        isOpen={restartDialogOpen}
        onClose={() => setRestartDialogOpen(false)}
        onRestart={() => sendRestart("restart")}
      />

      {validatingId ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LuRefreshCw className="size-4 animate-spin" />
          {t("detectionModels.manage.catalog.validating")}
        </div>
      ) : null}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import { toast } from "sonner";
import { mutate } from "swr";
import { HardwarePicker } from "@/components/config-form/theme/fields/HardwarePicker";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDetectionModelError } from "@/api/detectionModels";
import type { DetectionModelAsset } from "@/types/detectionModels";
import type { FrigateConfig } from "@/types/frigateConfig";
import { getSceneLabel } from "@/utils/modelUtil";
import {
  assetInputSize,
  buildModelFromAsset,
  formatBytes,
  getRuntimeModels,
  modelsToConfigPayload,
  sceneFromFilename,
  type DetectionModelConfigPayload,
} from "./utils";

type AddModelDialogProps = {
  open: boolean;
  asset: DetectionModelAsset | null;
  config: FrigateConfig;
  onClose: () => void;
  onSaved: (model: DetectionModelConfigPayload) => void;
};

const SCENE_PATTERN = /^[A-Za-z0-9_-]+$/;

function uniqueScene(base: string, usedScenes: Set<string>): string {
  if (!usedScenes.has(base)) {
    return base;
  }

  let suffix = 2;
  while (usedScenes.has(`${base}-${suffix}`)) {
    suffix += 1;
  }

  return `${base}-${suffix}`;
}

export default function AddModelDialog({
  open,
  asset,
  config,
  onClose,
  onSaved,
}: AddModelDialogProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const models = getRuntimeModels(config);
  const [scene, setScene] = useState("");
  const [devices, setDevices] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usedScenes = useMemo(
    () => new Set(models.map((model) => model.scene)),
    [models],
  );

  useEffect(() => {
    if (!open || !asset) {
      return;
    }

    const base = sceneFromFilename(asset.original_filename, "imported-model");
    setScene(uniqueScene(base, usedScenes));
    setDevices([]);
    setSaving(false);
    setError(null);
  }, [asset, open, usedScenes]);

  const claimedElsewhere = useMemo(() => {
    const claimed: Record<string, string> = {};

    models.forEach((model) => {
      (model.devices ?? []).forEach((device) => {
        claimed[device] = getSceneLabel(t, model.scene);
      });
    });

    return claimed;
  }, [models, t]);

  const validationError = useMemo(() => {
    if (!asset) {
      return t("detectionModels.manage.add.missingAsset");
    }

    if (!asset.path) {
      return t("detectionModels.manage.add.missingPath");
    }

    if (asset.exists === false) {
      return t("detectionModels.manage.add.missingFile");
    }

    if (!scene.trim()) {
      return t("detectionModels.manage.add.sceneRequired");
    }

    if (!SCENE_PATTERN.test(scene.trim())) {
      return t("detectionModels.manage.add.sceneInvalid");
    }

    if (usedScenes.has(scene.trim())) {
      return t("detectionModels.manage.add.sceneTaken");
    }

    if (devices.length === 0) {
      return t("detectionModels.manage.add.devicesRequired");
    }

    return undefined;
  }, [asset, devices.length, scene, t, usedScenes]);

  const handleSave = useCallback(async () => {
    if (!asset || validationError) {
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const newModel = buildModelFromAsset(asset, scene.trim(), devices);
      const payload = [...modelsToConfigPayload(models), newModel];

      await axios.put("config/set", {
        config_data: { models: payload },
        requires_restart: 1,
      });

      await mutate("config");
      await mutate("models");

      toast.success(
        t("detectionModels.manage.add.saved", {
          scene: scene.trim(),
        }),
        { position: "top-center" },
      );
      onSaved(newModel);
    } catch (saveError) {
      const details = getDetectionModelError(saveError);
      setError(details.message ?? t("detectionModels.manage.add.failed"));
    } finally {
      setSaving(false);
    }
  }, [asset, devices, models, onSaved, scene, t, validationError]);

  const inputSize = asset ? assetInputSize(asset) : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) {
          onClose();
        }
      }}
    >
      <DialogContent className="scrollbar-container max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("detectionModels.manage.add.title")}</DialogTitle>
          <DialogDescription>
            {t("detectionModels.manage.add.description")}
          </DialogDescription>
        </DialogHeader>

        {asset ? (
          <div className="space-y-4">
            <div className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {asset.original_filename ??
                    asset.model_file ??
                    asset.model_id}
                </span>
                {asset.format ? (
                  <Badge variant="outline">{asset.format.toUpperCase()}</Badge>
                ) : null}
                {asset.license && asset.license !== "unspecified" ? (
                  <Badge variant="outline">{asset.license}</Badge>
                ) : null}
              </div>
              <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">
                    {t("detectionModels.manage.add.inputSize")}
                  </dt>
                  <dd>
                    {inputSize
                      ? `${inputSize.width} x ${inputSize.height}`
                      : "-"}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">
                    {t("detectionModels.manage.add.classes")}
                  </dt>
                  <dd>
                    {asset.class_count ??
                      asset.labelmap_class_count ??
                      t("detectionModels.manage.unknown")}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">
                    {t("detectionModels.manage.add.size")}
                  </dt>
                  <dd>
                    {formatBytes(asset.total_size ?? asset.size) ??
                      t("detectionModels.manage.unknown")}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted-foreground">
                    {t("detectionModels.manage.add.labelmap")}
                  </dt>
                  <dd>
                    {asset.labelmap_path
                      ? t("detectionModels.manage.add.labelmapIncluded")
                      : t("detectionModels.manage.add.labelmapMissing")}
                  </dd>
                </div>
              </dl>
            </div>

            {asset.license === "AGPL-3.0" ? (
              <Alert>
                <AlertTitle>
                  {t("detectionModels.manage.import.agplTitle")}
                </AlertTitle>
                <AlertDescription>
                  {t("detectionModels.manage.import.agplDescription")}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="detection-model-add-scene">
                {t("detectionModels.scene.label")}
              </Label>
              <Input
                id="detection-model-add-scene"
                value={scene}
                onChange={(event) => setScene(event.target.value)}
                placeholder={t("detectionModels.scene.placeholder")}
                maxLength={32}
              />
              <p className="text-xs text-muted-foreground">
                {t("detectionModels.manage.add.sceneHint")}
              </p>
            </div>

            <HardwarePicker
              idPrefix={`add-model-${asset.model_id}`}
              devices={devices}
              claimedElsewhere={claimedElsewhere}
              cameraCount={0}
              disabled={saving}
              onChange={setDevices}
            />

            {error ? (
              <Alert variant="destructive">
                <AlertTitle>
                  {t("detectionModels.manage.add.failedTitle")}
                </AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </div>
        ) : (
          <Alert variant="destructive">
            <AlertDescription>
              {t("detectionModels.manage.add.missingAsset")}
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            {t("button.cancel", { ns: "common" })}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving || !!validationError}
          >
            {saving
              ? t("detectionModels.manage.add.saving")
              : t("detectionModels.manage.add.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

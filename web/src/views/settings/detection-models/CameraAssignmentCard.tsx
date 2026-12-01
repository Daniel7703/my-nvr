import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { FrigateConfig } from "@/types/frigateConfig";
import { resolveCameraName } from "@/hooks/use-camera-friendly-name";
import { isReplayCamera } from "@/utils/cameraUtil";
import { DEFAULT_SCENE, getSceneLabel } from "@/utils/modelUtil";
import { getModelForScene, getRuntimeModels } from "./utils";

export const INHERIT_DEFAULT = "__inherit_default__";

type CameraAssignmentCardProps = {
  config: FrigateConfig;
  pendingScenes: Record<string, string>;
  selectedCameras: Set<string>;
  dirtyCameras: string[];
  invalidCameras: string[];
  saving?: boolean;
  readOnly?: boolean;
  onPendingSceneChange: (camera: string, scene: string) => void;
  onSelectionChange: (camera: string, selected: boolean) => void;
  onSelectAll: (selected: boolean) => void;
  onBatchApply: (scene: string) => void;
  onReset: () => void;
  onSave: () => void;
};

export default function CameraAssignmentCard({
  config,
  pendingScenes,
  selectedCameras,
  dirtyCameras,
  invalidCameras,
  saving,
  readOnly,
  onPendingSceneChange,
  onSelectionChange,
  onSelectAll,
  onBatchApply,
  onReset,
  onSave,
}: CameraAssignmentCardProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const models = getRuntimeModels(config);
  const scenes = useMemo(
    () =>
      models
        .map((model) => model.scene || DEFAULT_SCENE)
        .filter((scene) => scene !== DEFAULT_SCENE),
    [models],
  );
  const cameras = useMemo(
    () =>
      Object.entries(config.cameras).filter(([name]) => !isReplayCamera(name)),
    [config.cameras],
  );
  const [batchScene, setBatchScene] = useState(INHERIT_DEFAULT);

  const allSelected =
    cameras.length > 0 && cameras.every(([name]) => selectedCameras.has(name));
  const someSelected = cameras.some(([name]) => selectedCameras.has(name));

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-base">
              {t("detectionModels.manage.assignments.title")}
            </CardTitle>
            <CardDescription>
              {t("detectionModels.manage.assignments.description")}
            </CardDescription>
          </div>
          <Badge variant="outline" className="w-fit shrink-0">
            {t("detectionModels.manage.assignments.restartRequired")}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {invalidCameras.length > 0 ? (
          <Alert variant="destructive">
            <AlertTitle>
              {t("detectionModels.manage.assignments.unknownSceneTitle")}
            </AlertTitle>
            <AlertDescription>
              {t("detectionModels.manage.assignments.unknownSceneDescription", {
                cameras: invalidCameras
                  .map((camera) => resolveCameraName(config, camera))
                  .join(", "),
              })}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/30 p-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <span className="text-sm font-medium">
              {t("detectionModels.manage.assignments.batchLabel", {
                count: selectedCameras.size,
              })}
            </span>
            <Select value={batchScene} onValueChange={setBatchScene}>
              <SelectTrigger
                id="detection-model-batch-scene"
                className="w-full sm:w-56"
                disabled={readOnly}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={INHERIT_DEFAULT} className="cursor-pointer">
                  {t("detectionModels.manage.assignments.useDefault")}
                </SelectItem>
                {scenes.map((scene) => (
                  <SelectItem
                    key={scene}
                    value={scene}
                    className="cursor-pointer"
                  >
                    {getSceneLabel(t, scene)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={readOnly || selectedCameras.size === 0}
            onClick={() =>
              onBatchApply(
                batchScene === INHERIT_DEFAULT ? DEFAULT_SCENE : batchScene,
              )
            }
          >
            {t("detectionModels.manage.assignments.applyToSelected", {
              count: selectedCameras.size,
            })}
          </Button>
        </div>

        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label={t(
                      "detectionModels.manage.assignments.selectAll",
                    )}
                    checked={
                      allSelected
                        ? true
                        : someSelected
                          ? "indeterminate"
                          : false
                    }
                    disabled={readOnly}
                    onCheckedChange={(checked) => onSelectAll(!!checked)}
                  />
                </TableHead>
                <TableHead>
                  {t("detectionModels.manage.assignments.camera")}
                </TableHead>
                <TableHead>
                  {t("detectionModels.manage.assignments.model")}
                </TableHead>
                <TableHead>
                  {t("detectionModels.manage.assignments.scene")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cameras.map(([name, camera]) => {
                const pending = pendingScenes[name] || DEFAULT_SCENE;
                const resolved = getModelForScene(config, pending);
                const unknown = pending !== DEFAULT_SCENE && !resolved;
                const dirty = dirtyCameras.includes(name);
                const options =
                  scenes.includes(pending) || pending === DEFAULT_SCENE
                    ? scenes
                    : [...scenes, pending];

                return (
                  <TableRow key={name}>
                    <TableCell>
                      <Checkbox
                        aria-label={t(
                          "detectionModels.manage.assignments.selectCamera",
                          { camera: resolveCameraName(config, name) },
                        )}
                        checked={selectedCameras.has(name)}
                        disabled={readOnly}
                        onCheckedChange={(checked) =>
                          onSelectionChange(name, !!checked)
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {resolveCameraName(config, name)}
                        </span>
                        {!camera.enabled ? (
                          <Badge variant="secondary">
                            {t(
                              "detectionModels.manage.assignments.disabledCamera",
                            )}
                          </Badge>
                        ) : null}
                        {dirty ? (
                          <Badge variant="secondary">
                            {t("detectionModels.manage.assignments.modified")}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      {unknown ? (
                        <span className="text-sm text-destructive">
                          {t(
                            "detectionModels.manage.assignments.modelMissing",
                            { scene: pending },
                          )}
                        </span>
                      ) : (
                        <span className="text-sm">
                          {resolved ? getSceneLabel(t, resolved.scene) : "-"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Select
                        value={
                          pending === DEFAULT_SCENE ? INHERIT_DEFAULT : pending
                        }
                        onValueChange={(value) =>
                          onPendingSceneChange(
                            name,
                            value === INHERIT_DEFAULT ? DEFAULT_SCENE : value,
                          )
                        }
                      >
                        <SelectTrigger
                          className="w-full sm:w-52"
                          disabled={readOnly}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem
                            value={INHERIT_DEFAULT}
                            className="cursor-pointer"
                          >
                            {t("detectionModels.manage.assignments.useDefault")}
                          </SelectItem>
                          {options.map((scene) => (
                            <SelectItem
                              key={scene}
                              value={scene}
                              disabled={
                                !models.some((model) => model.scene === scene)
                              }
                              className="cursor-pointer"
                            >
                              {getSceneLabel(t, scene)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {dirtyCameras.length > 0
              ? t("detectionModels.manage.assignments.pendingChanges", {
                  count: dirtyCameras.length,
                })
              : t("detectionModels.manage.assignments.noChanges")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onReset}
              disabled={readOnly || dirtyCameras.length === 0 || saving}
            >
              {t("detectionModels.manage.assignments.reset")}
            </Button>
            <Button
              type="button"
              onClick={onSave}
              disabled={
                readOnly ||
                dirtyCameras.length === 0 ||
                invalidCameras.length > 0 ||
                saving
              }
            >
              {saving
                ? t("detectionModels.manage.assignments.saving")
                : t("detectionModels.manage.assignments.save")}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FrigateConfig } from "@/types/frigateConfig";
import { getSceneLabel } from "@/utils/modelUtil";
import {
  camerasForModel,
  getDefaultModel,
  getRuntimeModels,
  modelFileLabel,
} from "./utils";

type GlobalDefaultCardProps = {
  config: FrigateConfig;
  readOnly?: boolean;
  onSetDefault: (scene: string) => void;
};

export default function GlobalDefaultCard({
  config,
  readOnly,
  onSetDefault,
}: GlobalDefaultCardProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const models = getRuntimeModels(config);
  const defaultModel = getDefaultModel(config);
  const otherModels = useMemo(
    () =>
      models.filter(
        (model) =>
          model.scene !== (defaultModel?.scene ?? "default") && !!model.scene,
      ),
    [defaultModel?.scene, models],
  );
  const [selectedScene, setSelectedScene] = useState("");

  useEffect(() => {
    setSelectedScene("");
  }, [defaultModel?.scene]);

  const cameraCount = defaultModel
    ? camerasForModel(config, defaultModel).length
    : 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base">
              {t("detectionModels.manage.default.title")}
            </CardTitle>
            <CardDescription>
              {t("detectionModels.manage.default.description")}
            </CardDescription>
          </div>
          <Badge variant="secondary" className="shrink-0">
            {t("detectionModels.scenes.default")}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {defaultModel ? (
          <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {getSceneLabel(t, defaultModel.scene)}
              </span>
              {defaultModel.plus ? (
                <Badge variant="outline">
                  {t("detectionModels.manage.source.plus")}
                </Badge>
              ) : null}
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div className="flex gap-2">
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.catalog.file")}
                </dt>
                <dd className="min-w-0 break-all">
                  {modelFileLabel(defaultModel, undefined) ||
                    t("detectionModels.manage.unknown")}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.catalog.hardware")}
                </dt>
                <dd className="min-w-0 break-all">
                  {defaultModel.devices.length > 0
                    ? defaultModel.devices.join(", ")
                    : t("detectionModels.manage.catalog.noHardware")}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.catalog.cameras")}
                </dt>
                <dd>{t("detectionModels.cameras", { count: cameraCount })}</dd>
              </div>
            </dl>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("detectionModels.manage.default.missing")}
          </p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="detection-model-default-scene">
              {t("detectionModels.manage.default.selectLabel")}
            </Label>
            <Select
              value={selectedScene}
              onValueChange={setSelectedScene}
              disabled={readOnly || otherModels.length === 0}
            >
              <SelectTrigger id="detection-model-default-scene">
                <SelectValue
                  placeholder={t(
                    "detectionModels.manage.default.selectPlaceholder",
                  )}
                />
              </SelectTrigger>
              <SelectContent>
                {otherModels.map((model) => (
                  <SelectItem
                    key={model.scene}
                    value={model.scene}
                    className="cursor-pointer"
                  >
                    {getSceneLabel(t, model.scene)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {otherModels.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("detectionModels.manage.default.onlyModel")}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            onClick={() => {
              if (selectedScene) {
                onSetDefault(selectedScene);
              }
            }}
            disabled={readOnly || !selectedScene}
          >
            {t("detectionModels.manage.default.setDefault")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { LuRefreshCw } from "react-icons/lu";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fetchLocalCameraDevices,
  probeLocalCameraDevice,
} from "@/api/localCamera";
import type {
  LocalCameraDevice,
  LocalCameraDevicesResponse,
  WizardFormData,
} from "@/types/cameraWizard";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { cn } from "@/lib/utils";

type LocalCameraDevicePanelProps = {
  wizardData: Partial<WizardFormData>;
  onUpdate: (data: Partial<WizardFormData>) => void;
};

export default function LocalCameraDevicePanel({
  wizardData,
  onUpdate,
}: LocalCameraDevicePanelProps) {
  const { t } = useTranslation(["views/settings"]);
  const { data, isLoading, error, mutate, isValidating } =
    useSWR<LocalCameraDevicesResponse>("local_camera_devices", () =>
      fetchLocalCameraDevices(),
    );
  const [isProbing, setIsProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(
    wizardData.localCameraProbeError ?? null,
  );
  const selectedPath = wizardData.localCameraDevicePath;

  const handleRefresh = useCallback(async () => {
    const refreshed = await mutate(() => fetchLocalCameraDevices(true));
    if (
      selectedPath &&
      refreshed &&
      !refreshed.devices.some((device) => device.path === selectedPath)
    ) {
      onUpdate({
        localCameraDevicePath: undefined,
        localCameraDevice: undefined,
      });
    }
  }, [mutate, onUpdate, selectedPath]);

  const handleSelect = useCallback(
    async (path: string) => {
      const device = data?.devices.find((item) => item.path === path);

      onUpdate({
        sourceType: "local_device",
        localCameraMode: "device",
        localCameraDevicePath: path,
        localCameraDevice: device,
      });
      setProbeError(null);
      setIsProbing(true);

      try {
        const result = await probeLocalCameraDevice(path);
        if (!result.success || !result.device) {
          throw new Error(
            result.message || t("cameraWizard.localDevice.probeFailed"),
          );
        }

        onUpdate({
          sourceType: "local_device",
          localCameraMode: "device",
          localCameraDevicePath: path,
          localCameraDevice: result.device,
          localCameraProbeError: null,
        });
      } catch (probeFailure) {
        const message =
          (probeFailure as { response?: { data?: { message?: string } } })
            .response?.data?.message ||
          (probeFailure as Error).message ||
          t("cameraWizard.localDevice.probeFailed");

        setProbeError(message);
        onUpdate({
          sourceType: "local_device",
          localCameraMode: "device",
          localCameraDevicePath: path,
          localCameraProbeError: message,
        });
      } finally {
        setIsProbing(false);
      }
    },
    [data, onUpdate, t],
  );

  useEffect(() => {
    if (!selectedPath || wizardData.localCameraDevice) {
      return;
    }

    const device = data?.devices.find((item) => item.path === selectedPath);
    if (device) {
      onUpdate({ localCameraDevice: device });
    }
  }, [data, onUpdate, selectedPath, wizardData.localCameraDevice]);

  return (
    <div className="space-y-3" data-testid="local-camera-device-panel">
      <div className="text-sm text-muted-foreground">
        {t("cameraWizard.localDevice.description")}
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ActivityIndicator className="size-4" />
          {t("cameraWizard.localDevice.loading")}
        </div>
      ) : error ? (
        <div className="text-sm text-danger">
          {t("cameraWizard.localDevice.loadFailed")}
        </div>
      ) : !data?.sysfs_available ? (
        <div className="text-sm text-danger">
          {t("cameraWizard.localDevice.sysfsUnavailable")}
        </div>
      ) : data.devices.length === 0 ? (
        <div className="space-y-2 text-sm text-muted-foreground">
          <div>{t("cameraWizard.localDevice.empty")}</div>
          <div>{t("cameraWizard.localDevice.emptyHint")}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select
            value={selectedPath}
            onValueChange={handleSelect}
            disabled={isProbing}
          >
            <SelectTrigger
              className="h-9 flex-1"
              data-testid="local-camera-device-select"
            >
              <SelectValue placeholder={t("cameraWizard.localDevice.select")} />
            </SelectTrigger>
            <SelectContent>
              {data.devices.map((device) => (
                <SelectItem
                  key={device.path}
                  value={device.path}
                  disabled={!device.available}
                >
                  {deviceLabel(
                    device,
                    t("cameraWizard.localDevice.unavailable"),
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            onClick={handleRefresh}
            disabled={isValidating || isProbing}
          >
            {isValidating ? (
              <ActivityIndicator className="mr-2 size-4" />
            ) : (
              <LuRefreshCw className="mr-2 size-4" />
            )}
            {t("cameraWizard.localDevice.refresh")}
          </Button>
        </div>
      )}

      {data?.devices.some((device) => !device.available) && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {data.devices
            .filter((device) => !device.available)
            .map((device) => (
              <li key={device.path}>
                <span className="font-medium">{device.path}</span>:{" "}
                {device.error || t("cameraWizard.localDevice.unavailable")}
              </li>
            ))}
        </ul>
      )}

      {isProbing && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ActivityIndicator className="size-4" />
          {t("cameraWizard.localDevice.probing")}
        </div>
      )}

      {probeError && (
        <div className="text-sm text-danger" role="alert">
          {probeError}
        </div>
      )}

      {wizardData.localCameraDevice && !probeError && (
        <div
          className={cn(
            "rounded-md border border-selected/40 bg-selected/10 p-3 text-sm",
          )}
          data-testid="local-camera-device-details"
        >
          <div className="font-medium">
            {wizardData.localCameraDevice.name ||
              wizardData.localCameraDevice.path}
          </div>
          <div className="text-muted-foreground">
            {wizardData.localCameraDevice.path}
          </div>
          {(wizardData.localCameraDevice.width ||
            wizardData.localCameraDevice.height) && (
            <div>
              {wizardData.localCameraDevice.width ?? "?"}x
              {wizardData.localCameraDevice.height ?? "?"}
              {wizardData.localCameraDevice.fps
                ? ` · ${wizardData.localCameraDevice.fps} fps`
                : ""}
              {wizardData.localCameraDevice.pixel_format
                ? ` · ${wizardData.localCameraDevice.pixel_format}`
                : ""}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function deviceLabel(device: LocalCameraDevice, unavailableLabel: string) {
  const resolution =
    device.width && device.height ? ` (${device.width}x${device.height})` : "";

  if (!device.available) {
    return `${device.path}${resolution} - ${unavailableLabel}`;
  }

  return `${device.name || device.path}${resolution} - ${device.path}`;
}

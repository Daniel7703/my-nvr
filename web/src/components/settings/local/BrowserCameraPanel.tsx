import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuCamera, LuSquare } from "react-icons/lu";

import { Button } from "@/components/ui/button";
import {
  isSecureBrowserContext,
  mediaCaptureAvailable,
  mediaCaptureErrorCode,
  preferredVideoCodecs,
  requestBrowserCamera,
} from "@/utils/whipPublish";
import type { WizardFormData } from "@/types/cameraWizard";
import ActivityIndicator from "@/components/indicators/activity-indicator";

type BrowserCameraPanelProps = {
  wizardData: Partial<WizardFormData>;
  onUpdate: (data: Partial<WizardFormData>) => void;
};

export default function BrowserCameraPanel({
  onUpdate,
}: BrowserCameraPanelProps) {
  const { t } = useTranslation(["views/settings"]);
  const previewRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [settings, setSettings] = useState<{
    width?: number;
    height?: number;
    frameRate?: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [hiddenNotice, setHiddenNotice] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    setSettings(null);
    setHiddenNotice(false);
  }, []);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && streamRef.current) {
        setHiddenNotice(true);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setIsStarting(true);

    try {
      const media = await requestBrowserCamera();
      streamRef.current = media;
      setStream(media);
      const track = media.getVideoTracks()[0];
      if (track) {
        const found = track.getSettings();
        setSettings({
          width: found.width,
          height: found.height,
          frameRate: found.frameRate,
        });
      }
      onUpdate({
        sourceType: "local_device",
        localCameraMode: "browser",
      });
    } catch (captureError) {
      setError(
        t(`cameraWizard.browserCamera.${mediaCaptureErrorCode(captureError)}`),
      );
    } finally {
      setIsStarting(false);
    }
  }, [onUpdate, t]);

  useEffect(() => {
    if (previewRef.current && stream) {
      previewRef.current.srcObject = stream;
      previewRef.current.play().catch(() => {});
    }
  }, [stream]);

  const secure = isSecureBrowserContext();
  const captureAvailable = mediaCaptureAvailable();
  const h264 = preferredVideoCodecs();
  const supported = secure && captureAvailable && !!h264;

  return (
    <div className="space-y-3" data-testid="browser-camera-panel">
      <div className="text-sm text-muted-foreground">
        {t("cameraWizard.browserCamera.description")}
      </div>

      {!secure && (
        <div className="text-sm text-danger" role="alert">
          {t("cameraWizard.browserCamera.httpsRequired")}
        </div>
      )}
      {secure && !captureAvailable && (
        <div className="text-sm text-danger" role="alert">
          {t("cameraWizard.browserCamera.mediaUnsupported")}
        </div>
      )}
      {secure && captureAvailable && !h264 && (
        <div className="text-sm text-danger" role="alert">
          {t("cameraWizard.browserCamera.h264Required")}
        </div>
      )}

      {supported && !stream && (
        <Button
          type="button"
          variant="outline"
          onClick={start}
          disabled={isStarting}
        >
          {isStarting ? (
            <ActivityIndicator className="mr-2 size-4" />
          ) : (
            <LuCamera className="mr-2 size-4" />
          )}
          {t("cameraWizard.browserCamera.allow")}
        </Button>
      )}

      {stream && (
        <div className="space-y-2" data-testid="browser-camera-preview">
          <video
            ref={previewRef}
            muted
            playsInline
            className="max-h-56 w-full rounded-md bg-black object-contain"
          />
          <div className="text-sm text-muted-foreground">
            {settings?.width && settings?.height
              ? `${settings.width}x${settings.height}`
              : t("cameraWizard.browserCamera.unknownResolution")}
            {settings?.frameRate
              ? ` · ${Math.round(settings.frameRate)} fps`
              : ""}
          </div>
          {hiddenNotice && (
            <div className="text-sm text-danger" role="alert">
              {t("cameraWizard.browserCamera.hiddenWarning")}
            </div>
          )}
          <Button type="button" variant="outline" onClick={stop}>
            <LuSquare className="mr-2 size-4" />
            {t("cameraWizard.browserCamera.stop")}
          </Button>
        </div>
      )}

      {error && (
        <div className="text-sm text-danger" role="alert">
          {error}
        </div>
      )}

      <div className="rounded-md border border-selected/40 bg-selected/10 p-3 text-sm">
        {t("cameraWizard.browserCamera.foregroundNotice")}
      </div>
    </div>
  );
}

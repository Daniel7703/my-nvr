import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import {
  LuCheck,
  LuEye,
  LuEyeOff,
  LuPencil,
  LuRefreshCw,
  LuX,
} from "react-icons/lu";
import { toast } from "sonner";

import ActivityIndicator from "@/components/indicators/activity-indicator";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import BrowserCameraPublisher from "@/components/settings/local/BrowserCameraPublisher";
import PhonePairingPanel from "@/components/settings/phone/PhonePairingPanel";
import {
  fetchCameraConnection,
  fetchCameraConnectionRaw,
  updateCameraConnection,
  updateLocalVideoCameraSource,
} from "@/api/cameraConnection";
import {
  fetchLocalCameraDevices,
  issueLocalCameraToken,
} from "@/api/localCamera";
import { probeLocalVideo } from "@/api/localVideos";
import type {
  CameraConnectionDetail,
  CameraConnectionSourceType,
} from "@/types/cameraConnection";
import type {
  LocalCameraDevice,
  LocalCameraTokenResponse,
  LocalVideoProbeResponse,
} from "@/types/cameraWizard";
import type { PhoneCameraPairingResponse } from "@/types/phoneCamera";
import { cn } from "@/lib/utils";

type CameraConnectionSectionProps = {
  camera: string;
  onConfigChanged: () => Promise<unknown>;
};

type ConfirmKind = "probe" | "clear" | null;

function sourceTypeLabel(
  t: ReturnType<typeof useTranslation>["t"],
  sourceType: CameraConnectionSourceType,
): string {
  return t(`cameraManagement.connection.sourceTypes.${sourceType}`);
}

function errorDetail(error: unknown): string {
  const response = (
    error as {
      response?: {
        data?: {
          message?: string;
          detail?: string;
          warnings?: string[];
        };
      };
    }
  )?.response;

  return (
    response?.data?.message ||
    response?.data?.detail ||
    (error as Error).message ||
    ""
  );
}

export default function CameraConnectionSection({
  camera,
  onConfigChanged,
}: CameraConnectionSectionProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const [detail, setDetail] = useState<CameraConnectionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState("");
  const [inputIndex, setInputIndex] = useState<number | undefined>();
  const [clearCredential, setClearCredential] = useState(false);
  const [revealed, setRevealed] = useState<CameraConnectionDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>(null);
  const [probeResult, setProbeResult] =
    useState<LocalVideoProbeResponse | null>(null);
  const [probing, setProbing] = useState(false);
  const [devices, setDevices] = useState<LocalCameraDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicePath, setDevicePath] = useState("");
  const [pairing, setPairing] = useState<PhoneCameraPairingResponse | null>(
    null,
  );
  const [publishToken, setPublishToken] =
    useState<LocalCameraTokenResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);

    try {
      const next = await fetchCameraConnection(camera);
      setDetail(next);
      const editable = next.inputs.filter((item) => item.editable);
      setInputIndex(
        editable.length === 1 ? next.inputs.indexOf(editable[0]) : undefined,
      );
      setSource(
        next.go2rtc_stream?.editable
          ? (next.go2rtc_stream.source[0] ?? "")
          : (editable[0]?.path ?? next.upstream ?? ""),
      );
      setDevicePath(next.upstream ?? "");
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [camera]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setRevealed(null);
    setEditing(false);
    setSource("");
    setFormError(null);
    setStatusMessage(null);
    setConfirmKind(null);
    setProbeResult(null);
    setPairing(null);
    setPublishToken(null);
    setClearCredential(false);
  }, [camera]);

  const isLocalVideo =
    detail?.source_type === "local_video_file" ||
    detail?.source_type === "local_video_directory";
  const isNetwork = detail?.source_type === "network";
  const isDevice = detail?.source_type === "device";
  const isPhone = detail?.source_type === "phone";
  const isBrowser = detail?.source_type === "browser";

  const editableNetworkInputs = useMemo(
    () =>
      detail?.inputs
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.editable) ?? [],
    [detail],
  );

  const beginEdit = useCallback(async () => {
    if (!detail) return;

    setEditing(true);
    setFormError(null);
    setStatusMessage(null);
    setProbeResult(null);
    setClearCredential(false);
    const editable = detail.inputs
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.editable);
    setInputIndex(editable.length === 1 ? editable[0].index : undefined);
    setSource(
      detail.go2rtc_stream?.editable
        ? (detail.go2rtc_stream.source[0] ?? "")
        : (editable[0]?.item.path ?? detail.upstream ?? ""),
    );
    setDevicePath(detail.upstream ?? "");

    if (detail.source_type === "device") {
      setDevicesLoading(true);
      try {
        const result = await fetchLocalCameraDevices(true);
        setDevices(result.devices);
      } catch {
        setDevices([]);
      } finally {
        setDevicesLoading(false);
      }
    }
  }, [detail]);

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setFormError(null);
    setClearCredential(false);
    setProbeResult(null);
  }, []);

  const refresh = useCallback(async () => {
    await load();
    await onConfigChanged();
  }, [load, onConfigChanged]);

  const reveal = useCallback(async () => {
    if (revealed) {
      setRevealed(null);
      return;
    }

    try {
      const raw = await fetchCameraConnectionRaw(camera);
      setRevealed(raw);
    } catch (error) {
      toast.error(
        errorDetail(error) || t("cameraManagement.connection.revealError"),
      );
    }
  }, [camera, revealed, t]);

  const handleProbeLocalVideo = useCallback(async () => {
    setFormError(null);
    setProbeResult(null);
    setProbing(true);

    try {
      const result = await probeLocalVideo(source.trim());
      if (!result.success) {
        setFormError(t("cameraManagement.connection.localVideoProbeFailed"));
        return;
      }
      setProbeResult(result);
    } catch (error) {
      setFormError(
        errorDetail(error) ||
          t("cameraManagement.connection.localVideoProbeFailed"),
      );
    } finally {
      setProbing(false);
    }
  }, [source, t]);

  const save = useCallback(
    async (confirmProbeFailure = false, skipConfirm = false) => {
      if (!detail || busy) return;

      const trimmed = source.trim();
      if (!trimmed) {
        setFormError(t("cameraManagement.connection.sourceRequired"));
        return;
      }

      if (isNetwork && clearCredential && !skipConfirm) {
        setConfirmKind("clear");
        return;
      }

      setBusy(true);
      setFormError(null);
      setStatusMessage(null);

      try {
        if (isLocalVideo) {
          const result = await updateLocalVideoCameraSource(camera, trimmed);
          setStatusMessage(
            result.message || t("cameraManagement.connection.localVideoSaved"),
          );
          setEditing(false);
          await refresh();
        } else if (isDevice) {
          if (!devicePath) {
            setFormError(t("cameraManagement.connection.deviceRequired"));
            return;
          }
          const result = await updateCameraConnection(camera, {
            source: devicePath,
          });
          setDetail(result.camera);
          setEditing(false);
          setStatusMessage(
            result.warnings.length > 0
              ? result.warnings.join(" ")
              : t("cameraManagement.connection.savedRestart"),
          );
          await onConfigChanged();
        } else {
          const result = await updateCameraConnection(camera, {
            source: trimmed,
            input_index: inputIndex,
            confirm_probe_failure: confirmProbeFailure,
            clear_credential: clearCredential,
          });
          setDetail(result.camera);
          setEditing(false);
          setStatusMessage(
            result.warnings.length > 0
              ? result.warnings.join(" ")
              : result.restart_required
                ? t("cameraManagement.connection.savedRestart")
                : t("cameraManagement.connection.savedApplied"),
          );
          await onConfigChanged();
        }

        setClearCredential(false);
        setProbeResult(null);
        setConfirmKind(null);
        toast.success(t("toast.save.success", { ns: "common" }));
      } catch (error) {
        const data = (
          error as {
            response?: {
              data?: {
                code?: string;
                can_confirm?: boolean;
                message?: string;
                cameras?: string[];
              };
            };
          }
        )?.response?.data;

        if (data?.code === "probe_failed" && data.can_confirm) {
          setFormError(
            data.message || t("cameraManagement.connection.probeFailedConfirm"),
          );
          setConfirmKind("probe");
        } else if (data?.code === "shared_stream") {
          setFormError(
            t("cameraManagement.connection.sharedStreamError", {
              cameras: (data.cameras ?? []).join(", "),
            }),
          );
        } else if (data?.code === "device_in_use") {
          setFormError(
            data.message || t("cameraManagement.connection.deviceInUse"),
          );
        } else {
          setFormError(
            data?.message ||
              errorDetail(error) ||
              t("cameraManagement.connection.saveError"),
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      camera,
      clearCredential,
      detail,
      devicePath,
      inputIndex,
      isDevice,
      isLocalVideo,
      isNetwork,
      onConfigChanged,
      refresh,
      source,
      t,
    ],
  );

  const saveConfirmedProbe = useCallback(() => {
    setConfirmKind(null);
    save(true, true);
  }, [save]);

  const clearConfirmed = useCallback(() => {
    setConfirmKind(null);
    save(false, true);
  }, [save]);

  const startPublish = useCallback(async () => {
    setBusy(true);
    setFormError(null);

    try {
      const token = await issueLocalCameraToken(camera);
      setPublishToken(token);
    } catch (error) {
      setFormError(
        errorDetail(error) ||
          t("cameraManagement.connection.publishTokenError"),
      );
    } finally {
      setBusy(false);
    }
  }, [camera, t]);

  const repairPhone = useCallback(async () => {
    setBusy(true);
    setFormError(null);

    try {
      const response = await axios.post<PhoneCameraPairingResponse>(
        `phone_camera/${camera}/pairing`,
      );
      setPairing(response.data);
    } catch (error) {
      setFormError(
        errorDetail(error) || t("cameraManagement.connection.pairingError"),
      );
    } finally {
      setBusy(false);
    }
  }, [camera, t]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <ActivityIndicator className="size-4" />
        {t("cameraManagement.connection.loading")}
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div className="space-y-2 text-sm">
        <div className="text-danger">
          {t("cameraManagement.connection.loadError")}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={load}>
          <LuRefreshCw className="mr-2 size-3.5" />
          {t("cameraManagement.connection.retry")}
        </Button>
      </div>
    );
  }

  if (pairing) {
    return (
      <PhonePairingPanel
        pairing={pairing}
        onDone={() => {
          setPairing(null);
          refresh();
        }}
        onManage={() => {
          setPairing(null);
          refresh();
        }}
      />
    );
  }

  if (publishToken) {
    return (
      <BrowserCameraPublisher
        camera={camera}
        token={publishToken.device_token}
        publishPath={publishToken.publish_path}
        expiresAt={publishToken.expires_at}
        onDone={() => {
          setPublishToken(null);
          refresh();
        }}
      />
    );
  }

  const shownUpstream = revealed?.upstream ?? detail.upstream;
  const canEditNetwork =
    isNetwork &&
    !detail.go2rtc_stream?.shared &&
    (detail.go2rtc_stream?.editable || editableNetworkInputs.length > 0);
  const canEdit = canEditNetwork || isLocalVideo || isDevice;

  return (
    <div className="space-y-3" data-testid="camera-connection-section">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {t("cameraManagement.connection.title")}
        </h3>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={refresh}
            aria-label={t("cameraManagement.connection.refresh")}
          >
            <LuRefreshCw className="size-3.5" />
          </Button>
          {canEdit && !editing && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={beginEdit}
            >
              <LuPencil className="mr-2 size-3.5" />
              {t("cameraManagement.connection.edit")}
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2 rounded-md bg-secondary p-3 text-sm">
        <ConnectionRow label={t("cameraManagement.connection.sourceType")}>
          <span>{sourceTypeLabel(t, detail.source_type)}</span>
        </ConnectionRow>
        <ConnectionRow label={t("cameraManagement.connection.upstream")}>
          <span className="break-all">{shownUpstream || "—"}</span>
          {detail.capabilities.credentials && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-2 h-6 px-2"
              onClick={reveal}
            >
              {revealed ? (
                <LuEyeOff className="mr-1 size-3.5" />
              ) : (
                <LuEye className="mr-1 size-3.5" />
              )}
              {revealed
                ? t("cameraManagement.connection.hideCredentials")
                : t("cameraManagement.connection.showCredentials")}
            </Button>
          )}
        </ConnectionRow>
        <ConnectionRow label={t("cameraManagement.connection.inputs")}>
          <div className="space-y-1">
            {detail.inputs.map((item, index) => (
              <div key={`${item.path}-${index}`} className="break-all">
                <span>{item.path}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {item.roles.join(", ")}
                  {item.restream_name
                    ? ` · ${t("cameraManagement.connection.restreamName", {
                        name: item.restream_name,
                      })}`
                    : ""}
                </span>
              </div>
            ))}
          </div>
        </ConnectionRow>
        <ConnectionRow label={t("cameraManagement.connection.go2rtc")}>
          {detail.go2rtc_stream ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span>{detail.go2rtc_stream.name}</span>
                {detail.go2rtc_stream.shared && (
                  <Badge variant="secondary">
                    {t("cameraManagement.connection.shared")}
                  </Badge>
                )}
              </div>
              {detail.go2rtc_stream.shared && (
                <div className="text-xs text-muted-foreground">
                  {t("cameraManagement.connection.sharedWith", {
                    cameras: detail.go2rtc_stream.cameras.join(", "),
                  })}
                </div>
              )}
            </div>
          ) : (
            "—"
          )}
        </ConnectionRow>
        <ConnectionRow label={t("cameraManagement.connection.webui")}>
          <span className="break-all">{detail.webui_url || "—"}</span>
        </ConnectionRow>
        <ConnectionRow label={t("cameraManagement.connection.onvif")}>
          <span className="break-all">{detail.onvif_host || "—"}</span>
        </ConnectionRow>
        <ConnectionRow label={t("cameraManagement.connection.status")}>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={detail.status.online === false ? "secondary" : "outline"}
            >
              {detail.status.online === null
                ? t("cameraManagement.connection.unknown")
                : detail.status.online
                  ? t("cameraManagement.connection.online")
                  : t("cameraManagement.connection.offline")}
            </Badge>
            {detail.status.last_publish_at ? (
              <span className="text-xs text-muted-foreground">
                {t("cameraManagement.connection.lastPublish", {
                  time: new Date(
                    detail.status.last_publish_at * 1000,
                  ).toLocaleString(),
                })}
              </span>
            ) : detail.status.never_published ? (
              <span className="text-xs text-muted-foreground">
                {t("cameraManagement.connection.neverPublished")}
              </span>
            ) : null}
            {detail.status.error && (
              <span className="text-xs text-danger">{detail.status.error}</span>
            )}
          </div>
        </ConnectionRow>
        {isPhone && (
          <ConnectionRow label={t("cameraManagement.connection.pairing")}>
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {detail.status.paired
                  ? t("cameraManagement.connection.paired")
                  : detail.status.pairing_active
                    ? t("cameraManagement.connection.pairingActive")
                    : t("cameraManagement.connection.notPaired")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={repairPhone}
                disabled={busy}
              >
                {t("cameraManagement.connection.repair")}
              </Button>
            </div>
          </ConnectionRow>
        )}
        {isBrowser && (
          <ConnectionRow label={t("cameraManagement.connection.publishing")}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={startPublish}
              disabled={busy}
            >
              {t("cameraManagement.connection.republish")}
            </Button>
          </ConnectionRow>
        )}
      </div>

      {editing && (isNetwork || isLocalVideo || isDevice) && (
        <div className="space-y-3 rounded-md border border-border p-3">
          {isNetwork && (
            <>
              {detail.go2rtc_stream?.editable ? (
                <div className="space-y-1">
                  <Label htmlFor="connection-source">
                    {t("cameraManagement.connection.go2rtcSource")}
                  </Label>
                  <Input
                    id="connection-source"
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                    placeholder="rtsp://"
                    disabled={busy}
                  />
                </div>
              ) : editableNetworkInputs.length > 1 ? (
                <div className="space-y-1">
                  <Label>{t("cameraManagement.connection.input")}</Label>
                  <Select
                    value={inputIndex === undefined ? "" : String(inputIndex)}
                    onValueChange={(value) => {
                      const index = Number(value);
                      setInputIndex(index);
                      setSource(detail.inputs[index]?.path ?? "");
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={t(
                          "cameraManagement.connection.selectInput",
                        )}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {editableNetworkInputs.map(({ item, index }) => (
                        <SelectItem key={index} value={String(index)}>
                          {item.roles.join(", ")}: {item.path}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              {!detail.go2rtc_stream?.editable && (
                <div className="space-y-1">
                  <Label htmlFor="connection-source">
                    {t("cameraManagement.connection.inputSource")}
                  </Label>
                  <Input
                    id="connection-source"
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                    placeholder="rtsp://"
                    disabled={busy}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Button
                  type="button"
                  variant={clearCredential ? "destructive" : "outline"}
                  size="sm"
                  onClick={() => setClearCredential((current) => !current)}
                  disabled={busy}
                >
                  {clearCredential
                    ? t("cameraManagement.connection.clearCancel")
                    : t("cameraManagement.connection.clearCredentials")}
                </Button>
                {clearCredential && (
                  <span className="text-xs text-danger">
                    {t("cameraManagement.connection.clearHint")}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("cameraManagement.connection.maskedHint")}
              </p>
            </>
          )}

          {isLocalVideo && (
            <>
              <div className="space-y-1">
                <Label htmlFor="connection-source">
                  {detail.source_type === "local_video_file"
                    ? t("cameraManagement.connection.localVideoFile")
                    : t("cameraManagement.connection.localVideoDirectory")}
                </Label>
                <Input
                  id="connection-source"
                  value={source}
                  onChange={(event) => {
                    setSource(event.target.value);
                    setProbeResult(null);
                  }}
                  placeholder="/media/..."
                  disabled={busy}
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleProbeLocalVideo}
                  disabled={busy || probing}
                >
                  {probing && <ActivityIndicator className="mr-2 size-3.5" />}
                  {t("cameraManagement.connection.testSource")}
                </Button>
                {probeResult && (
                  <span className="flex items-center gap-1 text-xs text-success">
                    <LuCheck className="size-3.5" />
                    {probeResult.video.width}x{probeResult.video.height}
                    {probeResult.video.fps
                      ? ` · ${probeResult.video.fps} fps`
                      : ""}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("cameraManagement.connection.localVideoHint")}
              </p>
            </>
          )}

          {isDevice && (
            <div className="space-y-1">
              <Label>{t("cameraManagement.connection.device")}</Label>
              {devicesLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ActivityIndicator className="size-4" />
                  {t("cameraManagement.connection.loadingDevices")}
                </div>
              ) : (
                <Select
                  value={devicePath}
                  onValueChange={setDevicePath}
                  disabled={busy}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={t(
                        "cameraManagement.connection.selectDevice",
                      )}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {devices.map((device) => (
                      <SelectItem
                        key={device.path}
                        value={device.path}
                        disabled={!device.available}
                      >
                        {device.name || device.path} - {device.path}
                        {device.available
                          ? ""
                          : ` (${t("cameraManagement.connection.unavailable")})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {devices
                .filter((device) => !device.available)
                .map((device) => (
                  <p key={device.path} className="text-xs text-danger">
                    {device.path}:{" "}
                    {device.error ||
                      t("cameraManagement.connection.unavailable")}
                  </p>
                ))}
              <p className="text-xs text-muted-foreground">
                {t("cameraManagement.connection.deviceHint")}
              </p>
            </div>
          )}

          {formError && (
            <div className="text-sm text-danger" role="alert">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={cancelEdit}
              disabled={busy}
            >
              <LuX className="mr-2 size-3.5" />
              {t("button.cancel", { ns: "common" })}
            </Button>
            <Button
              type="button"
              variant="select"
              onClick={() => save(false)}
              disabled={busy}
            >
              {busy ? <ActivityIndicator className="mr-2 size-4" /> : null}
              {t("button.save", { ns: "common" })}
            </Button>
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="flex items-start gap-2 rounded-md border border-selected/40 bg-selected/10 p-3 text-sm">
          <LuCheck className="mt-0.5 size-4 shrink-0 text-success" />
          <span>{statusMessage}</span>
        </div>
      )}
      {!editing && formError && (
        <div className="text-sm text-danger" role="alert">
          {formError}
        </div>
      )}

      <AlertDialog
        open={confirmKind !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmKind(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmKind === "clear"
                ? t("cameraManagement.connection.clearTitle")
                : t("cameraManagement.connection.probeTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmKind === "clear"
                ? t("cameraManagement.connection.clearConfirm")
                : formError || t("cameraManagement.connection.probeConfirm")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t("button.cancel", { ns: "common" })}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={
                confirmKind === "clear" ? clearConfirmed : saveConfirmedProbe
              }
            >
              {confirmKind === "clear"
                ? t("cameraManagement.connection.clearConfirmAction")
                : t("cameraManagement.connection.saveAnyway")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ConnectionRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:gap-2">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className={cn("min-w-0 text-sm")}>{children}</div>
    </div>
  );
}

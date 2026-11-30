import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  LuCheck,
  LuCopy,
  LuExternalLink,
  LuPlus,
  LuRefreshCcw,
  LuTrash2,
} from "react-icons/lu";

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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { baseUrl } from "@/api/baseUrl";
import { formatUnixTimestampToDateTime } from "@/utils/dateUtil";
import type {
  PhoneCameraCreateResponse,
  PhoneCameraList,
  PhoneCameraPairingResponse,
  PhoneCameraSummary,
} from "@/types/phoneCamera";

type PhoneCameraDialogProps = {
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
};

type DialogView = "list" | "create" | "pairing" | "detail";
type ConfirmAction = "revoke" | "delete" | null;

function pairingLink(camera: string, code: string) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL("phone-camera.html", base);
  url.searchParams.set("camera", camera);
  url.searchParams.set("code", code);
  return url.toString();
}

function errorMessage(error: unknown): string {
  const apiError = error as {
    response?: { data?: { message?: string; detail?: string } };
    message?: string;
  };
  return (
    apiError.response?.data?.message ||
    apiError.response?.data?.detail ||
    apiError.message ||
    ""
  );
}

export default function PhoneCameraDialog({
  open,
  onClose,
  onChanged,
}: PhoneCameraDialogProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const [view, setView] = useState<DialogView>("list");
  const [cameras, setCameras] = useState<PhoneCameraSummary[]>([]);
  const [selected, setSelected] = useState<PhoneCameraSummary | null>(null);
  const [pairing, setPairing] = useState<PhoneCameraPairingResponse | null>(
    null,
  );
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const fetchCameras = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const response = await axios.get<PhoneCameraList>("phone_camera");
      setCameras(response.data.cameras);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    setView("list");
    setSelected(null);
    setPairing(null);
    setName("");
    setConfirmAction(null);
    fetchCameras();
  }, [open, fetchCameras]);

  const replaceCamera = useCallback((camera: PhoneCameraSummary) => {
    setCameras((current) => {
      const next = current.filter((item) => item.camera !== camera.camera);
      return [...next, camera].sort((a, b) => a.camera.localeCompare(b.camera));
    });
    setSelected(camera);
  }, []);

  const handleCopy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        toast.success(t("phoneCamera.copied"));
      } catch {
        toast.error(t("phoneCamera.copyError"));
      }
    },
    [t],
  );

  const handleCreate = useCallback(async () => {
    const cameraName = name.trim();
    if (!cameraName) {
      return;
    }

    setBusy(true);
    try {
      const response = await axios.post<PhoneCameraCreateResponse>(
        "phone_camera",
        {
          name: cameraName,
        },
      );
      replaceCamera(response.data.camera);
      setPairing(response.data);
      setView("pairing");
      onChanged?.();
      toast.success(t("phoneCamera.createSuccess"));
    } catch (error) {
      toast.error(t("phoneCamera.createError"), {
        description: errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  }, [name, onChanged, replaceCamera, t]);

  const handleRepair = useCallback(async () => {
    if (!selected) {
      return;
    }

    setBusy(true);
    try {
      const response = await axios.post<PhoneCameraPairingResponse>(
        `phone_camera/${selected.camera}/pairing`,
      );
      replaceCamera(response.data.camera);
      setPairing(response.data);
      setView("pairing");
      toast.success(t("phoneCamera.rePairSuccess"));
    } catch (error) {
      toast.error(t("phoneCamera.pairError"), {
        description: errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  }, [replaceCamera, selected, t]);

  const handleConfirm = useCallback(async () => {
    if (!selected || !confirmAction) {
      return;
    }

    const action = confirmAction;
    setConfirmAction(null);
    setBusy(true);

    try {
      if (action === "revoke") {
        const response = await axios.post<{ camera: PhoneCameraSummary }>(
          `phone_camera/${selected.camera}/revoke`,
        );
        replaceCamera(response.data.camera);
        toast.success(t("phoneCamera.revokeSuccess"));
      } else {
        await axios.delete(`phone_camera/${selected.camera}`);
        setSelected(null);
        setPairing(null);
        setView("list");
        await fetchCameras();
        onChanged?.();
        toast.success(t("phoneCamera.deleteSuccess"));
      }
    } catch (error) {
      toast.error(
        action === "revoke"
          ? t("phoneCamera.revokeError")
          : t("phoneCamera.deleteError"),
        { description: errorMessage(error) },
      );
    } finally {
      setBusy(false);
    }
  }, [confirmAction, fetchCameras, onChanged, replaceCamera, selected, t]);

  const statusLabel = useMemo(() => {
    if (!selected) {
      return "";
    }
    if (selected.online) {
      return t("phoneCamera.online");
    }
    return selected.never_published
      ? t("phoneCamera.neverPublished")
      : t("phoneCamera.offline");
  }, [selected, t]);

  const renderLimits = () => (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
      <p className="mb-2 font-medium">{t("phoneCamera.limitsTitle")}</p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        <li>{t("phoneCamera.limits.foreground")}</li>
        <li>{t("phoneCamera.limits.background")}</li>
        <li>{t("phoneCamera.limits.tls")}</li>
        <li>{t("phoneCamera.limits.webrtc")}</li>
        <li>{t("phoneCamera.limits.h264")}</li>
      </ul>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="scrollbar-container max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("phoneCamera.title")}</DialogTitle>
          <DialogDescription>{t("phoneCamera.description")}</DialogDescription>
        </DialogHeader>

        {view === "list" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="select"
                className="flex items-center gap-2"
                onClick={() => {
                  setName("");
                  setView("create");
                }}
              >
                <LuPlus className="h-4 w-4" />
                {t("phoneCamera.add")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={fetchCameras}
                disabled={loading}
                aria-label={t("phoneCamera.refresh")}
              >
                <LuRefreshCcw className="h-4 w-4" />
              </Button>
            </div>

            {loading && (
              <div className="flex justify-center py-8">
                <ActivityIndicator />
              </div>
            )}

            {!loading && loadError && (
              <div className="rounded-lg border border-destructive/40 p-4 text-sm">
                <p>{t("phoneCamera.loadError")}</p>
                <Button variant="link" onClick={fetchCameras} className="px-0">
                  {t("phoneCamera.refresh")}
                </Button>
              </div>
            )}

            {!loading && !loadError && cameras.length === 0 && (
              <p className="rounded-lg bg-secondary p-4 text-sm text-muted-foreground">
                {t("phoneCamera.empty")}
              </p>
            )}

            {!loading && !loadError && cameras.length > 0 && (
              <div className="space-y-2">
                {cameras.map((camera) => (
                  <div
                    key={camera.camera}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/60 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{camera.camera}</p>
                      <p className="text-sm text-muted-foreground">
                        {camera.online
                          ? t("phoneCamera.online")
                          : camera.never_published
                            ? t("phoneCamera.neverPublished")
                            : t("phoneCamera.offline")}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant="select"
                        onClick={() => {
                          setSelected(camera);
                          setView("detail");
                        }}
                      >
                        {t("phoneCamera.manage")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelected(camera);
                          setView("detail");
                        }}
                      >
                        {t("phoneCamera.pair")}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {renderLimits()}
          </div>
        )}

        {view === "create" && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="phone-camera-name">
                {t("phoneCamera.nameLabel")}
              </Label>
              <Input
                id="phone-camera-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("phoneCamera.namePlaceholder")}
                maxLength={64}
                autoFocus
              />
              <p className="text-sm text-muted-foreground">
                {t("phoneCamera.nameHint")}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setView("list")}>
                {t("phoneCamera.cancel")}
              </Button>
              <Button
                variant="select"
                onClick={handleCreate}
                disabled={busy || !name.trim()}
              >
                {busy ? t("phoneCamera.creating") : t("phoneCamera.create")}
              </Button>
            </div>
          </div>
        )}

        {view === "pairing" && pairing && (
          <div className="space-y-4">
            <div>
              <h3 className="font-medium">{t("phoneCamera.pairingTitle")}</h3>
              <p className="text-sm text-muted-foreground">
                {t("phoneCamera.pairingDescription")}
              </p>
            </div>

            <div className="space-y-2 rounded-lg bg-secondary p-4">
              <p className="text-sm text-muted-foreground">
                {t("phoneCamera.pairingCode")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-2xl font-semibold tracking-[0.2em]">
                  {pairing.pairing_code}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1"
                  onClick={() => handleCopy(pairing.pairing_code)}
                >
                  <LuCopy className="h-4 w-4" />
                  {t("phoneCamera.copyCode")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("phoneCamera.pairingCodeExpires", {
                  time: formatUnixTimestampToDateTime(
                    pairing.pairing_expires_at,
                  ),
                })}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {t("phoneCamera.pairingLink")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-secondary p-2 text-xs">
                  {pairingLink(pairing.camera.camera, pairing.pairing_code)}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1"
                  onClick={() =>
                    handleCopy(
                      pairingLink(pairing.camera.camera, pairing.pairing_code),
                    )
                  }
                >
                  <LuCopy className="h-4 w-4" />
                  {t("phoneCamera.copyLink")}
                </Button>
              </div>
            </div>

            <Button
              variant="select"
              className="flex items-center gap-2"
              onClick={() =>
                window.open(
                  pairingLink(pairing.camera.camera, pairing.pairing_code),
                  "_blank",
                  "noopener,noreferrer",
                )
              }
            >
              <LuExternalLink className="h-4 w-4" />
              {t("phoneCamera.openPairingPage")}
            </Button>

            {renderLimits()}

            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setView("detail");
                  setPairing(null);
                }}
              >
                {t("phoneCamera.manage")}
              </Button>
              <Button variant="select" onClick={onClose}>
                {t("phoneCamera.done")}
              </Button>
            </div>
          </div>
        )}

        {view === "detail" && selected && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">{selected.camera}</h3>
              <span
                className={
                  selected.online
                    ? "flex items-center gap-1 text-sm text-green-500"
                    : "text-sm text-muted-foreground"
                }
              >
                {selected.online && <LuCheck className="h-4 w-4" />}
                {statusLabel}
              </span>
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg bg-secondary p-4 text-sm">
              <dt className="text-muted-foreground">
                {t("phoneCamera.lastPublished")}
              </dt>
              <dd>
                {selected.last_publish_at
                  ? formatUnixTimestampToDateTime(selected.last_publish_at)
                  : t("phoneCamera.neverPublished")}
              </dd>
              <dt className="text-muted-foreground">
                {t("phoneCamera.paired")}
              </dt>
              <dd>
                {selected.paired
                  ? t("phoneCamera.paired")
                  : t("phoneCamera.notPaired")}
              </dd>
              <dt className="text-muted-foreground">
                {t("phoneCamera.version")}
              </dt>
              <dd>{selected.version}</dd>
            </dl>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="select"
                onClick={handleRepair}
                disabled={busy}
                className="flex items-center gap-2"
              >
                <LuRefreshCcw className="h-4 w-4" />
                {busy ? t("phoneCamera.working") : t("phoneCamera.rePair")}
              </Button>
              <Button
                variant="outline"
                onClick={() => setConfirmAction("revoke")}
                disabled={busy}
              >
                {t("phoneCamera.revoke")}
              </Button>
              <Button
                variant="destructive"
                onClick={() => setConfirmAction("delete")}
                disabled={busy}
                className="flex items-center gap-2"
              >
                <LuTrash2 className="h-4 w-4" />
                {t("phoneCamera.delete")}
              </Button>
            </div>

            {renderLimits()}

            <div className="flex justify-end">
              <Button
                variant="ghost"
                onClick={() => {
                  setSelected(null);
                  setView("list");
                  fetchCameras();
                }}
              >
                {t("phoneCamera.back")}
              </Button>
            </div>
          </div>
        )}

        <AlertDialog
          open={confirmAction !== null}
          onOpenChange={(next) => !next && setConfirmAction(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirmAction === "delete"
                  ? t("phoneCamera.deleteConfirmTitle")
                  : t("phoneCamera.revokeConfirmTitle")}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirmAction === "delete"
                  ? t("phoneCamera.deleteConfirmDescription")
                  : t("phoneCamera.revokeConfirmDescription")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("phoneCamera.cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={handleConfirm}>
                {t("phoneCamera.confirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

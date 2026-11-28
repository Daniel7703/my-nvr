import StepIndicator from "@/components/indicators/StepIndicator";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import ImageEntry from "@/components/input/ImageEntry";
import TextEntry from "@/components/input/TextEntry";
import {
  MobilePage,
  MobilePageContent,
  MobilePageDescription,
  MobilePageHeader,
  MobilePageTitle,
} from "@/components/mobile/MobilePage";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import LivePlayer from "@/components/player/LivePlayer";
import useCameraLiveMode from "@/hooks/use-camera-live-mode";
import { cn } from "@/lib/utils";
import { FrigateConfig } from "@/types/frigateConfig";
import {
  captureSnapshotFromContainer,
  fetchCameraSnapshot,
  snapshotToFile,
  type SnapshotResponse,
} from "@/utils/snapshotUtil";
import axios from "axios";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isDesktop } from "react-device-detect";
import { Trans, useTranslation } from "react-i18next";
import { LuExternalLink } from "react-icons/lu";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import useSWR from "swr";
import { useDocDomain } from "@/hooks/use-doc-domain";

const STEPS = ["steps.faceName", "steps.uploadFace", "steps.nextSteps"];

type CreateFaceWizardDialogProps = {
  open: boolean;
  setOpen: (open: boolean) => void;
  onFinish: () => void;
};
export default function CreateFaceWizardDialog({
  open,
  setOpen,
  onFinish,
}: CreateFaceWizardDialogProps) {
  const { t } = useTranslation("views/faceLibrary");
  const { getLocaleDocUrl } = useDocDomain();
  // wizard

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");

  // face sample source
  const [source, setSource] = useState<"upload" | "camera">("upload");
  const [camera, setCamera] = useState("");
  const [snapshot, setSnapshot] = useState<SnapshotResponse | null>(null);
  const [snapshotSource, setSnapshotSource] = useState<
    "player" | "fallback" | null
  >(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [liveError, setLiveError] = useState(false);
  const captureId = useRef(0);
  const captureAbortRef = useRef<AbortController | null>(null);
  const liveContainerRef = useRef<HTMLDivElement | null>(null);

  const { data: config } = useSWR<FrigateConfig>("config");

  const cameras = useMemo(
    () => Object.keys(config?.cameras ?? {}).sort((a, b) => a.localeCompare(b)),
    [config],
  );

  const selectedCamera = camera ? config?.cameras[camera] : undefined;
  const streamName = selectedCamera
    ? (Object.values(selectedCamera.live.streams ?? {})[0] ?? "")
    : "";
  const liveCameras = useMemo(
    () => (selectedCamera ? [selectedCamera] : []),
    [selectedCamera],
  );
  const activeStreams = useMemo(
    () => (camera && streamName ? { [camera]: streamName } : {}),
    [camera, streamName],
  );
  const { preferredLiveModes } = useCameraLiveMode(
    liveCameras,
    true,
    activeStreams,
  );
  const preferredLiveMode = camera ? preferredLiveModes[camera] : undefined;
  const liveAspectRatio = useMemo(() => {
    const detect = selectedCamera?.detect;
    if (!detect?.width || !detect?.height) {
      return 16 / 9;
    }
    const ratio = detect.width / detect.height;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
  }, [selectedCamera]);

  useEffect(() => {
    if (cameras.length === 0) {
      if (camera) setCamera("");
      return;
    }
    if (!camera || !cameras.includes(camera)) {
      setCamera(cameras[0]);
    }
  }, [cameras, camera]);

  const resetCaptureState = useCallback(() => {
    captureAbortRef.current?.abort();
    captureAbortRef.current = null;
    captureId.current += 1;
    setSnapshot(null);
    setSnapshotSource(null);
    setIsCapturing(false);
    setLiveError(false);
  }, []);

  const handleReset = useCallback(() => {
    resetCaptureState();
    setStep(0);
    setName("");
    setSource("upload");
    setCamera("");
    setIsSaving(false);
    setOpen(false);
  }, [resetCaptureState, setOpen]);

  // data handling

  const onUploadImage = useCallback(
    async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      try {
        const resp = await axios.post(`faces/${name}/register`, formData, {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        });
        if (resp.status == 200) {
          setStep(2);
          toast.success(t("toast.success.uploadedImage"), {
            position: "top-center",
          });
          return true;
        }
        return false;
      } catch (error) {
        const data = axios.isAxiosError(error)
          ? error.response?.data
          : undefined;
        const errorMessage = data?.message || data?.detail || "Unknown error";
        toast.error(t("toast.error.uploadingImageFailed", { errorMessage }), {
          position: "top-center",
        });
        return false;
      }
    },
    [name, t],
  );

  const capture = useCallback(async () => {
    if (!camera) return;

    const controller = new AbortController();
    captureAbortRef.current?.abort();
    captureAbortRef.current = controller;
    const requestId = ++captureId.current;
    setIsCapturing(true);

    const fromPlayer = await captureSnapshotFromContainer(
      liveContainerRef.current,
    );

    // Ignore a response that arrived after the camera changed or a reset.
    if (requestId !== captureId.current) return;

    if (fromPlayer.success) {
      if (captureAbortRef.current === controller) {
        captureAbortRef.current = null;
      }
      setSnapshot(fromPlayer.data);
      setSnapshotSource("player");
      setIsCapturing(false);
      return;
    }

    // The player may still be connecting or using WebGL. Fall back to the
    // camera's latest snapshot so capture still works while the stream warms up.
    const fallback = await fetchCameraSnapshot(camera, controller.signal);

    if (requestId !== captureId.current) return;

    if (captureAbortRef.current === controller) {
      captureAbortRef.current = null;
    }
    setIsCapturing(false);
    if (fallback.success) {
      setSnapshot(fallback.data);
      setSnapshotSource("fallback");
      return;
    }

    setSnapshot(null);
    setSnapshotSource(null);
    toast.error(
      t("toast.error.snapshotFailed", { errorMessage: fallback.error }),
      { position: "top-center" },
    );
  }, [camera, t]);

  const retake = useCallback(() => {
    resetCaptureState();
  }, [resetCaptureState]);

  // Stop playback and discard the frozen frame when leaving the camera step,
  // switching to upload, or closing the wizard.
  useEffect(() => {
    if (!open || step !== 1 || source !== "camera") {
      resetCaptureState();
    }
  }, [open, step, source, resetCaptureState]);

  useEffect(
    () => () => {
      captureAbortRef.current?.abort();
    },
    [],
  );

  const saveSnapshot = useCallback(async () => {
    if (!snapshot) return;

    setIsSaving(true);
    const file = snapshotToFile(snapshot, `face-sample-${camera || "camera"}`);
    await onUploadImage(file);
    setIsSaving(false);
  }, [snapshot, camera, onUploadImage]);

  // layout

  const Overlay = isDesktop ? Dialog : MobilePage;
  const Content = isDesktop ? DialogContent : MobilePageContent;
  const Header = isDesktop ? DialogHeader : MobilePageHeader;
  const Title = isDesktop ? DialogTitle : MobilePageTitle;
  const Description = isDesktop ? DialogDescription : MobilePageDescription;

  return (
    <Overlay
      open={open}
      onOpenChange={(open) => {
        if (!open) {
          handleReset();
        }
      }}
    >
      <Content
        className={cn(
          "flex flex-col gap-4",
          isDesktop ? (step == 0 ? "max-w-xl" : "max-w-3xl") : "p-4",
        )}
      >
        <StepIndicator
          steps={STEPS}
          currentStep={step}
          translationNameSpace="views/faceLibrary"
          className="mb-4 justify-start"
          variant="dots"
        />
        <Header>
          <Title>{t("button.addFace")}</Title>
          {isDesktop && <Description>{t("description.addFace")}</Description>}
        </Header>

        {step == 0 && (
          <TextEntry
            placeholder={t("description.placeholder")}
            onSave={(name) => {
              setName(name);
              setStep(1);
            }}
            regexPattern={/^[\p{L}\p{N}\s'_-]{1,50}$/u}
            regexErrorMessage={t("description.invalidName")}
            forbiddenPattern={/#/}
            forbiddenErrorMessage={t("description.nameCannotContainHash")}
          >
            <div className="flex flex-col-reverse gap-2 py-2 sm:flex-row sm:justify-end">
              <Button variant="select" type="submit">
                {t("button.next", { ns: "common" })}
              </Button>
            </div>
          </TextEntry>
        )}
        {step == 1 && (
          <>
            <div className="px-8 py-2 text-center text-sm text-secondary-foreground">
              {t("steps.description.uploadFace", { name })}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={source === "upload" ? "select" : "outline"}
                onClick={() => {
                  resetCaptureState();
                  setSource("upload");
                }}
              >
                {t("steps.sourceUpload")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={source === "camera" ? "select" : "outline"}
                onClick={() => {
                  resetCaptureState();
                  setSource("camera");
                }}
              >
                {t("steps.sourceCamera")}
              </Button>
            </div>
            {source === "upload" ? (
              <ImageEntry onSave={onUploadImage}>
                <div className="flex flex-col-reverse gap-2 py-2 sm:flex-row sm:justify-end">
                  <Button variant="select" type="submit">
                    {t("button.next", { ns: "common" })}
                  </Button>
                </div>
              </ImageEntry>
            ) : (
              <div className="space-y-3">
                {cameras.length === 0 ? (
                  <div className="rounded-lg bg-secondary p-4 text-center text-sm text-secondary-foreground">
                    {t("steps.noCameras")}
                  </div>
                ) : (
                  <>
                    <Select
                      value={camera}
                      onValueChange={(value) => {
                        resetCaptureState();
                        setCamera(value);
                      }}
                    >
                      <SelectTrigger id="face-sample-camera">
                        <SelectValue placeholder={t("steps.selectCamera")} />
                      </SelectTrigger>
                      <SelectContent>
                        {cameras.map((cameraName) => (
                          <SelectItem key={cameraName} value={cameraName}>
                            {cameraName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div
                      ref={liveContainerRef}
                      data-testid="face-sample-live"
                      className="relative mx-auto flex max-h-[60vh] w-full items-center justify-center overflow-hidden rounded-lg bg-black sm:max-h-none"
                      style={{ aspectRatio: liveAspectRatio }}
                    >
                      {snapshot ? (
                        <img
                          src={snapshot.dataUrl}
                          alt={t("steps.capturePreviewAlt")}
                          data-testid="face-sample-frozen"
                          className="size-full object-contain"
                        />
                      ) : selectedCamera && streamName && preferredLiveMode ? (
                        <div
                          data-testid="face-sample-player"
                          className="size-full"
                        >
                          <LivePlayer
                            key={`${camera}-${streamName}`}
                            className="size-full"
                            cameraConfig={selectedCamera}
                            streamName={streamName}
                            preferredLiveMode={preferredLiveMode}
                            showStillWithoutActivity={false}
                            playAudio={false}
                            playInBackground={false}
                            useWebGL={false}
                            onPlaybackStart={() => setLiveError(false)}
                            onError={() => setLiveError(true)}
                          />
                        </div>
                      ) : (
                        <ActivityIndicator className="w-full [.bg-black_&]:text-white" />
                      )}
                      {snapshot && snapshotSource === "fallback" && (
                        <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-2 py-0.5 text-xs text-white">
                          {t("steps.fallbackSnapshot")}
                        </div>
                      )}
                      {!snapshot && !liveError && (
                        <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
                          {t("steps.livePreview")}
                        </div>
                      )}
                      {!snapshot && liveError && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-center text-xs text-white">
                          {t("steps.liveStreamUnavailable")}
                        </div>
                      )}
                      {!snapshot && isCapturing && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                          <ActivityIndicator className="[.bg-black_&]:text-white" />
                        </div>
                      )}
                    </div>
                    {!snapshot && !preferredLiveMode && (
                      <p className="text-xs text-secondary-foreground">
                        {t("steps.preparingLive")}
                      </p>
                    )}
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          if (snapshot) {
                            retake();
                          } else {
                            void capture();
                          }
                        }}
                        disabled={
                          !camera ||
                          isCapturing ||
                          (!snapshot && !preferredLiveMode)
                        }
                      >
                        {isCapturing ? (
                          <ActivityIndicator size={14} />
                        ) : snapshot ? (
                          t("steps.retake")
                        ) : (
                          t("steps.capture")
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="select"
                        onClick={() => void saveSnapshot()}
                        disabled={!snapshot || isCapturing || isSaving}
                      >
                        {isSaving ? (
                          <ActivityIndicator size={14} />
                        ) : (
                          t("steps.saveSnapshot")
                        )}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
        {step == 2 && (
          <div className="mt-2">
            {t("toast.success.addFaceLibrary", { name })}
            <p className="py-4 text-sm text-primary-variant">
              <ul className="list-inside list-disc">
                <Trans ns="views/faceLibrary">
                  createFaceLibrary.nextSteps
                </Trans>
              </ul>
            </p>
            <div className="my-2 flex items-center text-sm text-primary">
              <Link
                to={getLocaleDocUrl("configuration/face_recognition")}
                target="_blank"
                rel="noopener noreferrer"
                className="inline"
              >
                {t("readTheDocumentation", { ns: "common" })}
                <LuExternalLink className="ml-2 inline-flex size-3" />
              </Link>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="select"
                onClick={() => {
                  onFinish();
                  handleReset();
                }}
              >
                {t("button.done", { ns: "common" })}
              </Button>
            </div>
          </div>
        )}
      </Content>
    </Overlay>
  );
}

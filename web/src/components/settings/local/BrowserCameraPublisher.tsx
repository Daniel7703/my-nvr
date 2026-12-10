import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuPlay, LuSquare } from "react-icons/lu";

import ActivityIndicator from "@/components/indicators/activity-indicator";
import { Button } from "@/components/ui/button";
import {
  offerHasH264,
  mediaCaptureErrorCode,
  preferredVideoCodecs,
  requestBrowserCamera,
  waitForIceGathering,
} from "@/utils/whipPublish";

type BrowserCameraPublisherProps = {
  camera: string;
  token: string;
  publishPath: string;
  expiresAt?: number;
  onDone: () => void;
};

type PublishState = "idle" | "starting" | "publishing" | "stopped" | "error";

export default function BrowserCameraPublisher({
  camera,
  token,
  publishPath,
  expiresAt,
  onDone,
}: BrowserCameraPublisherProps) {
  const { t } = useTranslation(["views/settings"]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const statsTimer = useRef<number | null>(null);
  const [state, setState] = useState<PublishState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  const stop = useCallback(() => {
    if (statsTimer.current !== null) {
      window.clearInterval(statsTimer.current);
      statsTimer.current = null;
    }
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStats(null);
    setState("stopped");
  }, []);

  useEffect(() => {
    return () => {
      if (statsTimer.current !== null) {
        window.clearInterval(statsTimer.current);
      }
      pcRef.current?.close();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const collectStats = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc) return;

    let report: RTCStatsReport;
    try {
      report = await pc.getStats();
    } catch {
      return;
    }

    let outbound: Record<string, unknown> | undefined;
    report.forEach((entry) => {
      if (entry.type === "outbound-rtp" && entry.kind === "video") {
        outbound = entry as Record<string, unknown>;
      }
    });
    if (!outbound) return;

    const width = outbound.frameWidth as number | undefined;
    const height = outbound.frameHeight as number | undefined;
    const frames = outbound.framesPerSecond as number | undefined;
    const bits = outbound.bytesSent as number | undefined;

    setStats(
      [
        width && height ? `${width}x${height}` : null,
        frames ? `${Math.round(frames)} fps` : null,
        bits !== undefined
          ? `${Math.max(0, Math.round((bits * 8) / 1000))} kbps`
          : null,
      ]
        .filter(Boolean)
        .join(" · ") || null,
    );
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setState("starting");

    try {
      const media = await requestBrowserCamera();
      streamRef.current = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        videoRef.current.play().catch(() => {});
      }

      const track = media.getVideoTracks()[0];
      if (!track) {
        throw new Error(t("cameraWizard.browserCamera.noTrack"));
      }

      const pc = new RTCPeerConnection({ iceServers: [] });
      pcRef.current = pc;
      const transceiver = pc.addTransceiver(track, {
        direction: "sendonly",
        streams: [media],
      });
      const codecs = preferredVideoCodecs();
      if (codecs) {
        try {
          transceiver.setCodecPreferences(codecs);
        } catch {
          // The SDP check below still refuses VP8/VP9-only sessions.
        }
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc);
      const sdp = pc.localDescription?.sdp;
      if (!sdp || !offerHasH264(sdp)) {
        throw new Error(t("cameraWizard.browserCamera.h264Required"));
      }

      if (document.hidden) {
        throw new Error(t("cameraWizard.browserCamera.hiddenWarning"));
      }

      const response = await fetch(publishPath, {
        method: "POST",
        headers: {
          "Content-Type": "application/sdp",
          Accept: "application/sdp",
          "X-Local-Camera-Token": token,
        },
        body: sdp,
      });

      if (response.status === 401) {
        throw new Error(t("cameraWizard.browserCamera.tokenExpired"));
      }
      if (response.status === 403) {
        throw new Error(t("cameraWizard.browserCamera.publisherConflict"));
      }
      if (!response.ok) {
        const detail = (await response.text()).trim();
        throw new Error(
          t("cameraWizard.browserCamera.publishFailed", {
            status: response.status,
            detail: detail.slice(0, 200),
          }),
        );
      }

      const answer = await response.text();
      if (!answer || !/^v=0/m.test(answer)) {
        throw new Error(t("cameraWizard.browserCamera.invalidAnswer"));
      }
      await pc.setRemoteDescription({ type: "answer", sdp: answer });
      setState("publishing");
      statsTimer.current = window.setInterval(collectStats, 2000);
    } catch (publishError) {
      const message =
        publishError instanceof DOMException
          ? t(
              `cameraWizard.browserCamera.${mediaCaptureErrorCode(publishError)}`,
            )
          : (publishError as Error).message;
      setError(message);
      setState("error");
      stop();
      setState("error");
    }
  }, [collectStats, publishPath, t, token, stop]);

  const expired = expiresAt ? expiresAt * 1000 <= Date.now() : false;

  return (
    <div className="space-y-4" data-testid="browser-camera-publisher">
      <div className="text-sm text-muted-foreground">
        {t("cameraWizard.browserCamera.publisherDescription", { camera })}
      </div>

      <video
        ref={videoRef}
        muted
        playsInline
        className="max-h-64 w-full rounded-md bg-black object-contain"
      />

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">
          {state === "publishing"
            ? t("cameraWizard.browserCamera.statusPublishing")
            : state === "starting"
              ? t("cameraWizard.browserCamera.statusStarting")
              : state === "stopped"
                ? t("cameraWizard.browserCamera.statusStopped")
                : state === "error"
                  ? t("cameraWizard.browserCamera.statusError")
                  : t("cameraWizard.browserCamera.statusIdle")}
        </span>
        {stats && <span className="text-muted-foreground">{stats}</span>}
        {hidden && state === "publishing" && (
          <span className="text-danger">
            {t("cameraWizard.browserCamera.hiddenWarning")}
          </span>
        )}
      </div>

      {error && (
        <div className="text-sm text-danger" role="alert">
          {error}
        </div>
      )}
      {expired && (
        <div className="text-sm text-danger" role="alert">
          {t("cameraWizard.browserCamera.tokenExpired")}
        </div>
      )}

      <div className="flex gap-2">
        {(state === "idle" || state === "stopped" || state === "error") && (
          <Button type="button" onClick={start} disabled={expired}>
            <LuPlay className="mr-2 size-4" />
            {t("cameraWizard.browserCamera.startPublishing")}
          </Button>
        )}
        {state === "starting" && (
          <Button type="button" disabled>
            <ActivityIndicator className="mr-2 size-4" />
            {t("cameraWizard.browserCamera.statusStarting")}
          </Button>
        )}
        {state === "publishing" && (
          <Button type="button" variant="outline" onClick={stop}>
            <LuSquare className="mr-2 size-4" />
            {t("cameraWizard.browserCamera.stopPublishing")}
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={onDone}>
          {t("cameraWizard.browserCamera.done")}
        </Button>
      </div>
    </div>
  );
}

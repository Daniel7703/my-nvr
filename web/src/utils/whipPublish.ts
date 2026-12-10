export const ICE_GATHER_TIMEOUT_MS = 3000;

export function isSecureBrowserContext(): boolean {
  return window.isSecureContext;
}

export function mediaCaptureAvailable(): boolean {
  return !!navigator.mediaDevices?.getUserMedia;
}

export function preferredVideoCodecs(): RTCRtpCodec[] | null {
  const capabilities = RTCRtpSender.getCapabilities("video");

  if (!capabilities?.codecs) {
    return null;
  }

  const usable = capabilities.codecs.filter((codec) =>
    /video\/H264|video\/rtx/i.test(codec.mimeType),
  );
  return usable.length > 0 ? usable : null;
}

export function offerHasH264(sdp: string): boolean {
  return /m=video[^\r\n]*\r\n(?:a=[^\r\n]*\r\n)*?a=rtpmap:\d+ H264\/90000/i.test(
    sdp,
  );
}

export function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = ICE_GATHER_TIMEOUT_MS,
): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);

    pc.addEventListener("icegatheringstatechange", onChange);
    onChange();
  });
}

export type MediaCaptureErrorCode =
  "permissionDenied" | "noCamera" | "cameraInUse" | "captureFailed";

export function mediaCaptureErrorCode(error: unknown): MediaCaptureErrorCode {
  const name = (error as { name?: string } | null)?.name;

  if (name === "NotAllowedError" || name === "SecurityError") {
    return "permissionDenied";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "noCamera";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "cameraInUse";
  }

  return "captureFailed";
}

export async function requestBrowserCamera(
  width = 1280,
  height = 720,
  frameRate = 10,
): Promise<MediaStream> {
  if (!isSecureBrowserContext()) {
    throw new Error("Camera publishing requires HTTPS or localhost.");
  }
  if (!mediaCaptureAvailable()) {
    throw new Error("This browser does not expose camera capture.");
  }

  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: frameRate },
    },
  });
}

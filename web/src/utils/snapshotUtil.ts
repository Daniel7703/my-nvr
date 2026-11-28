import { baseUrl } from "@/api/baseUrl";

export type SnapshotResponse = {
  dataUrl: string;
  blob: Blob;
  contentType: string;
};

export type SnapshotResult =
  | {
      success: true;
      data: SnapshotResponse;
    }
  | {
      success: false;
      error: string;
    };

export const SNAPSHOT_TIMEOUT_MS = 10_000;

export async function fetchCameraSnapshot(
  name: string,
  signal?: AbortSignal,
): Promise<SnapshotResult> {
  const url = `${baseUrl}api/${encodeURIComponent(name)}/latest.jpg`;
  const controller = new AbortController();
  let timedOut = false;

  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener("abort", abortFromCaller, { once: true });
  }

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, SNAPSHOT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        success: false,
        error: `Snapshot request failed with status ${response.status}`,
      };
    }

    const blob = await response.blob();

    if (!blob || blob.size === 0) {
      return {
        success: false,
        error: "Snapshot response was empty",
      };
    }

    const dataUrl = await blobToDataUrl(blob);
    const contentType = response.headers.get("content-type") ?? `image/jpeg`;

    return {
      success: true,
      data: {
        dataUrl,
        blob,
        contentType,
      },
    };
  } catch (error) {
    if (timedOut) {
      return { success: false, error: "Snapshot request timed out" };
    }
    if (signal?.aborted) {
      return { success: false, error: "Snapshot request was cancelled" };
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error occurred",
    };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to convert blob to data URL"));
      }
    };

    reader.onerror = () => {
      reject(reader.error ?? new Error("Failed to read snapshot blob"));
    };

    reader.readAsDataURL(blob);
  });
}

export function snapshotToFile(
  snapshot: SnapshotResponse,
  baseName: string,
): File {
  const extension = snapshot.contentType.includes("png") ? "png" : "jpg";
  return new File([snapshot.blob], `${baseName}.${extension}`, {
    type: snapshot.contentType || "image/jpeg",
  });
}

export function downloadSnapshot(dataUrl: string, filename: string): void {
  try {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Failed to download snapshot for ${filename}:`, error);
  }
}

export function generateSnapshotFilename(
  cameraName: string,
  timestampSeconds?: number,
): string {
  // Live snapshots use the current time, while History snapshots pass the
  // playback timestamp so the filename matches the moment being viewed.
  const date =
    typeof timestampSeconds === "number" && Number.isFinite(timestampSeconds)
      ? new Date(timestampSeconds * 1000)
      : new Date();
  const timestamp = date.toISOString().replace(/[:.]/g, "-").slice(0, -5);
  return `${cameraName}_snapshot_${timestamp}.jpg`;
}

export async function grabVideoSnapshot(
  targetVideo?: HTMLVideoElement | null,
): Promise<SnapshotResult> {
  try {
    const videoElement =
      targetVideo ??
      (document.querySelector("#player-container video") as HTMLVideoElement);

    if (!videoElement) {
      return {
        success: false,
        error: "Video element not found",
      };
    }

    const width = videoElement.videoWidth;
    const height = videoElement.videoHeight;

    if (width === 0 || height === 0) {
      return {
        success: false,
        error: "Video element has no dimensions",
      };
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (!context) {
      return {
        success: false,
        error: "Failed to get canvas context",
      };
    }

    context.drawImage(videoElement, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);

    // Convert data URL to blob
    const response = await fetch(dataUrl);
    const blob = await response.blob();

    return {
      success: true,
      data: {
        dataUrl,
        blob,
        contentType: "image/jpeg",
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error occurred",
    };
  }
}

/**
 * Capture the current frame of a live player inside a container.
 *
 * MSE and WebRTC players render a video element, while JSMpeg renders a canvas
 * when WebGL is disabled. Try the video element first, then fall back to the
 * canvas, so the caller can use the same snapshot type for every player mode.
 */
export async function captureSnapshotFromContainer(
  container: HTMLElement | null,
): Promise<SnapshotResult> {
  if (!container) {
    return {
      success: false,
      error: "Snapshot container not found",
    };
  }

  const videoElement = Array.from(container.querySelectorAll("video")).find(
    (element) => element.videoWidth > 0 && element.videoHeight > 0,
  );

  if (videoElement) {
    return grabVideoSnapshot(videoElement);
  }

  const canvasElement = Array.from(container.querySelectorAll("canvas")).find(
    (element) => element.width > 0 && element.height > 0,
  );

  if (!canvasElement) {
    return {
      success: false,
      error: "No playable stream frame found",
    };
  }

  try {
    const dataUrl = canvasElement.toDataURL("image/jpeg", 0.9);

    if (!dataUrl || dataUrl === "data:,") {
      return {
        success: false,
        error: "Captured frame was empty",
      };
    }

    const blob = await (await fetch(dataUrl)).blob();

    if (blob.size === 0) {
      return {
        success: false,
        error: "Captured frame was empty",
      };
    }

    return {
      success: true,
      data: {
        dataUrl,
        blob,
        contentType: "image/jpeg",
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error occurred",
    };
  }
}

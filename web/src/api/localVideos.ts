import axios from "axios";

import type {
  LocalVideoCreateRequest,
  LocalVideoCreateResponse,
  LocalVideoListResponse,
  LocalVideoProbeResponse,
} from "@/types/cameraWizard";

export async function fetchLocalVideos(): Promise<LocalVideoListResponse> {
  const response = await axios.get("local_videos");
  return response.data;
}

export async function probeLocalVideo(
  path: string,
): Promise<LocalVideoProbeResponse> {
  const response = await axios.post("local_videos/probe", { path });
  return response.data;
}

export async function createLocalVideoCamera(
  body: LocalVideoCreateRequest,
): Promise<LocalVideoCreateResponse> {
  const response = await axios.post("local_videos/cameras", body);
  return response.data;
}

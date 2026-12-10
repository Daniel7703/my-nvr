import axios from "axios";

import type {
  LocalCameraCreateRequest,
  LocalCameraCreateResponse,
  LocalCameraDevicesResponse,
  LocalCameraListResponse,
  LocalCameraProbeResponse,
  LocalCameraStatus,
  LocalCameraTokenResponse,
} from "@/types/cameraWizard";

export async function fetchLocalCameraDevices(
  refresh = false,
): Promise<LocalCameraDevicesResponse> {
  const response = await axios.get("local_cameras/devices", {
    params: { refresh },
  });
  return response.data;
}

export async function probeLocalCameraDevice(
  path: string,
): Promise<LocalCameraProbeResponse> {
  const response = await axios.post("local_cameras/probe", { path });
  return response.data;
}

export async function createLocalCamera(
  body: LocalCameraCreateRequest,
): Promise<LocalCameraCreateResponse> {
  const response = await axios.post("local_cameras/cameras", body);
  return response.data;
}

export async function fetchLocalCameras(): Promise<LocalCameraListResponse> {
  const response = await axios.get("local_cameras/cameras");
  return response.data;
}

export async function fetchLocalCamera(
  camera: string,
): Promise<LocalCameraStatus> {
  const response = await axios.get(`local_cameras/cameras/${camera}`);
  return response.data;
}

export async function issueLocalCameraToken(
  camera: string,
): Promise<LocalCameraTokenResponse> {
  const response = await axios.post(
    `local_cameras/cameras/${camera}/publish-token`,
  );
  return response.data;
}

export async function revokeLocalCameraToken(
  camera: string,
): Promise<LocalCameraStatus> {
  const response = await axios.delete(
    `local_cameras/cameras/${camera}/publish-token`,
  );
  return response.data;
}

export async function deleteLocalCamera(camera: string): Promise<void> {
  await axios.delete(`local_cameras/cameras/${camera}`);
}

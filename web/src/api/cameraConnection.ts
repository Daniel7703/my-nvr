import axios from "axios";

import type {
  CameraConnectionDetail,
  CameraConnectionUpdateRequest,
  CameraConnectionUpdateResponse,
  LocalVideoSourceUpdateResponse,
} from "@/types/cameraConnection";

export async function fetchCameraConnection(
  camera: string,
): Promise<CameraConnectionDetail> {
  const response = await axios.get(`cameras/${camera}/connection`);
  return response.data;
}

export async function fetchCameraConnectionRaw(
  camera: string,
): Promise<CameraConnectionDetail> {
  const response = await axios.get(`cameras/${camera}/connection/raw`);
  return response.data;
}

export async function updateCameraConnection(
  camera: string,
  body: CameraConnectionUpdateRequest,
): Promise<CameraConnectionUpdateResponse> {
  const response = await axios.put(`cameras/${camera}/connection`, body);
  return response.data;
}

export async function updateLocalVideoCameraSource(
  camera: string,
  path: string,
): Promise<LocalVideoSourceUpdateResponse> {
  const response = await axios.put(`local_videos/cameras/${camera}/source`, {
    path,
  });
  return response.data;
}

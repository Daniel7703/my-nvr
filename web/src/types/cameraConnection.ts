export type CameraConnectionSourceType =
  | "network"
  | "local_video_file"
  | "local_video_directory"
  | "device"
  | "browser"
  | "phone"
  | "custom";

export type CameraConnectionInput = {
  path: string;
  roles: string[];
  restream: boolean;
  restream_name: string | null;
  editable: boolean;
};

export type CameraGo2rtcStream = {
  name: string;
  source_type: string;
  source: string[];
  shared: boolean;
  cameras: string[];
  editable: boolean;
};

export type CameraConnectionStatus = {
  configured: boolean;
  online: boolean | null;
  last_publish_at: number | null;
  never_published: boolean;
  error: string | null;
  paired?: boolean;
  pairing_active?: boolean;
  pairing_expires_at?: number | null;
};

export type CameraConnectionCapabilities = {
  edit_source: boolean;
  read_only: boolean;
  credentials: boolean;
  clear_credential: boolean;
  manage_pairing: boolean;
  manage_publish: boolean;
  requires_restart: boolean;
};

export type CameraConnectionDetail = {
  camera: string;
  source_type: CameraConnectionSourceType;
  upstream: string | null;
  inputs: CameraConnectionInput[];
  go2rtc_stream: CameraGo2rtcStream | null;
  webui_url: string | null;
  onvif_host: string | null;
  status: CameraConnectionStatus;
  capabilities: CameraConnectionCapabilities;
};

export type CameraConnectionUpdateRequest = {
  source: string;
  input_index?: number;
  confirm_probe_failure?: boolean;
  clear_credential?: boolean;
};

export type CameraConnectionUpdateResponse = {
  success: boolean;
  applied: boolean;
  restart_required: boolean;
  warnings: string[];
  camera: CameraConnectionDetail;
  go2rtc_restarted?: boolean;
};

export type LocalVideoSourceUpdateResponse = {
  success: boolean;
  applied: boolean;
  source_type: "file" | "directory";
  source_path: string;
  playlist: string;
  restart_required: boolean;
  message?: string;
};

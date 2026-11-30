export type PhoneCameraSummary = {
  camera: string;
  version: number;
  configured: boolean;
  online: boolean;
  paired: boolean;
  pairing_active: boolean;
  pairing_expires_at: number | null;
  last_publish_at: number | null;
  never_published: boolean;
};

export type PhoneCameraList = {
  cameras: PhoneCameraSummary[];
};

export type PhoneCameraPairingResponse = {
  success: boolean;
  camera: PhoneCameraSummary;
  pairing_code: string;
  pairing_expires_at: number;
};

export type PhoneCameraCreateResponse = PhoneCameraPairingResponse;

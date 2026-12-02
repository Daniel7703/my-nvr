export type TrackedTargetKind = "face" | "plate";
export type TrackedTargetMatchMode = "exact" | "fuzzy";

export type TrackedTarget = {
  id: string;
  name: string;
  kind: TrackedTargetKind;
  enabled: boolean;
  cameras: string[];
  face_name?: string | null;
  plate_pattern?: string | null;
  match_mode: TrackedTargetMatchMode;
  match_distance?: number | null;
  cooldown: number;
  notify: boolean;
  thumbnail_path?: string | null;
  notes?: string | null;
  created_at: number;
  updated_at: number;
};

export type TrackedTargetHit = {
  id: string;
  target_id: string;
  camera: string;
  event_id?: string | null;
  object_id?: string | null;
  kind: TrackedTargetKind;
  value: string;
  score?: number | null;
  snapshot_path?: string | null;
  timestamp: number;
};

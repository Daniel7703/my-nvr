export type TrackedTargetKind = "face" | "plate";
export type TrackedTargetMatchMode = "exact" | "fuzzy";

export type TrackedTargetCandidate = {
  kind: TrackedTargetKind;
  box: [number, number, number, number];
  normalized_box: [number, number, number, number];
  selection_box: [number, number, number, number];
  confidence: number;
  score: number;
  sharpness: number;
  exposure: number;
  crop_width: number;
  crop_height: number;
  crop?: string | null;
};

export type TrackedTargetCandidateFrame = {
  frame_time: number;
  stream_type?: string | null;
  width: number;
  height: number;
  score: number;
  candidates: TrackedTargetCandidate[];
  error?: string;
};

export type TrackedTargetCandidatesResponse = {
  success: boolean;
  frame_time: number;
  width: number;
  height: number;
  stream_type: string;
  types: TrackedTargetKind[];
  unavailable_types: TrackedTargetKind[];
  frames: TrackedTargetCandidateFrame[];
};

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

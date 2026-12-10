import axios from "axios";

import type { ChatArtifact } from "@/types/artifact";

export type ChatArtifactsResponse = {
  artifacts: ChatArtifact[];
};

export type ChatArtifactDeleteResponse = {
  success: boolean;
};

/** List the artifacts stored for a conversation, oldest first. */
export async function listChatArtifacts(
  conversationId: string,
): Promise<ChatArtifact[]> {
  const response = await axios.get<ChatArtifactsResponse>("chat/artifacts", {
    params: { conversation_id: conversationId },
  });
  return response.data.artifacts ?? [];
}

/** Build the content URL for inline viewing or a download. */
export function chatArtifactContentUrl(
  artifactId: string,
  download = false,
): string {
  const base = axios.defaults.baseURL ?? "";
  const content = `${base}chat/artifacts/${encodeURIComponent(artifactId)}/content`;
  return download ? `${content}?download=1` : content;
}

/** Delete an artifact and its file. Deleting a missing artifact succeeds. */
export async function deleteChatArtifact(artifactId: string): Promise<void> {
  await axios.delete(`chat/artifacts/${encodeURIComponent(artifactId)}`);
}

export type CameraTuningPatchApplyResponse = {
  success: boolean;
  artifact_id: string;
  status: string;
  applied_at: string;
  backup_path?: string | null;
  requires_restart: boolean;
  restart_fields: string[];
};

/** Apply a camera tuning patch after an admin reviews it. */
export async function applyCameraTuningPatch(
  artifactId: string,
): Promise<CameraTuningPatchApplyResponse> {
  const response = await axios.post<CameraTuningPatchApplyResponse>(
    `camera_tuning/patches/${encodeURIComponent(artifactId)}/apply`,
  );
  return response.data;
}

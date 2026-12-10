import axios from "axios";

import type { ChatModelConfig, ChatRuntimeConfig } from "@/types/frigateConfig";

export type ChatSkill = {
  name: string;
  description: string;
  source: string;
};

export type ChatSkillProblem = {
  name: string;
  reason: string;
};

export type ChatSkillsResponse = {
  skills: ChatSkill[];
  problems: ChatSkillProblem[];
};

export type ChatHarnessStatus = {
  enabled: boolean;
  reachable: boolean | null;
  model_provider: string | null;
  model_name: string | null;
  skill_count: number;
  mcp_url: string;
  last_error: string | null;
};

export type ChatHarnessProbeRequest = {
  url: string;
  model?: ChatModelConfig | null;
  runtime?: ChatRuntimeConfig | null;
};

export type ChatHarnessProbeResponse = {
  success: boolean;
  reachable: boolean;
  model: string | null;
  latency_ms: number;
  error: string | null;
};

export async function fetchChatSkills(): Promise<ChatSkillsResponse> {
  const response = await axios.get("chat/skills");
  return response.data;
}

export async function fetchChatHarnessStatus(): Promise<ChatHarnessStatus> {
  const response = await axios.get("chat/harness/status");
  return response.data;
}

export async function probeChatHarness(
  body: ChatHarnessProbeRequest,
): Promise<ChatHarnessProbeResponse> {
  const response = await axios.post("chat/harness/probe", body);
  return response.data;
}

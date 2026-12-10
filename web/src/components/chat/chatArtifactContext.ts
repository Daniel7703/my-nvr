import { createContext, useContext } from "react";
import type { ChatArtifact } from "@/types/artifact";

export type ChatArtifactContextValue = {
  /** Open the panel for an artifact the page already knows about. */
  openArtifact: (artifact: ChatArtifact) => void;
  /** Open the panel for an artifact link found in message content. */
  openArtifactById: (artifactId: string) => void;
};

export const ChatArtifactContext =
  createContext<ChatArtifactContextValue | null>(null);

/** Return the artifact opener, or null outside the chat page. */
export function useChatArtifactContext(): ChatArtifactContextValue | null {
  return useContext(ChatArtifactContext);
}

/**
 * Parse an artifact reference from a link written in message content.
 *
 * Accepted forms are same-origin `/chat/artifacts/<id>` paths, optionally
 * followed by `/content`, and `artifact://<id>`.
 */
export function artifactIdFromHref(href?: string): string | null {
  if (!href) return null;

  if (href.startsWith("artifact://")) {
    const id = href.slice("artifact://".length).split(/[/?#]/, 1)[0];
    return id ? decodeURIComponent(id) : null;
  }

  let url: URL;
  try {
    url = new URL(href, window.location.origin);
  } catch {
    return null;
  }

  if (url.origin !== window.location.origin) return null;

  const match = url.pathname.match(
    /^\/chat\/artifacts\/([^/]+)(?:\/content)?\/?$/,
  );
  if (!match) return null;

  return decodeURIComponent(match[1]);
}

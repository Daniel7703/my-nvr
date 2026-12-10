import { useCallback, useMemo } from "react";
import type { ReactNode } from "react";
import { ChatArtifactContext } from "@/components/chat/chatArtifactContext";
import type { ChatArtifact } from "@/types/artifact";

type ChatArtifactProviderProps = {
  children: ReactNode;
  onOpenArtifact: (artifact: ChatArtifact | null, artifactId?: string) => void;
};

/**
 * Lets message content open the artifact panel without threading a callback
 * through every markdown renderer.
 */
export function ChatArtifactProvider({
  children,
  onOpenArtifact,
}: ChatArtifactProviderProps) {
  const openArtifact = useCallback(
    (artifact: ChatArtifact) => onOpenArtifact(artifact),
    [onOpenArtifact],
  );
  const openArtifactById = useCallback(
    (artifactId: string) => onOpenArtifact(null, artifactId),
    [onOpenArtifact],
  );

  const value = useMemo(
    () => ({ openArtifact, openArtifactById }),
    [openArtifact, openArtifactById],
  );

  return (
    <ChatArtifactContext.Provider value={value}>
      {children}
    </ChatArtifactContext.Provider>
  );
}

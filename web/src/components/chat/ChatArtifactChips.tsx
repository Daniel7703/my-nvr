import { useTranslation } from "react-i18next";
import type { IconType } from "react-icons";
import {
  FaFile,
  FaFileCode,
  FaFileExcel,
  FaFileLines,
  FaFilePdf,
  FaFileWord,
  FaImage,
  FaPlay,
  FaVideo,
} from "react-icons/fa6";
import { LuCircleAlert, LuEye, LuLoaderCircle } from "react-icons/lu";
import { cn } from "@/lib/utils";
import type { ChatArtifact, ChatArtifactKind } from "@/types/artifact";
import { useChatArtifactContext } from "@/components/chat/chatArtifactContext";

const KIND_ICONS: Record<ChatArtifactKind, IconType> = {
  video: FaVideo,
  image: FaImage,
  docx: FaFileWord,
  xlsx: FaFileExcel,
  pdf: FaFilePdf,
  markdown: FaFileLines,
  yaml: FaFileCode,
  json: FaFileCode,
};

type ChatArtifactChipsProps = {
  artifacts: ChatArtifact[];
  className?: string;
};

/**
 * Render the artifacts a message produced as links under its content.
 *
 * Ready and queued artifacts open the panel. A queued artifact shows progress
 * inside the panel until its file exists, and a failed artifact explains that
 * it cannot be opened.
 */
export function ChatArtifactChips({
  artifacts,
  className,
}: ChatArtifactChipsProps) {
  const { t } = useTranslation(["views/chat"]);
  const context = useChatArtifactContext();

  if (artifacts.length === 0) return null;

  return (
    <ul
      className={cn("flex flex-wrap gap-2", className)}
      aria-label={t("artifact.list_label")}
    >
      {artifacts.map((artifact) => {
        const Icon = KIND_ICONS[artifact.kind] ?? FaFile;
        const queued = artifact.status === "queued";
        const openable = artifact.status === "ready" || queued;
        const label = t(`artifact.status.${artifact.status}`);

        return (
          <li key={artifact.id}>
            {openable ? (
              <button
                type="button"
                className={cn(
                  "flex max-w-full items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-sm text-card-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  queued && "bg-muted/50 text-muted-foreground",
                )}
                aria-label={t("artifact.open_aria", {
                  name: artifact.name,
                  status: label,
                })}
                title={queued ? t("artifact.queued_hint") : undefined}
                onClick={() => context?.openArtifact(artifact)}
              >
                {queued ? (
                  <LuLoaderCircle className="size-3.5 shrink-0 animate-spin" />
                ) : (
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{artifact.name}</span>
                {queued ? (
                  <span className="shrink-0 text-xs">
                    {t("artifact.queued_hint")}
                  </span>
                ) : (
                  <>
                    <span className="sr-only">{label}</span>
                    {artifact.kind === "video" ? (
                      <FaPlay
                        className="size-3 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    ) : (
                      <LuEye
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    )}
                  </>
                )}
              </button>
            ) : (
              <div
                className="flex max-w-full items-center gap-2 rounded-md border bg-muted/50 px-2.5 py-1.5 text-sm text-muted-foreground"
                aria-label={t("artifact.open_aria", {
                  name: artifact.name,
                  status: label,
                })}
                title={t("artifact.failed_hint")}
              >
                <LuCircleAlert className="size-3.5 shrink-0 text-destructive" />
                <span className="truncate">{artifact.name}</span>
                <span className="shrink-0 text-xs">
                  {t("artifact.failed_hint")}
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

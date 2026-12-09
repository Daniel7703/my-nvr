import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuBookOpen,
  LuBrain,
  LuCheck,
  LuChevronDown,
  LuChevronRight,
  LuCircleAlert,
  LuCircleDot,
  LuDatabase,
  LuEye,
  LuListTodo,
  LuLoaderCircle,
  LuShieldCheck,
  LuTriangleAlert,
  LuWrench,
} from "react-icons/lu";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  buildTraceTree,
  formatToolName,
  pruneEmptyBlocks,
} from "@/utils/chatUtil";
import type { ChatTraceBlock, ChatTraceBlockNode } from "@/types/chat";

type TraceBlockTreeProps = {
  /** The blocks of one turn, flat. Parents are resolved here. */
  blocks: ChatTraceBlock[];
  /**
   * Whether the assistant has begun producing the user-facing answer. Blocks
   * that are still running open on their own while it is false, and close
   * again once it turns true.
   */
  answerStarted?: boolean;
  /**
   * The blocks the user opened or closed, keyed by block id. An entry always
   * wins over the automatic behavior, so a block the user touched is never
   * switched behind their back.
   */
  openState?: Record<string, boolean>;
  /** Called when the user opens or closes a block. */
  onOpenStateChange?: (blockId: string, open: boolean) => void;
};

type TraceBlockViewProps = {
  node: ChatTraceBlockNode;
  answerStarted: boolean;
  openState?: Record<string, boolean>;
  onOpenStateChange?: (blockId: string, open: boolean) => void;
};

const useKindLabel = (kind: ChatTraceBlock["kind"]): string => {
  const { t } = useTranslation(["views/chat"]);
  switch (kind) {
    case "plan":
      return t("trace.kind.plan");
    case "step":
      return t("trace.kind.step");
    case "tool":
      return t("trace.kind.tool");
    case "observation":
      return t("trace.kind.observation");
    case "memory":
      return t("trace.kind.memory");
    case "skill":
      return t("trace.kind.skill");
    case "verify":
      return t("trace.kind.verify");
    case "error":
      return t("trace.kind.error");
    default:
      return t("trace.kind.thought");
  }
};

const useStatusLabel = (status: ChatTraceBlock["status"]): string => {
  const { t } = useTranslation(["views/chat"]);
  switch (status) {
    case "complete":
      return t("trace.status.complete");
    case "failed":
      return t("trace.status.failed");
    default:
      return t("trace.status.running");
  }
};

function KindIcon({ kind }: { kind: ChatTraceBlock["kind"] }) {
  const className = "size-3 shrink-0";
  switch (kind) {
    case "plan":
      return <LuListTodo className={className} />;
    case "step":
      return <LuCircleDot className={className} />;
    case "tool":
      return <LuWrench className={className} />;
    case "observation":
      return <LuEye className={className} />;
    case "memory":
      return <LuDatabase className={className} />;
    case "skill":
      return <LuBookOpen className={className} />;
    case "verify":
      return <LuShieldCheck className={className} />;
    case "error":
      return <LuCircleAlert className={className} />;
    default:
      return <LuBrain className={className} />;
  }
}

function StatusIcon({ status }: { status: ChatTraceBlock["status"] }) {
  if (status === "complete") {
    return <LuCheck className="size-3 shrink-0" />;
  }
  if (status === "failed") {
    return <LuTriangleAlert className="size-3 shrink-0" />;
  }
  return <LuLoaderCircle className="size-3 shrink-0 animate-spin" />;
}

/**
 * One block with its children. Every block starts collapsed, and the children
 * live inside the collapsible content, so collapsing a parent hides its whole
 * subtree. A block that is still running opens on its own until the answer
 * starts, unless the user already opened or closed it.
 */
function TraceBlockView({
  node,
  answerStarted,
  openState,
  onOpenStateChange,
}: TraceBlockViewProps) {
  const { t } = useTranslation(["views/chat"]);
  const [localOpen, setLocalOpen] = useState<boolean | undefined>(undefined);

  const kind = useKindLabel(node.kind);
  const status = useStatusLabel(node.status);
  const title =
    node.kind === "tool" && node.title
      ? formatToolName(node.title)
      : (node.title ?? "");
  const error = node.meta?.error;
  const body = node.content?.trim()
    ? node.content
    : typeof error === "string"
      ? error
      : "";
  const durationMs = node.meta?.duration_ms;
  const manual = openState?.[node.id] ?? localOpen;
  const open = manual ?? (!answerStarted && node.status === "running");
  const label = open ? t("trace.hide", { kind }) : t("trace.show", { kind });

  const handleOpenChange = (next: boolean) => {
    if (onOpenStateChange) {
      onOpenStateChange(node.id, next);
      return;
    }

    setLocalOpen(next);
  };

  return (
    <Collapsible open={open} onOpenChange={handleOpenChange}>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={label}
          className="h-auto w-full min-w-0 justify-start gap-2 whitespace-normal p-0 text-left text-xs hover:bg-transparent"
        >
          {open ? (
            <LuChevronDown className="size-3 shrink-0" />
          ) : (
            <LuChevronRight className="size-3 shrink-0" />
          )}
          <KindIcon kind={node.kind} />
          <span className="shrink-0">{kind}</span>
          {title && (
            <span className="min-w-0 truncate text-muted-foreground">
              {title}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {typeof durationMs === "number" && (
              <span>{t("trace.duration", { ms: durationMs })}</span>
            )}
            <StatusIcon status={node.status} />
            <span>{status}</span>
          </span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {body && (
          <pre className="scrollbar-container mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/50 p-2 font-sans text-xs leading-relaxed">
            {body}
          </pre>
        )}
        {node.children.length > 0 && (
          <div
            className={cn(
              "mt-1 flex flex-col gap-1",
              body && "border-l border-border pl-2",
            )}
          >
            {node.children.map((child) => (
              <TraceBlockView
                key={child.id}
                node={child}
                answerStarted={answerStarted}
                openState={openState}
                onOpenStateChange={onOpenStateChange}
              />
            ))}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The agent's work for one turn, rendered as a collapsible tree of blocks.
 * Block content is shown here only, never in the answer text.
 */
export function TraceBlockTree({
  blocks,
  answerStarted = true,
  openState,
  onOpenStateChange,
}: TraceBlockTreeProps) {
  const roots = useMemo(
    () => pruneEmptyBlocks(buildTraceTree(blocks)),
    [blocks],
  );

  if (!roots.length) return null;

  return (
    <div className="flex flex-col gap-1 self-start rounded-2xl bg-muted/60 px-3 py-2 text-muted-foreground">
      {roots.map((node) => (
        <TraceBlockView
          key={node.id}
          node={node}
          answerStarted={answerStarted}
          openState={openState}
          onOpenStateChange={onOpenStateChange}
        />
      ))}
    </div>
  );
}

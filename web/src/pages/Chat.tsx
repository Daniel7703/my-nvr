import { Button } from "@/components/ui/button";
import { LuCircleAlert, LuMessageSquarePlus } from "react-icons/lu";
import { useTranslation } from "react-i18next";
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import axios from "axios";
import useSWR from "swr";
import { ChatEventThumbnailsRow } from "@/components/chat/ChatEventThumbnailsRow";
import { MessageBubble } from "@/components/chat/ChatMessage";
import { ReasoningBubble } from "@/components/chat/ReasoningBubble";
import { ToolCallsGroup } from "@/components/chat/ToolCallsGroup";
import { ToolApprovalCard } from "@/components/chat/ToolApprovalCard";
import { ChatStartingState } from "@/components/chat/ChatStartingState";
import { ChatComposer } from "@/components/chat/ChatComposer";
import ChatSettings from "@/components/chat/ChatSettings";
import type {
  AlwaysAllowResponse,
  ChatAgentType,
  ChatConversationResponse,
  ChatMessage,
  ChatNotice,
  ChatPermissionMode,
  ChatStats,
  ChatTraceBlock,
  GenAIModelsResponse,
  PendingToolCall,
  ShowStatsMode,
  ToolDecision,
} from "@/types/chat";
import { usePersistence } from "@/hooks/use-persistence";
import {
  applyTraceChunk,
  getEventIdsFromToolCalls,
  getFindSimilarObjectsFromToolCalls,
  prependAttachment,
  restoreConversation,
  streamChatCompletion,
  toolCallsForMessage,
  toolResponsesById,
} from "@/utils/chatUtil";

/**
 * The in-flight turn. `content`, `reasoning`, and `stats` cover only the
 * current model call; each time the backend emits the chain they are attached
 * to the assistant message that call produced and reset, so every round of
 * reasoning stays with its own tool calls.
 */
type StreamingTurn = {
  content: string;
  reasoning: string;
  chain: ChatMessage[];
  /** The blocks of the model call that is still in flight. */
  blocks: ChatTraceBlock[];
  stats?: ChatStats;
};

const hasText = (content: unknown): content is string =>
  typeof content === "string" && content.trim().length > 0;

// Stable default so usePersistence does not reload on every render.
const NO_TOOLS: string[] = [];

type ResumeOptions = {
  toolDecisions: Record<string, ToolDecision>;
};

export default function ChatPage() {
  const { t } = useTranslation(["views/chat"]);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState<StreamingTurn | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Something the server told the user about this turn, such as agent mode
  // being unavailable. A notice never fails the turn and never blocks input.
  const [notice, setNotice] = useState<ChatNotice | null>(null);
  const [attachedEventId, setAttachedEventId] = useState<string | null>(null);
  // Write tool calls the backend paused on, plus the user's decisions so far.
  const [pendingApprovals, setPendingApprovals] = useState<
    PendingToolCall[] | null
  >(null);
  const [approvalDecisions, setApprovalDecisions] = useState<
    Record<string, ToolDecision>
  >({});
  // Blocks the user opened or closed by hand. Kept here, above both the
  // streaming turn and the committed messages, so a block keeps its state
  // when the turn moves from one to the other. An entry always wins over the
  // automatic open and close behavior.
  const [blockOpenState, setBlockOpenState] = useState<Record<string, boolean>>(
    {},
  );
  const handleBlockOpenChange = useCallback(
    (blockId: string, open: boolean) =>
      setBlockOpenState((previous) => ({ ...previous, [blockId]: open })),
    [],
  );
  // The tools this user always allows. The server owns that policy, so this
  // page only reads it and asks the server to change it: the list then holds
  // for every browser the user is signed in on, and a refresh keeps it.
  const [alwaysAllowTools, setAlwaysAllowTools] = useState<string[]>(NO_TOOLS);
  const alwaysAllowRef = useRef<string[]>(NO_TOOLS);
  alwaysAllowRef.current = alwaysAllowTools;
  const [showStats, setShowStats] = usePersistence<ShowStatsMode>(
    "chat-show-stats",
    "while_generating",
  );
  const [autoScroll, setAutoScroll] = usePersistence<boolean>(
    "chat-auto-scroll",
    true,
  );
  const [thinkingEnabled, setThinkingEnabled] = usePersistence<boolean>(
    "chat-thinking-enabled",
    false,
  );
  // Which agent answers and what it may do are choices of this browser, sent
  // with every request so the run matches what the settings dialog shows. The
  // server falls back to its own configuration when a request omits them.
  const [agentType, setAgentType] = usePersistence<ChatAgentType>(
    "chat-agent",
    "react",
  );
  const [permissionMode, setPermissionMode] =
    usePersistence<ChatPermissionMode>("chat-permission-mode", "readonly");
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const loadingRef = useRef(false);
  // The server owns the conversation, so it hands back the id of the chat it
  // created or continued. Every follow-up request sends that id instead of
  // the whole chain. The id is kept in this browser so a refresh can ask the
  // server for the same conversation again.
  const conversationIdRef = useRef<string | null>(null);
  const [
    storedConversationId,
    setStoredConversationId,
    conversationIdLoaded,
    clearStoredConversationId,
  ] = usePersistence<string | null>("chat-conversation-id", null);

  const { data: genaiInfo } = useSWR<GenAIModelsResponse>("genai/models", {
    revalidateOnFocus: false,
  });
  const supportsThinking = useMemo(() => {
    if (!genaiInfo) return false;
    for (const entry of Object.values(genaiInfo)) {
      if (entry.roles?.includes("chat") && entry.supports_toggleable_thinking) {
        return true;
      }
    }
    return false;
  }, [genaiInfo]);

  useEffect(() => {
    document.title = t("documentTitle");
  }, [t]);

  // Read the always allow policy of this user from the server. The server owns
  // that policy, so the list holds on every browser the user is signed in on
  // and a refresh keeps it.
  useEffect(() => {
    let cancelled = false;
    axios
      .get<AlwaysAllowResponse>(
        `${axios.defaults.baseURL ?? ""}chat/always-allow`,
      )
      .then((response) => {
        if (cancelled) return;
        setAlwaysAllowTools(response.data?.tools ?? NO_TOOLS);
      })
      .catch(() => {
        if (cancelled) return;
        // Without the list the server still asks before every write tool, so
        // an unreadable policy only means this page cannot show it.
        setAlwaysAllowTools(NO_TOOLS);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Reopen the conversation this browser was last on. The server owns the
  // transcript, the reasoning, and the tool calls it paused on, so a refresh
  // has to ask it for them instead of keeping a copy here.
  useEffect(() => {
    if (!conversationIdLoaded) return;
    const id = storedConversationId;
    if (!id) return;
    // Already open (this page load created or restored it), or a turn is in
    // flight that will hand back its own id.
    if (conversationIdRef.current === id) return;
    if (loadingRef.current || abortRef.current) return;

    let cancelled = false;
    axios
      .get<ChatConversationResponse>(
        `${axios.defaults.baseURL ?? ""}chat/conversations/${id}`,
      )
      .then((response) => {
        if (cancelled || loadingRef.current || abortRef.current) return;
        const restored = restoreConversation(response.data);
        conversationIdRef.current = id;
        setMessages(restored.messages);
        setError(null);
        setApprovalDecisions({});
        setPendingApprovals(
          restored.pendingApprovals.length ? restored.pendingApprovals : null,
        );
      })
      .catch(() => {
        if (cancelled) return;
        // The conversation is gone (deleted, or owned by someone else), so
        // start fresh rather than keep pointing at an id the server rejects.
        conversationIdRef.current = null;
        clearStoredConversationId();
      });

    return () => {
      cancelled = true;
    };
  }, [clearStoredConversationId, conversationIdLoaded, storedConversationId]);

  // Auto-scroll to bottom when messages change, but only if near bottom
  useEffect(() => {
    if (!autoScroll) return;
    const el = scrollRef.current;
    if (!el) return;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 150;
    if (isNearBottom) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages, streaming, autoScroll]);

  const submitConversation = useCallback(
    async function submit(
      messagesToSend: ChatMessage[],
      resume?: ResumeOptions,
    ) {
      if (loadingRef.current) return;
      const last = messagesToSend[messagesToSend.length - 1];
      if (!last) return;
      // A normal turn ends with the user's message; a resume after an
      // approval pause ends with the assistant's pending tool calls.
      if (resume) {
        if (last.role !== "assistant" || !last.tool_calls?.length) return;
      } else if (last.role !== "user" || !hasText(last.content)) {
        return;
      }

      setError(null);
      setNotice(null);
      setPendingApprovals(null);
      setApprovalDecisions({});
      setMessages(messagesToSend);
      setStreaming({ content: "", reasoning: "", chain: [], blocks: [] });
      loadingRef.current = true;
      setIsLoading(true);

      const baseURL = axios.defaults.baseURL ?? "";
      const url = `${baseURL}chat/completion`;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(axios.defaults.headers.common as Record<string, string>),
      };

      const controller = new AbortController();
      abortRef.current = controller;

      let chain: ChatMessage[] = [];
      let hadError = false;
      let approvals: PendingToolCall[] | null = null;
      // Reasoning, stats and blocks for the current model call, attached to
      // the assistant message it produces once that message shows up in the
      // chain.
      let segmentReasoning = "";
      let segmentStats: ChatStats | undefined;
      let segmentBlocks: ChatTraceBlock[] = [];
      let seenChainLength = 0;
      const extrasByIndex = new Map<
        number,
        Pick<ChatMessage, "reasoning" | "stats" | "trace_blocks">
      >();

      // The backend never sees reasoning, stats or blocks, so the chain it
      // returns lacks them. Restore them from earlier turns and from this
      // turn's model calls. The backend prepends a system message on the
      // first turn.
      const decorate = (raw: ChatMessage[]): ChatMessage[] => {
        const offset =
          raw[0]?.role === "system" && messagesToSend[0]?.role !== "system"
            ? 1
            : 0;
        return raw.map((m, i) => {
          const prior = i >= offset ? messagesToSend[i - offset] : undefined;
          const extras = extrasByIndex.get(i);
          const reasoning = extras?.reasoning ?? prior?.reasoning;
          const stats = extras?.stats ?? prior?.stats;
          const traceBlocks = extras?.trace_blocks ?? prior?.trace_blocks;
          return reasoning || stats || traceBlocks
            ? { ...m, reasoning, stats, trace_blocks: traceBlocks }
            : m;
        });
      };

      // This request owns the chat until New chat or a newer request replaces
      // abortRef. Callbacks from a request that lost ownership (including the
      // onDone that follows an abort) must not touch the current chat.
      const owns = () => abortRef.current === controller;

      // Only the new message goes to the server; it holds the history. A
      // resume sends the decisions for the paused calls and nothing else.
      const message = resume ? null : last;

      await streamChatCompletion(
        url,
        headers,
        {
          onConversation: (id) => {
            if (!owns()) return;
            conversationIdRef.current = id;
            setStoredConversationId(id);
          },
          onNotice: (next) => {
            if (!owns()) return;
            setNotice(next);
          },
          onContentDelta: (delta) => {
            if (!owns()) return;
            setStreaming((s) => (s ? { ...s, content: s.content + delta } : s));
          },
          onReasoningDelta: (delta) => {
            if (!owns()) return;
            segmentReasoning += delta;
            setStreaming((s) =>
              s ? { ...s, reasoning: s.reasoning + delta } : s,
            );
          },
          onTraceChunk: (chunk) => {
            if (!owns()) return;
            segmentBlocks = applyTraceChunk(segmentBlocks, chunk);
            setStreaming((s) => (s ? { ...s, blocks: segmentBlocks } : s));
          },
          onChain: (fullChain) => {
            if (!owns()) return;
            // Credit the current call's reasoning and blocks to the newest
            // assistant message added since the last chain, then start a new
            // segment.
            for (let i = fullChain.length - 1; i >= seenChainLength; i--) {
              if (fullChain[i].role !== "assistant") continue;
              if (segmentReasoning || segmentStats || segmentBlocks.length) {
                extrasByIndex.set(i, {
                  reasoning: segmentReasoning || undefined,
                  stats: segmentStats,
                  trace_blocks: segmentBlocks.length
                    ? segmentBlocks
                    : undefined,
                });
              }
              segmentReasoning = "";
              segmentStats = undefined;
              segmentBlocks = [];
              break;
            }
            seenChainLength = fullChain.length;
            chain = decorate(fullChain);
            const decorated = chain;
            setStreaming((s) =>
              s
                ? {
                    ...s,
                    chain: decorated,
                    content: "",
                    reasoning: segmentReasoning,
                    blocks: segmentBlocks,
                    stats: segmentStats,
                  }
                : s,
            );
          },
          onStats: (s) => {
            if (!owns()) return;
            segmentStats = s;
            setStreaming((cur) => (cur ? { ...cur, stats: s } : cur));
          },
          onApprovalRequired: (toolCalls) => {
            approvals = toolCalls;
          },
          onError: (message) => {
            if (!owns()) return;
            hadError = true;
            setError(message);
          },
          onDone: () => {
            if (!owns()) return;
            abortRef.current = null;
            loadingRef.current = false;
            setIsLoading(false);
            setStreaming(null);
            // Keep whatever the backend got through, even when the turn ends
            // without a final answer (error, stop, or tool iteration limit).
            // Dropping it would make the tool calls and reasoning vanish.
            if (chain.length === 0) return;
            const committed = chain;
            setMessages(committed);
            const lastMsg = committed[committed.length - 1];
            if (!hadError && lastMsg?.role === "assistant") {
              if (approvals?.length) {
                // Calls to always-allowed tools are answered here without
                // prompting; anything else waits for the user.
                const allowed = alwaysAllowRef.current;
                const auto: Record<string, ToolDecision> = {};
                for (const tc of approvals) {
                  if (allowed.includes(tc.name)) auto[tc.id] = "approve";
                }
                if (Object.keys(auto).length === approvals.length) {
                  submit(committed, { toolDecisions: auto });
                } else {
                  setApprovalDecisions(auto);
                  setPendingApprovals(approvals);
                }
              }
            }
          },
          defaultErrorMessage: t("error"),
        },
        controller.signal,
        {
          conversationId: conversationIdRef.current,
          message,
          ...(supportsThinking ? { enableThinking: !!thinkingEnabled } : {}),
          toolDecisions: resume?.toolDecisions,
          agent: agentType ?? "react",
          mode: permissionMode ?? "readonly",
        },
      );
    },
    [
      agentType,
      permissionMode,
      setStoredConversationId,
      supportsThinking,
      t,
      thinkingEnabled,
    ],
  );

  // Resume the paused turn once every pending call has a decision.
  const applyDecisions = useCallback(
    (next: Record<string, ToolDecision>) => {
      setApprovalDecisions(next);
      if (!pendingApprovals) return;
      if (!pendingApprovals.every((tc) => next[tc.id] !== undefined)) return;
      submitConversation(messages, { toolDecisions: next });
    },
    [messages, pendingApprovals, submitConversation],
  );

  const handleApprove = useCallback(
    (id: string) => applyDecisions({ ...approvalDecisions, [id]: "approve" }),
    [applyDecisions, approvalDecisions],
  );

  const handleReject = useCallback(
    (id: string) => applyDecisions({ ...approvalDecisions, [id]: "reject" }),
    [applyDecisions, approvalDecisions],
  );

  const handleAlwaysAllow = useCallback(
    (id: string, name: string) => {
      // Approve this call and every pending call of the same tool now, so the
      // paused turn continues without waiting for the server round trip.
      const next = { ...approvalDecisions, [id]: "approve" as const };
      for (const tc of pendingApprovals ?? []) {
        if (tc.name === name) next[tc.id] = "approve";
      }
      applyDecisions(next);

      // Then let the server remember the choice for the following turns.
      axios
        .post<AlwaysAllowResponse>(
          `${axios.defaults.baseURL ?? ""}chat/always-allow`,
          { tool: name },
        )
        .then((response) => {
          setAlwaysAllowTools(response.data?.tools ?? NO_TOOLS);
        })
        .catch(() => {
          // Keep what the server last reported: a failed write must not make
          // this page believe the tool is allowed.
          setAlwaysAllowTools(alwaysAllowRef.current);
        });
    },
    [applyDecisions, approvalDecisions, pendingApprovals],
  );

  const clearAlwaysAllowTools = useCallback(() => {
    axios
      .delete<AlwaysAllowResponse>(
        `${axios.defaults.baseURL ?? ""}chat/always-allow`,
      )
      .then((response) => {
        setAlwaysAllowTools(response.data?.tools ?? NO_TOOLS);
      })
      .catch(() => {
        setAlwaysAllowTools(alwaysAllowRef.current);
      });
  }, []);

  const recentEventIds = useMemo(() => {
    const responses = toolResponsesById(messages);
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role !== "assistant" || !msg.tool_calls?.length) continue;
      const calls = toolCallsForMessage(msg, responses);
      const similar = getFindSimilarObjectsFromToolCalls(calls);
      if (similar) return similar.results.map((e) => e.id);
      const events = getEventIdsFromToolCalls(calls);
      if (events.length > 0) return events.map((e) => e.id);
    }
    return [];
  }, [messages]);

  const sendMessage = useCallback(
    (textOverride?: string) => {
      const text = (textOverride ?? input).trim();
      if (!text || isLoading) return;
      const wireText = attachedEventId
        ? prependAttachment(text, attachedEventId)
        : text;
      setInput("");
      setAttachedEventId(null);
      submitConversation([...messages, { role: "user", content: wireText }]);
    },
    [attachedEventId, input, isLoading, messages, submitConversation],
  );

  const stopGeneration = useCallback(() => {
    // Keep abortRef pointing at the stopped request so its onDone can still
    // commit the partial chain. A message sent before that onDone fires
    // replaces abortRef, and the stale onDone then does nothing.
    abortRef.current?.abort();
    loadingRef.current = false;
    setIsLoading(false);
    setStreaming(null);
    setPendingApprovals(null);
    setApprovalDecisions({});
  }, []);

  const startNewChat = useCallback(() => {
    // Give up ownership before aborting so the aborted request's onDone
    // cannot restore the conversation being cleared.
    const controller = abortRef.current;
    abortRef.current = null;
    controller?.abort();
    loadingRef.current = false;
    setIsLoading(false);
    setStreaming(null);
    setMessages([]);
    setInput("");
    setAttachedEventId(null);
    setError(null);
    setNotice(null);
    setPendingApprovals(null);
    setApprovalDecisions({});
    setBlockOpenState({});
    conversationIdRef.current = null;
    clearStoredConversationId();
  }, [clearStoredConversationId]);

  const handleEditSubmit = useCallback(
    (_messageIndex: number, newContent: string) => {
      // The server owns the history and refuses a replayed chain, so an edit
      // is sent as a new message on the same conversation instead of
      // rewriting the turns that came before it.
      submitConversation([...messages, { role: "user", content: newContent }]);
    },
    [messages, submitConversation],
  );

  const handleClearAttachment = useCallback(() => {
    setAttachedEventId(null);
  }, []);

  const hasStarted = messages.length > 0 || streaming != null;

  // While streaming, the backend's in-flight chain is the source of truth;
  // otherwise the committed conversation is.
  const renderList =
    streaming && streaming.chain.length ? streaming.chain : messages;
  const responses = toolResponsesById(renderList);
  const renderTail = renderList[renderList.length - 1];
  const finalShown =
    renderTail?.role === "assistant" && hasText(renderTail.content);

  const renderMessage = (msg: ChatMessage, i: number) => {
    if (msg.role === "system" || msg.role === "tool") return null;

    if (msg.role === "user") {
      if (!hasText(msg.content)) return null;
      return (
        <div key={i} className="flex flex-col gap-2">
          <MessageBubble
            role="user"
            content={msg.content}
            messageIndex={i}
            onEditSubmit={isLoading ? undefined : handleEditSubmit}
            isComplete
            showStats={showStats}
          />
        </div>
      );
    }

    const calls = toolCallsForMessage(msg, responses);
    const contentText = hasText(msg.content) ? msg.content : "";
    const similar = getFindSimilarObjectsFromToolCalls(calls);
    const events = similar ? [] : getEventIdsFromToolCalls(calls);

    return (
      <div key={i} className="flex flex-col gap-2">
        {/* Messages in the chain are finished model calls, so their reasoning
            is complete even when they ended in tool calls. When the turn came
            with blocks, they carry the same reasoning, so only they render. */}
        {(msg.trace_blocks?.length ?? 0) > 0 || hasText(msg.reasoning) ? (
          <ReasoningBubble
            reasoning={msg.reasoning ?? ""}
            answerStarted
            blocks={msg.trace_blocks}
            openState={blockOpenState}
            onOpenStateChange={handleBlockOpenChange}
          />
        ) : null}
        {calls.length > 0 && <ToolCallsGroup toolCalls={calls} />}
        {contentText && (
          <MessageBubble
            role="assistant"
            content={contentText}
            messageIndex={i}
            isComplete
            stats={msg.stats}
            showStats={showStats}
          />
        )}
        {similar ? (
          <ChatEventThumbnailsRow
            events={similar.results}
            anchor={similar.anchor}
            onAttach={setAttachedEventId}
          />
        ) : (
          <ChatEventThumbnailsRow
            events={events}
            onAttach={setAttachedEventId}
          />
        )}
      </div>
    );
  };

  const processingDots = (
    <div className="flex items-center gap-2 self-start rounded-2xl bg-muted px-5 py-4">
      <span className="size-2.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.32s]" />
      <span className="size-2.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.16s]" />
      <span className="size-2.5 animate-bounce rounded-full bg-muted-foreground/60" />
    </div>
  );

  return (
    <div className="flex size-full flex-col">
      <div className="flex shrink-0 items-center justify-end gap-2 px-2 pb-3 pt-2 md:px-4 md:pt-4">
        {hasStarted && (
          <Button
            className="flex items-center md:gap-2"
            aria-label={t("new_chat")}
            size="sm"
            onClick={startNewChat}
          >
            <LuMessageSquarePlus className="text-secondary-foreground" />
            <span className="hidden md:inline">{t("new_chat")}</span>
          </Button>
        )}
        <ChatSettings
          showStats={showStats ?? "while_generating"}
          setShowStats={setShowStats}
          autoScroll={autoScroll ?? true}
          setAutoScroll={setAutoScroll}
          alwaysAllowTools={alwaysAllowTools}
          clearAlwaysAllowTools={clearAlwaysAllowTools}
          agent={agentType ?? "react"}
          setAgent={setAgentType}
          mode={permissionMode ?? "readonly"}
          setMode={setPermissionMode}
        />
      </div>
      <div
        ref={scrollRef}
        className="scrollbar-container flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <div className="flex flex-1 justify-center px-2 md:px-4">
          <div className="flex w-full flex-col xl:w-[50%] 3xl:w-[35%]">
            {hasStarted ? (
              <div className="flex w-full flex-1 flex-col gap-3 pb-3">
                {renderList.map((msg, i) => renderMessage(msg, i))}
                {pendingApprovals && !streaming && (
                  <div className="flex flex-col gap-2">
                    {pendingApprovals.map((tc) => (
                      <ToolApprovalCard
                        key={tc.id}
                        toolCall={tc}
                        decision={approvalDecisions[tc.id]}
                        onApprove={handleApprove}
                        onAlwaysAllow={handleAlwaysAllow}
                        onReject={handleReject}
                      />
                    ))}
                  </div>
                )}
                {streaming &&
                  !finalShown &&
                  (streaming.content ||
                  streaming.reasoning ||
                  streaming.blocks.length ? (
                    <div className="flex flex-col gap-2">
                      {(streaming.blocks.length > 0 ||
                        hasText(streaming.reasoning)) && (
                        <ReasoningBubble
                          reasoning={streaming.reasoning}
                          answerStarted={!!streaming.content}
                          blocks={streaming.blocks}
                          openState={blockOpenState}
                          onOpenStateChange={handleBlockOpenChange}
                        />
                      )}
                      {streaming.content && (
                        <MessageBubble
                          role="assistant"
                          content={streaming.content}
                          messageIndex={-1}
                          isComplete={false}
                          stats={streaming.stats}
                          showStats={showStats}
                        />
                      )}
                    </div>
                  ) : (
                    processingDots
                  ))}
                {error && (
                  <p
                    className="flex items-center gap-1.5 self-start text-sm text-destructive"
                    role="alert"
                  >
                    <LuCircleAlert className="size-3.5 shrink-0" />
                    {error}
                  </p>
                )}
                {notice && (
                  <p
                    className="flex items-center gap-1.5 self-start text-sm text-muted-foreground"
                    role="status"
                  >
                    <LuCircleAlert className="size-3.5 shrink-0" />
                    {notice.code === "harness_unavailable"
                      ? t("notice.harness_unavailable")
                      : notice.message}
                  </p>
                )}
              </div>
            ) : (
              <ChatStartingState
                onSendMessage={(message) => {
                  setInput("");
                  submitConversation([{ role: "user", content: message }]);
                }}
                supportsThinking={supportsThinking}
                thinkingEnabled={!!thinkingEnabled}
                setThinkingEnabled={setThinkingEnabled}
              />
            )}
          </div>
        </div>
      </div>
      {hasStarted && (
        <div className="flex shrink-0 justify-center p-2 md:px-4 md:pb-4">
          <div className="flex w-full xl:w-[50%] 3xl:w-[35%]">
            <ChatComposer
              input={input}
              setInput={setInput}
              sendMessage={sendMessage}
              isLoading={isLoading}
              disabled={pendingApprovals != null}
              placeholder={
                pendingApprovals != null
                  ? t("approval.placeholder")
                  : t("placeholder")
              }
              attachedEventId={attachedEventId}
              onClearAttachment={handleClearAttachment}
              onAttach={setAttachedEventId}
              onStop={stopGeneration}
              recentEventIds={recentEventIds}
              supportsThinking={supportsThinking}
              thinkingEnabled={!!thinkingEnabled}
              setThinkingEnabled={setThinkingEnabled}
            />
          </div>
        </div>
      )}
    </div>
  );
}

import { Button } from "@/components/ui/button";
import { LuCircleAlert, LuMessageSquarePlus } from "react-icons/lu";
import { useTranslation } from "react-i18next";
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import axios from "axios";
import useSWR from "swr";
import { ChatEventThumbnailsRow } from "@/components/chat/ChatEventThumbnailsRow";
import { ChatArtifactChips } from "@/components/chat/ChatArtifactChips";
import { ChatArtifactPanel } from "@/components/chat/ChatArtifactPanel";
import { ChatArtifactProvider } from "@/components/chat/ChatArtifactProvider";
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
import type { ChatArtifact } from "@/types/artifact";
import { deleteChatArtifact, listChatArtifacts } from "@/api/chat";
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

/**
 * Output from a turn that paused for approval before the backend added an
 * assistant message to the transcript. Keeping it separate from `messages`
 * lets the reasoning stay on screen above the approval card without making it
 * look like a finished answer.
 */
type PausedTurn = {
  content: string;
  reasoning: string;
  blocks: ChatTraceBlock[];
  stats?: ChatStats;
};

const hasText = (content: unknown): content is string =>
  typeof content === "string" && content.trim().length > 0;

const mergeArtifacts = (
  current: ChatArtifact[] | undefined,
  incoming: ChatArtifact[],
): ChatArtifact[] => {
  const merged = [...(current ?? [])];
  for (const artifact of incoming) {
    const index = merged.findIndex((item) => item.id === artifact.id);
    if (index >= 0) {
      merged[index] = { ...merged[index], ...artifact };
    } else {
      merged.push(artifact);
    }
  }
  return merged;
};

// Stable default so usePersistence does not reload on every render.
const NO_TOOLS: string[] = [];

type ResumeOptions = {
  toolDecisions: Record<string, ToolDecision>;
  /**
   * The paused turn may not have an assistant message in the transcript.
   * The harness pauses before storing the tool call, so the last message is
   * still the user's. Skip the assistant-tail check for that case.
   */
  paused?: boolean;
};

export default function ChatPage() {
  const { t } = useTranslation(["views/chat"]);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [artifactsById, setArtifactsById] = useState<
    Record<string, ChatArtifact>
  >({});
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(
    null,
  );
  // A ref mirror lets artifact polling notice a queued export that just
  // finished without adding the artifact map to every callback dependency.
  const artifactsByIdRef = useRef<Record<string, ChatArtifact>>({});
  // Artifacts whose panel the user closed by hand. A finished export does not
  // reopen a panel the user dismissed.
  const dismissedArtifactIdsRef = useRef<Set<string>>(new Set());
  const [streaming, setStreaming] = useState<StreamingTurn | null>(null);
  const [pausedTurn, setPausedTurn] = useState<PausedTurn | null>(null);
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
  // The model is a per-browser choice sent with every request. The server
  // falls back to the model configured for the chat role when it is omitted.
  const [preferredModel, setPreferredModel] = usePersistence<string | null>(
    "chat-model",
    null,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  // The approval card is blocking, so bring it into view even when the user
  // was not already near the bottom of a restored conversation.
  const approvalFocusRef = useRef<HTMLDivElement>(null);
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

  const chatModels = useMemo(() => {
    if (!genaiInfo) return [];

    const models: string[] = [];
    for (const entry of Object.values(genaiInfo)) {
      if (!entry.roles?.includes("chat") || !entry.default_model) continue;
      if (!models.includes(entry.default_model)) {
        models.push(entry.default_model);
      }
    }
    return models;
  }, [genaiInfo]);

  // Keep a stale saved choice from hiding the configured default.
  const chatModel = useMemo(() => {
    if (preferredModel && chatModels.includes(preferredModel)) {
      return preferredModel;
    }
    return chatModels[0] ?? null;
  }, [chatModels, preferredModel]);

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
        const restoredArtifacts = restored.artifacts ?? [];
        conversationIdRef.current = id;
        setMessages(restored.messages);
        setArtifactsById(
          Object.fromEntries(
            restoredArtifacts.map((artifact) => [artifact.id, artifact]),
          ),
        );
        // Restoring a conversation should surface its newest finished file
        // instead of hiding it behind a small card. The panel stays open until
        // the user closes it; clicking another card replaces it.
        const latestReady = [...restoredArtifacts]
          .filter((artifact) => artifact.status === "ready")
          .sort((a, b) =>
            (a.created_at ?? "").localeCompare(b.created_at ?? ""),
          )
          .at(-1);
        dismissedArtifactIdsRef.current.clear();
        setSelectedArtifactId(latestReady?.id ?? null);
        setError(null);
        setApprovalDecisions({});
        setPausedTurn(null);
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

  useEffect(() => {
    if (!pendingApprovals?.length) return;
    approvalFocusRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [pendingApprovals]);

  const submitConversation = useCallback(
    async function submit(
      messagesToSend: ChatMessage[],
      resume?: ResumeOptions,
    ) {
      if (loadingRef.current) return;
      const last = messagesToSend[messagesToSend.length - 1];
      if (!last) return;
      // A normal turn ends with the user's message; a resume after an
      // approval pause usually ends with the assistant's pending tool calls.
      // The harness pauses before that message exists, so its resume still
      // ends with the user's message and opts out of this check.
      if (resume) {
        if (
          !resume.paused &&
          (last.role !== "assistant" || !last.tool_calls?.length)
        ) {
          return;
        }
      } else if (last.role !== "user" || !hasText(last.content)) {
        return;
      }

      setError(null);
      setNotice(null);
      setPausedTurn(null);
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
      // Start after the history the browser already sent. The harness can
      // pause before adding an assistant message, and starting at zero would
      // credit this turn's reasoning to the previous answer.
      let seenChainLength = messagesToSend.length;
      let turnContent = "";
      let turnArtifacts: ChatArtifact[] = [];
      const extrasByIndex = new Map<
        number,
        Pick<ChatMessage, "reasoning" | "stats" | "trace_blocks" | "artifacts">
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
          const artifacts = extras?.artifacts ?? prior?.artifacts;
          return reasoning || stats || traceBlocks || artifacts
            ? { ...m, reasoning, stats, trace_blocks: traceBlocks, artifacts }
            : m;
        });
      };

      const attachArtifactsToLatestAssistant = () => {
        if (turnArtifacts.length === 0) return;
        let assistantIndex = -1;
        for (let i = chain.length - 1; i >= 0; i--) {
          if (chain[i].role === "assistant") {
            assistantIndex = i;
            break;
          }
        }
        if (assistantIndex < 0) return;
        const turnIds = new Set(turnArtifacts.map((artifact) => artifact.id));
        chain = chain.map((msg, index) => {
          const kept = msg.artifacts?.filter(
            (artifact) => !turnIds.has(artifact.id),
          );
          const artifacts =
            index === assistantIndex
              ? mergeArtifacts(kept, turnArtifacts)
              : kept;
          return {
            ...msg,
            artifacts: artifacts?.length ? artifacts : undefined,
          };
        });
        const extras = extrasByIndex.get(assistantIndex);
        extrasByIndex.set(assistantIndex, {
          ...extras,
          artifacts: mergeArtifacts(extras?.artifacts, turnArtifacts),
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
            turnContent += delta;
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
            attachArtifactsToLatestAssistant();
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
          onArtifact: (artifact) => {
            if (!owns()) return;
            turnArtifacts = mergeArtifacts(turnArtifacts, [artifact]);
            setArtifactsById((previous) => ({
              ...previous,
              [artifact.id]: { ...previous[artifact.id], ...artifact },
            }));
            attachArtifactsToLatestAssistant();
            setStreaming((s) => (s ? { ...s, chain } : s));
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
            let committed = chain;
            if (turnArtifacts.length > 0) {
              const turnIds = new Set(
                turnArtifacts.map((artifact) => artifact.id),
              );
              let assistantIndex = -1;
              for (let i = committed.length - 1; i >= 0; i--) {
                if (committed[i].role === "assistant") {
                  assistantIndex = i;
                  break;
                }
              }
              if (assistantIndex >= 0) {
                committed = committed.map((msg, index) => {
                  const kept = msg.artifacts?.filter(
                    (artifact) => !turnIds.has(artifact.id),
                  );
                  const artifacts =
                    index === assistantIndex
                      ? mergeArtifacts(kept, turnArtifacts)
                      : kept;
                  return {
                    ...msg,
                    artifacts: artifacts?.length ? artifacts : undefined,
                  };
                });
              }
            }
            setMessages(committed);
            const lastMsg = committed[committed.length - 1];
            // Pausing for approval is not a finished answer. When the paused
            // backend did not add an assistant message (the harness path), keep
            // this turn's output above the approval card instead of dropping it
            // with the streaming state.
            const paused = !hadError && !!approvals?.length;
            if (paused && lastMsg?.role !== "assistant") {
              setPausedTurn({
                content: turnContent,
                reasoning: segmentReasoning,
                blocks: segmentBlocks,
                stats: segmentStats,
              });
            } else {
              setPausedTurn(null);
            }
            if (!hadError && approvals?.length) {
              // Calls to always-allowed tools are answered here without
              // prompting; anything else waits for the user.
              const allowed = alwaysAllowRef.current;
              const auto: Record<string, ToolDecision> = {};
              for (const tc of approvals) {
                if (allowed.includes(tc.name)) auto[tc.id] = "approve";
              }
              if (Object.keys(auto).length === approvals.length) {
                submit(committed, { toolDecisions: auto, paused: true });
              } else {
                setApprovalDecisions(auto);
                setPendingApprovals(approvals);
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
          model: chatModel ?? undefined,
        },
      );
    },
    [
      agentType,
      chatModel,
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
      submitConversation(messages, {
        toolDecisions: next,
        paused: true,
      });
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
    setPausedTurn(null);
    setMessages([]);
    setInput("");
    setAttachedEventId(null);
    setError(null);
    setNotice(null);
    setPendingApprovals(null);
    setApprovalDecisions({});
    setBlockOpenState({});
    setArtifactsById({});
    setSelectedArtifactId(null);
    dismissedArtifactIdsRef.current.clear();
    conversationIdRef.current = null;
    clearStoredConversationId();
  }, [clearStoredConversationId]);

  useEffect(() => {
    artifactsByIdRef.current = artifactsById;
  }, [artifactsById]);

  const applyArtifactUpdates = useCallback((updated: ChatArtifact[]) => {
    if (updated.length === 0) return;

    const updates = new Map(
      updated.map((artifact) => [artifact.id, artifact] as const),
    );
    const previous = artifactsByIdRef.current;
    setArtifactsById((current) => {
      const next = { ...current };
      for (const [id, artifact] of updates) {
        next[id] = { ...next[id], ...artifact };
      }
      return next;
    });

    // An export finishing on the server is the moment the video becomes
    // watchable. Open it for the user automatically, unless they dismissed
    // its panel or are already looking at another artifact. Without this the
    // answer only says the export is done while the preview stays hidden.
    const justReady = updated.find(
      (artifact) =>
        artifact.status === "ready" &&
        previous[artifact.id]?.status === "queued" &&
        !dismissedArtifactIdsRef.current.has(artifact.id),
    );
    if (justReady) {
      setSelectedArtifactId((current) => current ?? justReady.id);
    }

    const mergeIntoMessages = (list: ChatMessage[]) =>
      list.map((message) => {
        if (!message.artifacts?.length) return message;
        let changed = false;
        const artifacts = message.artifacts.map((artifact) => {
          const update = updates.get(artifact.id);
          if (!update) return artifact;
          changed = true;
          return { ...artifact, ...update };
        });
        return changed ? { ...message, artifacts } : message;
      });
    setMessages(mergeIntoMessages);
    setStreaming((current) =>
      current
        ? { ...current, chain: mergeIntoMessages(current.chain) }
        : current,
    );
  }, []);

  const refetchArtifacts = useCallback(async () => {
    const conversationId = conversationIdRef.current;
    if (!conversationId) return;
    applyArtifactUpdates(await listChatArtifacts(conversationId));
  }, [applyArtifactUpdates]);

  const hasQueuedArtifacts = useMemo(
    () =>
      Object.values(artifactsById).some(
        (artifact) => artifact.status === "queued",
      ),
    [artifactsById],
  );

  // A queued video flips to ready when the export job finishes. Poll until
  // every artifact has a final status so the chip becomes clickable and an
  // already open preview panel picks up the file without a reload.
  useEffect(() => {
    if (!hasQueuedArtifacts) return;
    const timer = window.setInterval(() => {
      void refetchArtifacts().catch(() => {});
    }, 4000);
    return () => window.clearInterval(timer);
  }, [hasQueuedArtifacts, refetchArtifacts]);

  const handleOpenArtifact = useCallback(
    (artifact: ChatArtifact | null, artifactId?: string) => {
      const targetId = artifact?.id ?? artifactId;
      if (!targetId) return;
      if (artifact) {
        setArtifactsById((previous) => ({
          ...previous,
          [artifact.id]: { ...previous[artifact.id], ...artifact },
        }));
      }
      setSelectedArtifactId(targetId);

      // Stream chunks only carry the identity of an artifact, and a queued
      // video becomes ready later, so refresh the list before showing it.
      void refetchArtifacts().catch(() => {
        // Keep whatever the transcript already knew about the artifact.
      });
    },
    [refetchArtifacts],
  );

  const handleArtifactUpdated = useCallback(
    (artifact: ChatArtifact) => {
      applyArtifactUpdates([artifact]);
    },
    [applyArtifactUpdates],
  );

  const handleDeleteArtifact = useCallback(async (artifact: ChatArtifact) => {
    await deleteChatArtifact(artifact.id);
    setArtifactsById((previous) => {
      const next = { ...previous };
      delete next[artifact.id];
      return next;
    });
    const withoutArtifact = (list: ChatMessage[]) =>
      list.map((message) => {
        if (!message.artifacts?.some((item) => item.id === artifact.id)) {
          return message;
        }
        const artifacts = message.artifacts.filter(
          (item) => item.id !== artifact.id,
        );
        return {
          ...message,
          artifacts: artifacts.length ? artifacts : undefined,
        };
      });
    setMessages(withoutArtifact);
    setStreaming((current) =>
      current ? { ...current, chain: withoutArtifact(current.chain) } : current,
    );
    setSelectedArtifactId((current) =>
      current === artifact.id ? null : current,
    );
  }, []);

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
  const selectedArtifact = selectedArtifactId
    ? (artifactsById[selectedArtifactId] ?? null)
    : null;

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
        {msg.artifacts?.length ? (
          <ChatArtifactChips artifacts={msg.artifacts} />
        ) : null}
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
    <ChatArtifactProvider onOpenArtifact={handleOpenArtifact}>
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
                  {(pausedTurn || pendingApprovals) && (
                    <div ref={approvalFocusRef} className="flex flex-col gap-2">
                      {pausedTurn && !streaming && (
                        <>
                          {(pausedTurn.blocks.length > 0 ||
                            hasText(pausedTurn.reasoning)) && (
                            <ReasoningBubble
                              reasoning={pausedTurn.reasoning}
                              answerStarted={!!pausedTurn.content}
                              blocks={pausedTurn.blocks}
                              openState={blockOpenState}
                              onOpenStateChange={handleBlockOpenChange}
                            />
                          )}
                          {pausedTurn.content && (
                            <MessageBubble
                              role="assistant"
                              content={pausedTurn.content}
                              messageIndex={-1}
                              isComplete
                              stats={pausedTurn.stats}
                              showStats={showStats}
                            />
                          )}
                        </>
                      )}
                      {pendingApprovals &&
                        !streaming &&
                        pendingApprovals.map((tc) => (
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
                  models={chatModels}
                  model={chatModel ?? undefined}
                  setModel={setPreferredModel}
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
                models={chatModels}
                model={chatModel ?? undefined}
                setModel={setPreferredModel}
              />
            </div>
          </div>
        )}
        <ChatArtifactPanel
          artifact={selectedArtifact}
          open={!!selectedArtifactId}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedArtifactId((current) => {
                if (current) dismissedArtifactIdsRef.current.add(current);
                return null;
              });
            }
          }}
          onDelete={handleDeleteArtifact}
          onArtifactUpdated={handleArtifactUpdated}
        />
      </div>
    </ChatArtifactProvider>
  );
}

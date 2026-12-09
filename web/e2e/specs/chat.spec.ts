/**
 * Chat page tests -- MEDIUM tier.
 *
 * Starting state, NDJSON streaming contract (not SSE), assistant
 * bubble grows as chunks arrive, error path, and mobile viewport.
 */

import { test, expect, type FrigateApp } from "../fixtures/frigate-test";

/**
 * Install a window.fetch override on the page so that POSTs to
 * chat/completion resolve with a real ReadableStream that emits the
 * given chunks over time. This is the only way to validate
 * chunk-by-chunk rendering through Playwright — page.route() does not
 * support streaming responses.
 *
 * Must be called BEFORE frigateApp.goto(). The override also exposes
 * `__chatRequests` on window so tests can assert the outgoing body.
 */
async function installChatStreamOverride(
  app: FrigateApp,
  chunks: Array<Record<string, unknown>>,
  opts: {
    chunkDelayMs?: number;
    status?: number;
    /** Chunks for a request that resumes a paused turn (one that carries
     * tool_decisions), so a test can answer an approval differently. */
    resumeChunks?: Array<Record<string, unknown>>;
  } = {},
) {
  const { chunkDelayMs = 40, status = 200, resumeChunks } = opts;
  await app.page.addInitScript(
    ({ chunks, resumeChunks, chunkDelayMs, status }) => {
      (window as unknown as { __chatRequests: unknown[] }).__chatRequests = [];
      // Count of mocked streams that emitted every chunk, so tests can wait
      // for a stream to finish instead of sleeping.
      (window as unknown as { __chatStreamsDone: number }).__chatStreamsDone =
        0;
      const origFetch = window.fetch;
      window.fetch = async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : (input as Request).url;
        if (url.includes("chat/completion")) {
          const body =
            init?.body instanceof String || typeof init?.body === "string"
              ? JSON.parse(init!.body as string)
              : null;
          (
            window as unknown as { __chatRequests: unknown[] }
          ).__chatRequests.push({ url, body });
          if (status !== 200) {
            return new Response(JSON.stringify({ error: "boom" }), {
              status,
            });
          }
          const chunksForRequest =
            resumeChunks && body?.tool_decisions ? resumeChunks : chunks;
          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            async start(controller) {
              for (const chunk of chunksForRequest) {
                await new Promise((r) => setTimeout(r, chunkDelayMs));
                controller.enqueue(
                  encoder.encode(JSON.stringify(chunk) + "\n"),
                );
              }
              controller.close();
              (
                window as unknown as { __chatStreamsDone: number }
              ).__chatStreamsDone += 1;
            },
          });
          return new Response(stream, { status: 200 });
        }
        return origFetch.call(window, input as RequestInfo, init);
      };
    },
    { chunks, resumeChunks, chunkDelayMs, status },
  );
}

test.describe("Chat — starting state @medium", () => {
  test("empty message list renders ChatStartingState with title and input", async ({
    frigateApp,
  }) => {
    await frigateApp.goto("/chat");
    await expect(
      frigateApp.page.getByRole("heading", { level: 1 }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(frigateApp.page.getByPlaceholder(/ask/i)).toBeVisible();
    // Four quick-reply buttons from starting_requests.*
    const quickReplies = frigateApp.page.locator(
      "button:has-text('Show recent events'), button:has-text('Show camera status'), button:has-text('What happened'), button:has-text('Watch')",
    );
    await expect(quickReplies.first()).toBeVisible({ timeout: 5_000 });
  });
});

test.describe("Chat — streaming @medium", () => {
  test("submission POSTs to chat/completion with stream: true", async ({
    frigateApp,
  }) => {
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "content", delta: "Hel" },
      { type: "content", delta: "lo" },
      {
        type: "messages",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "hello chat" },
          { role: "assistant", content: "Hello" },
        ],
      },
      { type: "done" },
    ]);
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("hello chat");
    await input.press("Enter");

    await expect
      .poll(
        async () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatRequests: unknown[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBeGreaterThan(0);

    const request = await frigateApp.page.evaluate(
      () =>
        (
          window as unknown as {
            __chatRequests: Array<{
              url: string;
              body: {
                stream: boolean;
                conversation_id?: string;
                message?: { role: string; content: string };
                messages?: unknown;
              };
            }>;
          }
        ).__chatRequests[0],
    );
    expect(request.body.stream).toBe(true);
    // The server owns the history, so the first turn sends only the new
    // message and no conversation id.
    expect(request.body.conversation_id).toBeUndefined();
    expect(request.body.messages).toBeUndefined();
    expect(request.body.message).toMatchObject({
      role: "user",
      content: "hello chat",
    });
  });

  test("follow-up turns send the conversation id and only the new message", async ({
    frigateApp,
  }) => {
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "content", delta: "Hello" },
      {
        type: "messages",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "first question" },
          { role: "assistant", content: "Hello" },
        ],
      },
      { type: "done" },
    ]);
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("first question");
    await input.press("Enter");

    await expect
      .poll(
        async () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone?: number })
                .__chatStreamsDone ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(1);

    await input.fill("second question");
    await input.press("Enter");

    await expect
      .poll(
        async () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatRequests: unknown[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(2);

    const second = await frigateApp.page.evaluate(
      () =>
        (
          window as unknown as {
            __chatRequests: Array<{
              body: {
                conversation_id?: string;
                message?: { role: string; content: string };
                messages?: unknown;
              };
            }>;
          }
        ).__chatRequests[1],
    );
    expect(second.body.conversation_id).toBe("conv-1");
    expect(second.body.messages).toBeUndefined();
    expect(second.body.message).toMatchObject({
      role: "user",
      content: "second question",
    });
  });

  test("NDJSON content chunks accumulate in the assistant bubble", async ({
    frigateApp,
  }) => {
    await installChatStreamOverride(
      frigateApp,
      [
        { type: "conversation", conversation_id: "conv-1" },
        { type: "content", delta: "Hel" },
        { type: "content", delta: "lo, " },
        { type: "content", delta: "world!" },
        {
          type: "messages",
          messages: [
            { role: "system", content: "sys" },
            { role: "user", content: "greet me" },
            { role: "assistant", content: "Hello, world!" },
          ],
        },
        { type: "done" },
      ],
      { chunkDelayMs: 50 },
    );
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("greet me");
    await input.press("Enter");

    await expect(frigateApp.page.getByText(/Hello, world!/i)).toBeVisible({
      timeout: 10_000,
    });
  });

  test("tool calls in the chain render a ToolCallsGroup", async ({
    frigateApp,
  }) => {
    const toolTurn = [
      { role: "system", content: "sys" },
      { role: "user", content: "find people" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "search_objects",
              arguments: '{"label":"person"}',
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "[]" },
    ];
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "messages", messages: toolTurn },
      { type: "content", delta: "Searching for people." },
      {
        type: "messages",
        messages: [
          ...toolTurn,
          { role: "assistant", content: "Searching for people." },
        ],
      },
      { type: "done" },
    ]);
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("find people");
    await input.press("Enter");

    // ToolCallsGroup normalizes "search_objects" → "Search Objects" via
    // normalizeName(). Match the rendered display label instead.
    await expect(frigateApp.page.getByText(/search objects/i)).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      frigateApp.page.getByText(/searching for people/i),
    ).toBeVisible({ timeout: 5_000 });
  });

  test("each model call's reasoning renders with its own message", async ({
    frigateApp,
  }) => {
    const toolTurn = [
      { role: "system", content: "sys" },
      { role: "user", content: "find people" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "search_objects",
              arguments: '{"label":"person"}',
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "[]" },
    ];
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "reasoning", delta: "first thought" },
      { type: "messages", messages: toolTurn },
      { type: "reasoning", delta: "second thought" },
      { type: "content", delta: "No people found." },
      {
        type: "messages",
        messages: [
          ...toolTurn,
          { role: "assistant", content: "No people found." },
        ],
      },
      { type: "done" },
    ]);
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("find people");
    await input.press("Enter");

    await expect(frigateApp.page.getByText("No people found.")).toBeVisible({
      timeout: 10_000,
    });
    // Two separate, collapsed reasoning bubbles; expanding both shows each
    // trace on its own rather than one concatenated block.
    const toggles = frigateApp.page.getByRole("button", {
      name: /show reasoning/i,
    });
    await expect(toggles).toHaveCount(2);
    // Expanding one relabels it to "Hide reasoning", so click the first
    // remaining "Show" toggle twice.
    await toggles.first().click();
    await expect(toggles).toHaveCount(1);
    await toggles.first().click();
    await expect(
      frigateApp.page.locator("pre", { hasText: /^first thought$/ }),
    ).toHaveCount(1);
    await expect(
      frigateApp.page.locator("pre", { hasText: /^second thought$/ }),
    ).toHaveCount(1);
  });

  test("a turn that ends without a final answer keeps its tool calls", async ({
    frigateApp,
  }) => {
    const toolTurn = [
      { role: "system", content: "sys" },
      { role: "user", content: "find people" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "search_objects",
              arguments: '{"label":"person"}',
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "[]" },
    ];
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "messages", messages: toolTurn },
      { type: "messages", messages: toolTurn },
      { type: "error", error: "iteration limit" },
      { type: "done" },
    ]);
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("find people");
    await input.press("Enter");

    await expect(
      frigateApp.page.getByRole("alert").filter({ hasText: /iteration limit/ }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(frigateApp.page.getByText(/search objects/i)).toBeVisible();
  });

  test("assistant markdown renders only same-origin images", async ({
    frigateApp,
  }) => {
    const reply =
      "![leaked alt](https://evil.example/x.png?d=secret) " +
      "![local](/api/events/abc/thumbnail.webp) " +
      "[offsite](https://evil.example/page)";
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "content", delta: reply },
      {
        type: "messages",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "show me" },
          { role: "assistant", content: reply },
        ],
      },
      { type: "done" },
    ]);
    const offsiteRequests: string[] = [];
    frigateApp.page.on("request", (req) => {
      if (req.url().includes("evil.example")) offsiteRequests.push(req.url());
    });
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("show me");
    await input.press("Enter");

    await expect(frigateApp.page.getByText("leaked alt")).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      frigateApp.page.locator('img[src*="evil.example"]'),
    ).toHaveCount(0);
    await expect(
      frigateApp.page.locator('img[src="/api/events/abc/thumbnail.webp"]'),
    ).toHaveCount(1);
    const link = frigateApp.page.getByRole("link", { name: "offsite" });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(offsiteRequests).toEqual([]);
  });
});

test.describe("Chat — stop @medium", () => {
  test("Stop button aborts an in-flight stream and freezes the partial message", async ({
    frigateApp,
  }) => {
    // A long chunk sequence with big delays gives us time to hit Stop.
    await installChatStreamOverride(
      frigateApp,
      [
        { type: "conversation", conversation_id: "conv-1" },
        { type: "content", delta: "First chunk. " },
        { type: "content", delta: "Second chunk. " },
        { type: "content", delta: "Third chunk. " },
      ],
      { chunkDelayMs: 300 },
    );
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("slow response please");
    await input.press("Enter");

    // Wait for the first chunk to render
    await expect(frigateApp.page.getByText(/First chunk\./)).toBeVisible({
      timeout: 10_000,
    });

    // The Stop button is a destructive rounded button shown while isLoading.
    // It contains only an FaStop SVG icon (no visible text). Find it by the
    // destructive variant class or fall back to aria-label.
    const stopBtn = frigateApp.page
      .locator("button.bg-destructive, button[class*='destructive']")
      .first();
    await stopBtn.click({ timeout: 3_000 }).catch(async () => {
      await frigateApp.page
        .getByRole("button", { name: /stop|cancel/i })
        .first()
        .click();
    });

    // Third chunk should never appear.
    await expect(frigateApp.page.getByText(/Third chunk\./)).toHaveCount(0);
  });
});

test.describe("Chat — new chat @medium", () => {
  test("New chat during a tool-call turn stays cleared", async ({
    frigateApp,
  }) => {
    const toolTurn = [
      { role: "system", content: "sys" },
      { role: "user", content: "find people" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "search_objects",
              arguments: '{"label":"person"}',
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "[]" },
    ];
    // The mocked stream ignores the abort signal, so its remaining chunks
    // and onDone still arrive after New chat: the stale request must not
    // write them into the cleared chat.
    await installChatStreamOverride(
      frigateApp,
      [
        { type: "conversation", conversation_id: "conv-1" },
        { type: "messages", messages: toolTurn },
        { type: "content", delta: "Still answering" },
        {
          type: "messages",
          messages: [
            ...toolTurn,
            { role: "assistant", content: "Still answering" },
          ],
        },
        { type: "done" },
      ],
      { chunkDelayMs: 400 },
    );
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("find people");
    await input.press("Enter");

    await expect(frigateApp.page.getByText(/search objects/i)).toBeVisible({
      timeout: 10_000,
    });
    await frigateApp.page.getByRole("button", { name: "New chat" }).click();

    // Wait for the stale stream to deliver its last chunk, then confirm
    // nothing came back.
    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone: number })
                .__chatStreamsDone,
          ),
        { timeout: 10_000 },
      )
      .toBe(1);
    await expect(
      frigateApp.page.getByRole("heading", { level: 1 }),
    ).toBeVisible();
    await expect(frigateApp.page.getByText(/search objects/i)).toHaveCount(0);
    await expect(frigateApp.page.getByText("find people")).toHaveCount(0);
  });
});

test.describe("Chat — error @medium", () => {
  test("non-OK response renders an error banner", async ({ frigateApp }) => {
    await installChatStreamOverride(frigateApp, [], { status: 500 });
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("trigger error");
    await input.press("Enter");
    // The error banner is a role="alert" paragraph; target by role so we
    // don't collide with the user-message bubble that contains "trigger
    // error" (which would match /error/ in strict mode).
    await expect(
      frigateApp.page.getByRole("alert").filter({
        hasText: /boom|something went wrong/i,
      }),
    ).toBeVisible({ timeout: 5_000 });
  });
});

test.describe("Chat — attachment chip @medium", () => {
  test("attaching an event renders a ChatAttachmentChip", async ({
    frigateApp,
  }) => {
    // The chat starts with an empty message list (ChatStartingState).
    // After sending a message, ChatEntry with the paperclip button appears.
    // We use the stream override so the first message completes quickly.
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-1" },
      { type: "content", delta: "Done." },
      {
        type: "messages",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "hello" },
          { role: "assistant", content: "Done." },
        ],
      },
      { type: "done" },
    ]);
    await frigateApp.goto("/chat");

    // Send a first message to transition out of ChatStartingState so the
    // full ChatEntry (with the paperclip) is visible.
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("hello");
    await input.press("Enter");
    // Wait for the assistant response to complete so isLoading becomes false
    // and the paperclip button is re-enabled.
    await expect(frigateApp.page.getByText(/Done\./i)).toBeVisible({
      timeout: 10_000,
    });

    // The paperclip button has aria-label from t("attachment_picker_placeholder")
    // = "Attach an event".
    const paperclip = frigateApp.page
      .getByRole("button", { name: /attach an event/i })
      .first();
    await expect(paperclip).toBeVisible({ timeout: 5_000 });
    await paperclip.click();

    // The popover shows a paste input with placeholder "Or paste event ID".
    const idInput = frigateApp.page
      .locator('input[placeholder*="event" i], input[aria-label*="attach" i]')
      .first();
    await expect(idInput).toBeVisible({ timeout: 3_000 });
    await idInput.fill("test-event-1");
    await frigateApp.page
      .getByRole("button", { name: /^attach$/i })
      .first()
      .click();

    // The ChatAttachmentChip renders in the composer area. It shows an
    // activity indicator while loading event data (event_ids API not mocked),
    // so assert on the chip container being present in the composer.
    await expect(
      frigateApp.page.locator(
        "[class*='inline-flex'][class*='rounded-lg'][class*='border']",
      ),
    ).toBeVisible({ timeout: 5_000 });
  });
});

test.describe("Chat — restoring a conversation @medium", () => {
  test("a refresh restores the transcript, its reasoning and the pending approval", async ({
    frigateApp,
  }) => {
    const pausedToolCall = {
      id: "call-1",
      type: "function",
      function: {
        name: "create_export",
        arguments: JSON.stringify({ camera: "front_door" }),
      },
    };
    const pausedChain = [
      { role: "system", content: "sys" },
      { role: "user", content: "export the clip" },
      { role: "assistant", content: null, tool_calls: [pausedToolCall] },
    ];

    await installChatStreamOverride(
      frigateApp,
      [
        { type: "conversation", conversation_id: "conv-restore" },
        { type: "messages", messages: pausedChain },
        {
          type: "approval_required",
          tool_calls: [
            {
              id: "call-1",
              name: "create_export",
              arguments: { camera: "front_door" },
            },
          ],
        },
        { type: "done" },
      ],
      {
        resumeChunks: [
          { type: "conversation", conversation_id: "conv-restore" },
          { type: "content", delta: "Export started" },
          {
            type: "messages",
            messages: [
              ...pausedChain,
              {
                role: "tool",
                tool_call_id: "call-1",
                name: "create_export",
                content: '{"id":"export-1"}',
              },
              { role: "assistant", content: "Export started" },
            ],
          },
          { type: "done" },
        ],
      },
    );

    // What the server stored for the conversation the browser remembers.
    await frigateApp.page.route(/\/chat\/conversations\//, async (route) => {
      if (route.request().method() !== "GET") {
        return route.fallback();
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          conversation: { id: "conv-restore", title: null },
          messages: [
            {
              id: "m1",
              seq: 1,
              role: "user",
              content: "export the clip",
              tool_calls: null,
              tool_call_id: null,
              name: null,
            },
            {
              id: "m2",
              seq: 2,
              role: "assistant",
              content: null,
              tool_calls: [pausedToolCall],
              tool_call_id: null,
              name: null,
            },
          ],
          trace_blocks: [
            {
              id: "b1",
              message_id: "m2",
              seq: 1,
              kind: "thought",
              status: "complete",
              content:
                "The user wants an export, so I will call create_export.",
            },
          ],
          pending_approvals: [
            {
              id: "a1",
              run_id: "run-1",
              call_id: "call-1",
              tool_name: "create_export",
              arguments: { camera: "front_door" },
              status: "pending",
            },
          ],
        }),
      });
    });

    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("export the clip");
    await input.press("Enter");
    await expect(
      frigateApp.page.getByRole("group", { name: /approve create export/i }),
    ).toBeVisible({ timeout: 10_000 });

    // A refresh keeps nothing in memory, so the page has to ask the server
    // for the conversation it was on.
    await frigateApp.page.reload();
    await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });

    await expect(
      frigateApp.page.getByText("export the clip").first(),
    ).toBeVisible({ timeout: 10_000 });
    const approval = frigateApp.page.getByRole("group", {
      name: /approve create export/i,
    });
    await expect(approval).toBeVisible({ timeout: 10_000 });

    // The reasoning stored with the turn comes back as a block that starts
    // collapsed and can be expanded.
    const reasoningToggle = frigateApp.page.getByRole("button", {
      name: "Show Thinking",
    });
    await expect(reasoningToggle).toBeVisible({ timeout: 10_000 });
    await reasoningToggle.click();
    await expect(
      frigateApp.page.getByText(/so I will call create_export/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // The decision goes back with the conversation id, not a replayed chain.
    await approval.getByRole("button", { name: "Approve" }).click();
    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatRequests: unknown[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(1);

    const request = await frigateApp.page.evaluate(
      () =>
        (
          window as unknown as {
            __chatRequests: Array<{
              body: {
                conversation_id?: string;
                message?: unknown;
                messages?: unknown;
                tool_decisions?: Record<string, string>;
              };
            }>;
          }
        ).__chatRequests[0],
    );
    expect(request.body.conversation_id).toBe("conv-restore");
    expect(request.body.message).toBeUndefined();
    expect(request.body.messages).toBeUndefined();
    expect(request.body.tool_decisions).toEqual({ "call-1": "approve" });
  });
});

test.describe("Chat — trace blocks @medium", () => {
  test("blocks start collapsed and collapsing a parent hides its children", async ({
    frigateApp,
  }) => {
    const startedAt = "2026-01-01T00:00:00.000Z";
    const endedAt = "2026-01-01T00:00:01.000Z";
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-blocks" },
      {
        type: "trace",
        block: {
          id: "plan-1",
          kind: "plan",
          status: "running",
          title: "Export the clip",
          started_at: startedAt,
        },
      },
      { type: "trace_delta", block_id: "plan-1", delta: "Plan body text." },
      {
        type: "trace",
        block: {
          id: "step-1",
          kind: "step",
          parent_id: "plan-1",
          status: "running",
          started_at: startedAt,
        },
      },
      { type: "trace_delta", block_id: "step-1", delta: "Step body text." },
      {
        type: "trace_end",
        block: {
          id: "step-1",
          kind: "step",
          parent_id: "plan-1",
          status: "complete",
          started_at: startedAt,
          ended_at: endedAt,
          content: "Step body text.",
          meta: { duration_ms: 12 },
        },
      },
      {
        type: "trace_end",
        block: {
          id: "plan-1",
          kind: "plan",
          status: "complete",
          title: "Export the clip",
          started_at: startedAt,
          ended_at: endedAt,
          content: "Plan body text.",
        },
      },
      // A chunk type this client does not know must not stop the render.
      { type: "mystery_chunk", payload: { anything: true } },
      {
        type: "trace",
        block: {
          id: "odd-1",
          kind: "quantum",
          status: "complete",
          started_at: startedAt,
          ended_at: endedAt,
          content: "Unknown kind body.",
        },
      },
      { type: "content", delta: "Done." },
      {
        type: "messages",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "export the clip" },
          { role: "assistant", content: "Done." },
        ],
      },
      { type: "done" },
    ]);

    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("export the clip");
    await input.press("Enter");
    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone: number })
                .__chatStreamsDone,
          ),
        { timeout: 10_000 },
      )
      .toBe(1);

    // The unknown chunk did not interrupt the turn.
    await expect(frigateApp.page.getByText("Done.").first()).toBeVisible({
      timeout: 10_000,
    });

    // Every block starts collapsed, and a collapsed parent hides its subtree.
    await expect(
      frigateApp.page.getByRole("button", { name: "Show Plan" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(frigateApp.page.getByText("Plan body text.")).toHaveCount(0);
    await expect(
      frigateApp.page.getByRole("button", { name: "Show Step" }),
    ).toHaveCount(0);
    await expect(frigateApp.page.getByText("Step body text.")).toHaveCount(0);

    // Expanding the parent reveals the child, still collapsed.
    await frigateApp.page.getByRole("button", { name: "Show Plan" }).click();
    await expect(frigateApp.page.getByText("Plan body text.")).toBeVisible({
      timeout: 5_000,
    });
    await expect(
      frigateApp.page.getByRole("button", { name: "Show Step" }),
    ).toBeVisible({ timeout: 5_000 });
    await expect(frigateApp.page.getByText("Step body text.")).toHaveCount(0);

    await frigateApp.page.getByRole("button", { name: "Show Step" }).click();
    await expect(frigateApp.page.getByText("Step body text.")).toBeVisible({
      timeout: 5_000,
    });
    await expect(frigateApp.page.getByText("12 ms")).toBeVisible({
      timeout: 5_000,
    });

    // Collapsing the parent hides the child again.
    await frigateApp.page.getByRole("button", { name: "Hide Plan" }).click();
    await expect(
      frigateApp.page.getByRole("button", { name: "Show Step" }),
    ).toHaveCount(0);
    await expect(frigateApp.page.getByText("Step body text.")).toHaveCount(0);
    await expect(frigateApp.page.getByText("Plan body text.")).toHaveCount(0);

    // A block kind outside the known set degrades to a thinking block.
    const showThinking = frigateApp.page.getByRole("button", {
      name: "Show Thinking",
    });
    await expect(showThinking).toBeVisible({ timeout: 5_000 });
    await showThinking.click();
    await expect(frigateApp.page.getByText("Unknown kind body.")).toBeVisible({
      timeout: 5_000,
    });
  });

  test("a running block opens on its own and closes when the answer starts", async ({
    frigateApp,
  }) => {
    const startedAt = "2026-01-01T00:00:00.000Z";
    const endedAt = "2026-01-01T00:00:01.000Z";
    // Filler chunks keep the block running for a moment before the answer
    // begins, so the test can observe the automatic open state.
    const filler = Array.from({ length: 6 }, () => ({
      type: "stats",
      prompt_tokens: 1,
    }));
    await installChatStreamOverride(
      frigateApp,
      [
        { type: "conversation", conversation_id: "conv-auto" },
        {
          type: "trace",
          block: {
            id: "thought-1",
            kind: "thought",
            status: "running",
            started_at: startedAt,
          },
        },
        {
          type: "trace_delta",
          block_id: "thought-1",
          delta: "Streaming body.",
        },
        ...filler,
        {
          type: "trace_end",
          block: {
            id: "thought-1",
            kind: "thought",
            status: "complete",
            started_at: startedAt,
            ended_at: endedAt,
            content: "Streaming body.",
          },
        },
        { type: "content", delta: "Done." },
        {
          type: "messages",
          messages: [
            { role: "system", content: "sys" },
            { role: "user", content: "what happened" },
            { role: "assistant", content: "Done." },
          ],
        },
        { type: "done" },
      ],
      { chunkDelayMs: 300 },
    );

    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("what happened");
    await input.press("Enter");

    // Still running and no answer yet: the block opens on its own.
    await expect(frigateApp.page.getByText("Streaming body.")).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      frigateApp.page.getByRole("button", { name: "Hide Thinking" }),
    ).toBeVisible({ timeout: 5_000 });

    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone: number })
                .__chatStreamsDone,
          ),
        { timeout: 20_000 },
      )
      .toBe(1);

    // Once the answer started the block folded itself away again, and its
    // text never leaked into the answer.
    await expect(frigateApp.page.getByText("Done.").first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      frigateApp.page.getByRole("button", { name: "Show Thinking" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(frigateApp.page.getByText("Streaming body.")).toHaveCount(0);
  });

  test("a block the user opened stays open when the answer starts", async ({
    frigateApp,
  }) => {
    const startedAt = "2026-01-01T00:00:00.000Z";
    const endedAt = "2026-01-01T00:00:01.000Z";
    const filler = Array.from({ length: 6 }, () => ({
      type: "stats",
      prompt_tokens: 1,
    }));
    await installChatStreamOverride(
      frigateApp,
      [
        { type: "conversation", conversation_id: "conv-manual" },
        {
          type: "trace",
          block: {
            id: "thought-1",
            kind: "thought",
            status: "running",
            started_at: startedAt,
          },
        },
        { type: "trace_delta", block_id: "thought-1", delta: "Manual body." },
        {
          type: "trace_end",
          block: {
            id: "thought-1",
            kind: "thought",
            status: "complete",
            started_at: startedAt,
            ended_at: endedAt,
            content: "Manual body.",
          },
        },
        ...filler,
        { type: "content", delta: "Done." },
        {
          type: "messages",
          messages: [
            { role: "system", content: "sys" },
            { role: "user", content: "what happened" },
            { role: "assistant", content: "Done." },
          ],
        },
        { type: "done" },
      ],
      { chunkDelayMs: 300 },
    );

    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("what happened");
    await input.press("Enter");

    // The finished block arrives collapsed, and the user opens it by hand
    // before the answer starts.
    const showThinking = frigateApp.page.getByRole("button", {
      name: "Show Thinking",
    });
    await expect(showThinking).toBeVisible({ timeout: 10_000 });
    await expect(frigateApp.page.getByText("Manual body.")).toHaveCount(0);
    await showThinking.click();
    await expect(frigateApp.page.getByText("Manual body.")).toBeVisible({
      timeout: 5_000,
    });

    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone: number })
                .__chatStreamsDone,
          ),
        { timeout: 20_000 },
      )
      .toBe(1);

    // The answer arrived, but the block the user opened is still open.
    await expect(frigateApp.page.getByText("Done.").first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(frigateApp.page.getByText("Manual body.")).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      frigateApp.page.getByRole("button", { name: "Hide Thinking" }),
    ).toBeVisible({ timeout: 5_000 });
  });

  test("a run without a plan renders no empty plan block", async ({
    frigateApp,
  }) => {
    const startedAt = "2026-01-01T00:00:00.000Z";
    const endedAt = "2026-01-01T00:00:01.000Z";
    await installChatStreamOverride(frigateApp, [
      { type: "conversation", conversation_id: "conv-no-plan" },
      {
        type: "trace",
        block: {
          id: "plan-empty",
          kind: "plan",
          status: "running",
          started_at: startedAt,
        },
      },
      {
        type: "trace_end",
        block: {
          id: "plan-empty",
          kind: "plan",
          status: "complete",
          started_at: startedAt,
          ended_at: endedAt,
          content: "",
        },
      },
      {
        type: "trace",
        block: {
          id: "thought-1",
          kind: "thought",
          status: "running",
          started_at: startedAt,
        },
      },
      { type: "trace_delta", block_id: "thought-1", delta: "Only thinking." },
      {
        type: "trace_end",
        block: {
          id: "thought-1",
          kind: "thought",
          status: "complete",
          started_at: startedAt,
          ended_at: endedAt,
          content: "Only thinking.",
        },
      },
      { type: "content", delta: "Done." },
      {
        type: "messages",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "what happened" },
          { role: "assistant", content: "Done." },
        ],
      },
      { type: "done" },
    ]);

    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("what happened");
    await input.press("Enter");
    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone: number })
                .__chatStreamsDone,
          ),
        { timeout: 10_000 },
      )
      .toBe(1);

    await expect(frigateApp.page.getByText("Done.").first()).toBeVisible({
      timeout: 10_000,
    });
    // The empty plan block is dropped instead of rendering an empty row.
    await expect(
      frigateApp.page.getByRole("button", { name: /plan/i }),
    ).toHaveCount(0);
    await expect(
      frigateApp.page.getByRole("button", { name: "Show Thinking" }),
    ).toBeVisible({ timeout: 10_000 });
  });
});

test.describe("Chat — agent settings @medium", () => {
  const chunks = [
    { type: "conversation", conversation_id: "conv-1" },
    { type: "content", delta: "Hello" },
    {
      type: "messages",
      messages: [
        { role: "user", content: "hello chat" },
        { role: "assistant", content: "Hello" },
      ],
    },
    { type: "done" },
  ];

  /** Send one message and return the body the page posted. */
  async function sendAndReadRequest(app: FrigateApp) {
    const input = app.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("hello chat");
    await input.press("Enter");

    await expect
      .poll(
        async () =>
          app.page.evaluate(
            () =>
              (window as unknown as { __chatRequests: unknown[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBeGreaterThan(0);

    return app.page.evaluate(
      () =>
        (
          window as unknown as {
            __chatRequests: Array<{
              url: string;
              body: { agent?: string; mode?: string };
            }>;
          }
        ).__chatRequests[0],
    );
  }

  test("a request defaults to the read only mode and the react agent", async ({
    frigateApp,
  }) => {
    await installChatStreamOverride(frigateApp, chunks);
    await frigateApp.goto("/chat");

    const request = await sendAndReadRequest(frigateApp);

    expect(request.body.mode).toBe("readonly");
    expect(request.body.agent).toBe("react");
  });

  test("the chosen mode and agent are sent with the request", async ({
    frigateApp,
  }) => {
    // The settings dialog is a drawer at the mobile viewport.
    test.skip(!!frigateApp.isMobile, "Desktop-only");

    await installChatStreamOverride(frigateApp, chunks);
    await frigateApp.goto("/chat");

    await frigateApp.page
      .getByRole("button", { name: "Chat settings" })
      .click();
    await frigateApp.page
      .getByRole("combobox", { name: "Permission mode" })
      .click();
    await frigateApp.page.getByRole("option", { name: "Full access" }).click();
    await frigateApp.page.getByRole("combobox", { name: "Agent" }).click();
    await frigateApp.page.getByRole("option", { name: "Deep" }).click();
    // Close the settings popover so it does not cover the composer.
    await frigateApp.page.keyboard.press("Escape");

    const request = await sendAndReadRequest(frigateApp);

    expect(request.body.mode).toBe("full");
    expect(request.body.agent).toBe("deep");
  });
});

test.describe("Chat — always allow @medium", () => {
  const pausedToolCall = {
    id: "call-1",
    type: "function",
    function: {
      name: "create_export",
      arguments: JSON.stringify({ camera: "front_door" }),
    },
  };
  const pausedChain = [
    { role: "system", content: "sys" },
    { role: "user", content: "export the clip" },
    { role: "assistant", content: null, tool_calls: [pausedToolCall] },
  ];
  const pausedChunks = [
    { type: "conversation", conversation_id: "conv-allow" },
    { type: "messages", messages: pausedChain },
    {
      type: "approval_required",
      tool_calls: [
        {
          id: "call-1",
          name: "create_export",
          arguments: { camera: "front_door" },
        },
      ],
    },
    { type: "done" },
  ];
  const resumeChunks = [
    { type: "conversation", conversation_id: "conv-allow" },
    { type: "content", delta: "Export started" },
    {
      type: "messages",
      messages: [
        ...pausedChain,
        {
          role: "tool",
          tool_call_id: "call-1",
          name: "create_export",
          content: '{"id":"export-1"}',
        },
        { role: "assistant", content: "Export started" },
      ],
    },
    { type: "done" },
  ];

  /**
   * Route the always allow policy of the user to a list this test owns, so a
   * request can be told apart from what the browser kept. Returns what the
   * server was asked to do.
   */
  async function installAlwaysAllowRoute(app: FrigateApp, tools: string[]) {
    const changes: Array<{ method: string; tool?: string }> = [];

    await app.page.route("**/chat/always-allow", async (route) => {
      const method = route.request().method();

      if (method === "POST") {
        const body = route.request().postDataJSON() as { tool?: string };
        if (body.tool && !tools.includes(body.tool)) {
          tools.push(body.tool);
        }
        changes.push({ method, tool: body.tool });
      } else if (method === "DELETE") {
        tools.length = 0;
        changes.push({ method });
      } else {
        changes.push({ method });
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          method === "DELETE" ? { success: true, tools: [] } : { tools },
        ),
      });
    });

    return changes;
  }

  /** Answer the conversation restore, so a refresh stays off the network. */
  async function installEmptyConversationRoute(app: FrigateApp) {
    await app.page.route(/\/chat\/conversations\//, async (route) => {
      if (route.request().method() !== "GET") {
        return route.fallback();
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          conversation: { id: "conv-allow", title: null },
          messages: [],
          trace_blocks: [],
          pending_approvals: [],
        }),
      });
    });
  }

  /** Open the settings dialog and wait for the always allow block. */
  async function openSettings(app: FrigateApp) {
    await app.page.getByRole("button", { name: "Chat settings" }).click();
    await expect(app.page.getByText("Always allowed actions")).toBeVisible({
      timeout: 10_000,
    });
  }

  test("the always allow list comes from the server and survives a refresh", async ({
    frigateApp,
  }) => {
    // The settings dialog is a drawer at the mobile viewport.
    test.skip(!!frigateApp.isMobile, "Desktop-only");

    const tools = ["set_camera_state"];
    const changes = await installAlwaysAllowRoute(frigateApp, tools);

    await frigateApp.goto("/chat");

    await openSettings(frigateApp);
    await expect(frigateApp.page.getByText("Set Camera State")).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      frigateApp.page.getByText("None", { exact: true }),
    ).toHaveCount(0);
    await frigateApp.page.keyboard.press("Escape");

    // A refresh keeps nothing in memory and the browser stored nothing, so the
    // list can only come from the server a second time.
    await frigateApp.page.reload();
    await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });

    await openSettings(frigateApp);
    await expect(frigateApp.page.getByText("Set Camera State")).toBeVisible({
      timeout: 10_000,
    });

    const reads = changes.filter((change) => change.method === "GET");
    expect(reads.length).toBeGreaterThanOrEqual(2);
    expect(reads.every((read) => read.tool === undefined)).toBe(true);
  });

  test("always allowing a tool tells the server and keeps it after a refresh", async ({
    frigateApp,
  }) => {
    // The settings dialog is a drawer at the mobile viewport.
    test.skip(!!frigateApp.isMobile, "Desktop-only");

    const tools: string[] = [];
    const changes = await installAlwaysAllowRoute(frigateApp, tools);
    await installEmptyConversationRoute(frigateApp);
    await installChatStreamOverride(frigateApp, pausedChunks, { resumeChunks });

    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("export the clip");
    await input.press("Enter");

    const approval = frigateApp.page.getByRole("group", {
      name: /approve create export/i,
    });
    await expect(approval).toBeVisible({ timeout: 10_000 });

    await approval.getByRole("button", { name: "Always allow" }).click();

    // The decision goes on with the resume request, as it did before. The
    // first request was the message itself.
    await expect
      .poll(
        async () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatRequests: unknown[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(2);

    const request = await frigateApp.page.evaluate(
      () =>
        (
          window as unknown as {
            __chatRequests: Array<{
              body: { tool_decisions?: Record<string, string> };
            }>;
          }
        ).__chatRequests[1],
    );
    expect(request.body.tool_decisions).toEqual({ "call-1": "approve" });

    // The tool itself is now part of the policy the server holds.
    await expect
      .poll(() => changes.filter((change) => change.method === "POST").length, {
        timeout: 5_000,
      })
      .toBe(1);
    expect(changes.find((change) => change.method === "POST")?.tool).toBe(
      "create_export",
    );

    // A refresh shows what the server holds, not what this tab remembered.
    await frigateApp.page.reload();
    await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });

    await openSettings(frigateApp);
    await expect(frigateApp.page.getByText("Create Export")).toBeVisible({
      timeout: 10_000,
    });
  });
});

test.describe("Chat — agent unavailable @medium", () => {
  const chunks = [
    { type: "conversation", conversation_id: "conv-fallback" },
    {
      type: "notice",
      code: "harness_unavailable",
      message: "Agent mode is unavailable.",
    },
    { type: "content", delta: "Hello" },
    {
      type: "messages",
      messages: [
        { role: "user", content: "hello chat" },
        { role: "assistant", content: "Hello" },
      ],
    },
    { type: "done" },
  ];

  test("a notice explains agent mode is unavailable and chat keeps working", async ({
    frigateApp,
  }) => {
    await installChatStreamOverride(frigateApp, chunks);
    await frigateApp.goto("/chat");

    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill("hello chat");
    await input.press("Enter");

    // The server answered with the built-in loop and said so.
    const notice = frigateApp.page
      .getByRole("status")
      .filter({ hasText: "Agent mode is unavailable" });
    await expect(notice).toBeVisible({ timeout: 10_000 });
    await expect(
      frigateApp.page.getByText("Hello", { exact: true }).first(),
    ).toBeVisible();

    // A notice is not an error, so the composer stays usable and the
    // conversation continues. Wait for this turn to end first, because a
    // message sent while a turn is in flight is dropped.
    await expect(input).toBeEnabled();
    await expect
      .poll(
        async () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatStreamsDone?: number })
                .__chatStreamsDone ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(1);
    await expect(input).toHaveAttribute("aria-busy", "false", {
      timeout: 5_000,
    });

    await input.fill("again please");
    await input.press("Enter");

    await expect
      .poll(
        async () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatRequests: unknown[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(2);

    const second = await frigateApp.page.evaluate(
      () =>
        (
          window as unknown as {
            __chatRequests: Array<{
              body: {
                conversation_id?: string;
                message?: { content?: string };
              };
            }>;
          }
        ).__chatRequests[1].body,
    );

    expect(second.conversation_id).toBe("conv-fallback");
    expect(second.message?.content).toBe("again please");
    await expect(
      frigateApp.page.getByText("Hello", { exact: true }).first(),
    ).toBeVisible();
  });
});

test.describe("Chat — mobile @medium @mobile", () => {
  test.skip(({ frigateApp }) => !frigateApp.isMobile, "Mobile-only");

  test("chat input is focusable at mobile viewport", async ({ frigateApp }) => {
    await frigateApp.goto("/chat");
    const input = frigateApp.page.getByPlaceholder(/ask/i);
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.focus();
    await expect(input).toBeFocused();
  });
});

/**
 * Chat model selector -- MEDIUM tier.
 *
 * The chat page only lists the models of Generative AI providers that hold the
 * chat role, defaults to that provider's configured model, and sends the
 * user's choice with every completion request. The stream is mocked so the
 * test can assert the outgoing body without a real model.
 */

import { test, expect, type FrigateApp } from "../fixtures/frigate-test";

type ChatRequest = {
  body?: { model?: string };
};

async function installChatStream(app: FrigateApp) {
  await app.page.addInitScript(() => {
    (window as unknown as { __chatRequests: unknown[] }).__chatRequests = [];
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : (input as Request).url;
      if (!url.includes("chat/completion")) {
        return originalFetch.call(window, input as RequestInfo, init);
      }
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : null;
      (window as unknown as { __chatRequests: unknown[] }).__chatRequests.push({
        url,
        body,
      });
      const chunks = [
        { type: "conversation", conversation_id: "conv-model" },
        { type: "content", delta: "Hello" },
        {
          type: "messages",
          messages: [
            { role: "system", content: "sys" },
            { role: "user", content: "Hello" },
            { role: "assistant", content: "Hello" },
          ],
        },
        { type: "done" },
      ];
      return new Response(
        chunks.map((chunk) => JSON.stringify(chunk)).join("\n") + "\n",
        { status: 200, headers: { "Content-Type": "application/x-ndjson" } },
      );
    };
  });
}

async function mockChatModels(
  page: FrigateApp["page"],
  provider: Record<string, unknown>,
) {
  await page.route("**/api/genai/models", (route) =>
    route.fulfill({ json: { local: provider } }),
  );
}

test.describe("chat model selector @medium @mobile", () => {
  test("lists only the model configured for the chat role and sends it", async ({
    frigateApp,
  }) => {
    await mockChatModels(frigateApp.page, {
      models: ["qwen2.5", "qwen2.5-mini", "unused-model"],
      roles: ["chat"],
      supports_toggleable_thinking: false,
      supports_embeddings: false,
      supports_transcription: false,
      default_model: "qwen2.5",
    });
    await installChatStream(frigateApp);
    await frigateApp.goto("/chat");

    const selector = frigateApp.page.getByRole("combobox", {
      name: "Select chat model",
    });
    await expect(selector).toBeVisible();
    await expect(selector).toContainText("qwen2.5");

    await selector.click();
    await expect(
      frigateApp.page.getByRole("option", { name: "qwen2.5" }),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByRole("option", { name: "qwen2.5-mini" }),
    ).toHaveCount(0);
    await expect(
      frigateApp.page.getByRole("option", { name: "unused-model" }),
    ).toHaveCount(0);
    await frigateApp.page.keyboard.press("Escape");

    await frigateApp.page.getByPlaceholder(/ask/i).fill("Hello");
    await frigateApp.page.getByPlaceholder(/ask/i).press("Enter");

    await expect
      .poll(
        () =>
          frigateApp.page.evaluate(
            () =>
              (window as unknown as { __chatRequests?: ChatRequest[] })
                .__chatRequests?.length ?? 0,
          ),
        { timeout: 5000 },
      )
      .toBe(1);
    const requests = await frigateApp.page.evaluate(
      () =>
        (window as unknown as { __chatRequests: ChatRequest[] }).__chatRequests,
    );
    expect(requests[0].body?.model).toBe("qwen2.5");
  });

  test("is hidden when no provider holds the chat role", async ({
    frigateApp,
  }) => {
    await mockChatModels(frigateApp.page, {
      models: ["qwen2.5"],
      roles: ["descriptions"],
      supports_toggleable_thinking: false,
      supports_embeddings: false,
      supports_transcription: false,
      default_model: "qwen2.5",
    });
    await frigateApp.goto("/chat");

    await expect(
      frigateApp.page.getByRole("combobox", { name: "Select chat model" }),
    ).toHaveCount(0);
    await expect(frigateApp.page.getByPlaceholder(/ask/i)).toBeVisible();
  });
});

/**
 * Fast behavior triage config tests -- MEDIUM tier.
 *
 * The triage form is camera-level GenAI config. These tests cover the
 * defaults, the missing-descriptions warning, zone selection and clearing,
 * the prompt template editor, and the values sent on save.
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "../../fixtures/frigate-test";
import type { Page } from "@playwright/test";
import { configFactory } from "../../fixtures/mock-data/config";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_SCHEMA = JSON.parse(
  readFileSync(
    resolve(__dirname, "../../fixtures/mock-data/config-schema.json"),
    "utf-8",
  ),
);

const GLOBAL_URL = "/settings?page=globalReview";
const CAMERA_URL = "/settings?page=cameraReview&camera=front_door";
const COORDINATES = "0.1,0.1,0.5,0.1,0.5,0.5,0.1,0.5";

const FILTERS = {
  person: {
    min_area: 5000,
    max_area: 24000000,
    min_ratio: 0,
    max_ratio: 24000000,
    threshold: 0.7,
    min_score: 0.5,
    mask: {},
  },
};

type FastTriage = {
  enabled?: boolean;
  required_zones?: string[];
  cooldown?: number;
  retry_interval?: number;
  max_attempts?: number;
  model_timeout?: number;
  total_budget?: number;
  notify?: boolean;
  prompt?: string | null;
};

const BUILTIN_PROMPT =
  "Report dangerous behaviors or phenomena. Normal walking MUST NOT be reported. Camera: $camera";

const PROMPT_VARIABLES = [
  { name: "camera", description: "Camera name for the review." },
  {
    name: "review_start",
    description: "Formatted local time when the review started.",
  },
  {
    name: "zones",
    description: "Comma-separated zones involved in the review, or None.",
  },
  {
    name: "people_tracked",
    description: "Number of people currently tracked.",
  },
  { name: "frame_times", description: "Chronological frame list." },
  {
    name: "preferred_language",
    description: "Language sentence, or an empty string.",
  },
];

async function installRoutes(
  page: Page,
  fastTriage: FastTriage,
  cameraZones = false,
) {
  const genai = { preferred_language: "English", fast_triage: fastTriage };
  const config = configFactory({
    review: { genai },
    cameras: {
      front_door: {
        ...(cameraZones
          ? {
              zones: {
                driveway: {
                  coordinates: COORDINATES,
                  enabled: true,
                  inertia: 3,
                  loitering_time: 0,
                  objects: [],
                  filters: FILTERS,
                  color: [128, 128, 0],
                },
                yard: {
                  coordinates: COORDINATES,
                  enabled: true,
                  inertia: 3,
                  loitering_time: 0,
                  objects: [],
                  filters: FILTERS,
                  color: [0, 128, 128],
                },
              },
            }
          : {}),
        review: { genai },
      },
    },
  });

  let lastSavedConfig: unknown = null;

  await page.route("**/api/config/schema.json", (route) =>
    route.fulfill({ json: CONFIG_SCHEMA }),
  );
  await page.route("**/api/config", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: config });
    }
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/api/config/set", async (route) => {
    lastSavedConfig = route.request().postDataJSON();
    await route.fulfill({ json: { success: true, require_restart: false } });
  });
  await page.route("**/api/config/raw_paths", (route) =>
    route.fulfill({ json: { review: { genai } } }),
  );
  await page.route("**/api/genai/roles", (route) =>
    route.fulfill({
      json: { chat: { name: "chat", model: "mock", context_size: 32000 } },
    }),
  );
  await page.route("**/api/genai/fast_triage_prompt", (route) =>
    route.fulfill({
      json: { template: BUILTIN_PROMPT, placeholders: PROMPT_VARIABLES },
    }),
  );

  return { capturedConfig: () => lastSavedConfig };
}

async function expandHeading(page: Page, name: string | RegExp) {
  const heading = page.getByRole("heading", { name, exact: true }).first();
  await heading.waitFor();
  const trigger = heading.locator("xpath=ancestor::*[@aria-expanded][1]");
  if ((await trigger.getAttribute("aria-expanded")) !== "true") {
    await trigger.click();
  }
}

async function openFastTriage(page: Page, url: string) {
  await page.goto(url);
  await page.waitForSelector("#pageRoot", { timeout: 10_000 });
  await expandHeading(page, /GenAI config|生成式 AI 配置/);
  await expandHeading(page, /Fast behavior triage|快速行为研判/);
  await expect(
    page.locator("#root_genai_fast_triage_enabled:visible"),
  ).toBeVisible();
}

test.describe("fast behavior triage config @medium", () => {
  test("shows disabled defaults, warns without a descriptions provider, and saves", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, {});
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const enabled = frigateApp.page.locator(
      "#root_genai_fast_triage_enabled:visible",
    );
    const cooldown = frigateApp.page
      .locator("#root_genai_fast_triage_cooldown:visible")
      .locator("xpath=..");
    const notify = frigateApp.page.locator(
      "#root_genai_fast_triage_notify:visible",
    );

    await expect(enabled).not.toBeChecked();
    await expect(cooldown).toContainText("60");
    await expect(notify).not.toBeChecked();

    await enabled.click();
    await expect(
      frigateApp.page.getByText(
        "Fast behavior triage is enabled, but no GenAI provider with the 'descriptions' role is configured. Fast triage results will be unavailable.",
      ),
    ).toBeVisible();

    await notify.click();
    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          review: {
            genai: {
              fast_triage: {
                enabled: true,
                notify: true,
              },
            },
          },
        },
      });
  });

  test("selects camera zones and saves them as a list", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(
      frigateApp.page,
      { enabled: true },
      true,
    );
    await openFastTriage(frigateApp.page, CAMERA_URL);

    await expect(
      frigateApp.page.getByText(
        /maximum attempts value includes the first check/i,
      ),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText(
        /total budget must be greater than the model timeout/i,
      ),
    ).toBeVisible();

    const limit = frigateApp.page.locator("#select-fast-triage-zones");
    await limit.scrollIntoViewIfNeeded();
    await expect(limit).not.toBeChecked();

    await limit.click();
    await frigateApp.page.locator("#fast-triage-zone-driveway").click();
    await frigateApp.page.locator("#fast-triage-zone-yard").click();

    await expect(
      frigateApp.page.getByText(/can trigger when a person is in/),
    ).toContainText("driveway and yard");

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          cameras: {
            front_door: {
              review: {
                genai: {
                  fast_triage: {
                    required_zones: ["driveway", "yard"],
                  },
                },
              },
            },
          },
        },
      });
  });

  test("clearing the zone limit saves an empty list", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(
      frigateApp.page,
      { enabled: true, required_zones: ["driveway"] },
      true,
    );
    await openFastTriage(frigateApp.page, CAMERA_URL);

    const limit = frigateApp.page.locator("#select-fast-triage-zones");
    await limit.scrollIntoViewIfNeeded();
    await expect(limit).toBeChecked();
    await expect(
      frigateApp.page.locator("#fast-triage-zone-driveway"),
    ).toBeChecked();

    await limit.click();
    await expect(
      frigateApp.page.getByText(/can trigger for any person/),
    ).toBeVisible();

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          cameras: {
            front_door: {
              review: {
                genai: {
                  fast_triage: {
                    required_zones: [],
                  },
                },
              },
            },
          },
        },
      });
  });

  test("keeps the cooldown at the configured maximum", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, {});
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const cooldown = frigateApp.page
      .locator("#root_genai_fast_triage_cooldown:visible")
      .getByRole("slider");
    await expect(cooldown).toHaveAttribute("aria-valuemax", "3600");
    await expect(cooldown).toHaveAttribute("aria-valuenow", "60");

    await cooldown.focus();
    await frigateApp.page.keyboard.press("End");
    await expect(cooldown).toHaveAttribute("aria-valuenow", "3600");

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          review: {
            genai: {
              fast_triage: {
                cooldown: 3600,
              },
            },
          },
        },
      });
  });

  test("shows retry and timeout defaults and saves updated values", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, {});
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const retry = frigateApp.page
      .locator("#root_genai_fast_triage_retry_interval:visible")
      .getByRole("slider");
    const attempts = frigateApp.page
      .locator("#root_genai_fast_triage_max_attempts:visible")
      .getByRole("slider");
    const modelTimeout = frigateApp.page
      .locator("#root_genai_fast_triage_model_timeout:visible")
      .getByRole("slider");
    const totalBudget = frigateApp.page
      .locator("#root_genai_fast_triage_total_budget:visible")
      .getByRole("slider");

    await expect(retry).toHaveAttribute("aria-valuenow", "60");
    await expect(attempts).toHaveAttribute("aria-valuenow", "5");
    await expect(modelTimeout).toHaveAttribute("aria-valuenow", "10");
    await expect(totalBudget).toHaveAttribute("aria-valuenow", "16");

    await retry.focus();
    await frigateApp.page.keyboard.press("ArrowRight");
    await attempts.focus();
    await frigateApp.page.keyboard.press("End");
    await modelTimeout.focus();
    await frigateApp.page.keyboard.press("ArrowRight");
    await totalBudget.focus();
    await frigateApp.page.keyboard.press("End");

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          review: {
            genai: {
              fast_triage: {
                retry_interval: 61,
                max_attempts: 20,
                model_timeout: 11,
                total_budget: 120,
              },
            },
          },
        },
      });
  });

  test("blocks total budget that is not greater than model timeout", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, {});
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const modelTimeout = frigateApp.page
      .locator("#root_genai_fast_triage_model_timeout:visible")
      .getByRole("slider");
    const totalBudget = frigateApp.page
      .locator("#root_genai_fast_triage_total_budget:visible")
      .getByRole("slider");

    await modelTimeout.focus();
    await frigateApp.page.keyboard.press("End");
    await expect(modelTimeout).toHaveAttribute("aria-valuenow", "60");
    await expect(totalBudget).toHaveAttribute("aria-valuenow", "16");

    await expect(
      frigateApp.page
        .getByText(/^Total budget must be greater than the model timeout\.$/)
        .first(),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();
  });

  test("shows the built-in prompt in the merged editor and saves a custom prompt", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, { enabled: true });
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    await expect(
      frigateApp.page.getByText("Fast triage prompt", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText("Using built-in prompt", { exact: true }),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText("Camera name for the review."),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByRole("button", {
        name: "Start from built-in prompt",
        exact: true,
      }),
    ).toHaveCount(0);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await expect(prompt).toHaveValue(BUILTIN_PROMPT);

    await prompt.fill("Custom prompt for $camera.");
    await expect(
      frigateApp.page.getByText("Custom prompt in use", { exact: true }),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText(
        "This custom prompt replaces the built-in prompt completely.",
      ),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText(
        /The fast triage dialog shows only the title, description, score, and risk level/,
      ),
    ).toBeVisible();

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          review: {
            genai: {
              fast_triage: {
                prompt: "Custom prompt for $camera.",
              },
            },
          },
        },
      });
  });

  test("shows a saved custom prompt in the merged editor", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, {
      enabled: true,
      prompt: "Custom prompt for $camera.",
    });
    await openFastTriage(frigateApp.page, CAMERA_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await expect(prompt).toHaveValue("Custom prompt for $camera.");
    await expect(
      frigateApp.page.getByText("Custom prompt in use", { exact: true }),
    ).toBeVisible();
  });

  test("restores the system built-in prompt with an icon-only button", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, {
      enabled: true,
      prompt: "Custom prompt for $camera.",
    });
    await openFastTriage(frigateApp.page, CAMERA_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await expect(prompt).toHaveValue("Custom prompt for $camera.");

    const restore = frigateApp.page.getByRole("button", {
      name: "Restore system built-in prompt",
      exact: true,
    });
    await expect(restore).toBeEnabled();
    await expect(restore).toHaveText("");
    await expect(restore).toHaveAttribute(
      "title",
      "Restore system built-in prompt",
    );
    expect(capture.capturedConfig()).toBeNull();

    await restore.click();
    await expect(prompt).toHaveValue(BUILTIN_PROMPT);
    await expect(
      frigateApp.page.getByText("Using built-in prompt", { exact: true }),
    ).toBeVisible();
    expect(capture.capturedConfig()).toBeNull();

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          cameras: {
            front_door: {
              review: {
                genai: {
                  fast_triage: {
                    prompt: "",
                  },
                },
              },
            },
          },
        },
      });
  });

  test("retries the built-in prompt after a load failure with an icon-only button", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    await frigateApp.page.unroute("**/api/genai/fast_triage_prompt");
    let attempts = 0;
    await frigateApp.page.route(
      "**/api/genai/fast_triage_prompt",
      async (route) => {
        attempts += 1;
        if (attempts === 1) {
          await route.fulfill({ status: 500, json: { message: "failed" } });
          return;
        }
        await route.fulfill({
          json: { template: BUILTIN_PROMPT, placeholders: PROMPT_VARIABLES },
        });
      },
    );
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    await expect(
      frigateApp.page.getByText(
        "Could not load the built-in prompt. You can still edit and save a custom prompt.",
      ),
    ).toBeVisible();
    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await prompt.fill("Custom prompt while the template is unavailable.");
    await expect(prompt).toHaveValue(
      "Custom prompt while the template is unavailable.",
    );

    const retry = frigateApp.page.getByRole("button", {
      name: "Retry",
      exact: true,
    });
    await expect(retry).toHaveText("");
    await retry.click();

    const restore = frigateApp.page.getByRole("button", {
      name: "Restore system built-in prompt",
      exact: true,
    });
    await expect(restore).toBeEnabled();
    await restore.click();
    await expect(prompt).toHaveValue(BUILTIN_PROMPT);
  });

  test("translates the prompt and applies the preview with icon-only actions", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, { enabled: true });
    const polishRequests: Record<string, unknown>[] = [];
    const translated = "Translated prompt for $camera.";
    await frigateApp.page.route("**/api/genai/polish", async (route) => {
      polishRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { markdown: translated } });
    });
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    const source = "Custom prompt for $camera.";
    await prompt.fill(source);

    const translate = frigateApp.page.getByRole("button", {
      name: "Translate to local language",
      exact: true,
    });
    await expect(translate).toBeEnabled();
    await expect(translate).toHaveText("");
    await translate.click();

    await expect.poll(() => polishRequests.length, { timeout: 5_000 }).toBe(1);
    expect(polishRequests[0]).toMatchObject({
      text: source,
      language: "English",
      prompt_type: "fast_triage",
    });
    await expect(
      frigateApp.page.getByText("Translation preview", { exact: true }),
    ).toBeVisible();
    await expect(frigateApp.page.getByText(translated)).toBeVisible();

    const apply = frigateApp.page.getByRole("button", {
      name: "Apply translation",
      exact: true,
    });
    const cancel = frigateApp.page.getByRole("button", {
      name: "Cancel translation",
      exact: true,
    });
    await expect(apply).toHaveText("");
    await expect(cancel).toHaveText("");
    await apply.click();

    await expect(prompt).toHaveValue(translated);
    await expect(
      frigateApp.page.getByText("Custom prompt in use", { exact: true }),
    ).toBeVisible();
    expect(capture.capturedConfig()).toBeNull();

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          review: {
            genai: {
              fast_triage: {
                prompt: translated,
              },
            },
          },
        },
      });
  });

  test("cancels a translation preview without changing the prompt", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    await frigateApp.page.route("**/api/genai/polish", (route) =>
      route.fulfill({ json: { markdown: "Translated prompt for $camera." } }),
    );
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    const source = "Custom prompt for $camera.";
    await prompt.fill(source);
    await frigateApp.page
      .getByRole("button", {
        name: "Translate to local language",
        exact: true,
      })
      .click();
    await expect(
      frigateApp.page.getByText("Translation preview", { exact: true }),
    ).toBeVisible();

    await frigateApp.page
      .getByRole("button", { name: "Cancel translation", exact: true })
      .click();
    await expect(
      frigateApp.page.getByText("Translation preview", { exact: true }),
    ).toHaveCount(0);
    await expect(prompt).toHaveValue(source);
  });

  test("translates to the current UI language", async ({ frigateApp }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    const polishRequests: Record<string, unknown>[] = [];
    await frigateApp.page.route("**/api/genai/polish", async (route) => {
      polishRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { markdown: "翻译后的提示词 $camera。" } });
    });
    await frigateApp.page.addInitScript(() =>
      localStorage.setItem("frigate-ui-language", "zh-CN"),
    );
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await prompt.fill("自定义提示词 $camera。");
    await frigateApp.page
      .getByRole("button", { name: "转换成本地语言", exact: true })
      .click();

    await expect.poll(() => polishRequests.length, { timeout: 5_000 }).toBe(1);
    expect(polishRequests[0]).toMatchObject({
      text: "自定义提示词 $camera。",
      language: "Simplified Chinese",
      prompt_type: "fast_triage",
    });
  });

  test("localizes the fast triage prompt title in Chinese", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    await frigateApp.page.addInitScript(() =>
      localStorage.setItem("frigate-ui-language", "zh-CN"),
    );
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    await expect(
      frigateApp.page.getByText("快速研判提示词", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText("Fast triage prompt", { exact: true }),
    ).toHaveCount(0);
  });

  test("rejects translations that drop prompt variables", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    await frigateApp.page.route("**/api/genai/polish", (route) =>
      route.fulfill({ json: { markdown: "Translated without variables." } }),
    );
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await prompt.fill("Custom prompt for $camera.");
    await frigateApp.page
      .getByRole("button", {
        name: "Translate to local language",
        exact: true,
      })
      .click();

    await expect(
      frigateApp.page.getByText(
        "The translation is missing required variables: $camera",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByText("Translation preview", { exact: true }),
    ).toHaveCount(0);
    await expect(prompt).toHaveValue("Custom prompt for $camera.");
  });

  test("warns when no chat role is configured", async ({ frigateApp }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    await frigateApp.page.unroute("**/api/genai/roles");
    await frigateApp.page.route("**/api/genai/roles", (route) =>
      route.fulfill({ json: {} }),
    );
    const polishRequests: Record<string, unknown>[] = [];
    await frigateApp.page.route("**/api/genai/polish", async (route) => {
      polishRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { markdown: "Translated prompt." } });
    });
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await prompt.fill("Custom prompt for $camera.");
    const translate = frigateApp.page.getByRole("button", {
      name: "Translate to local language",
      exact: true,
    });
    await expect(translate).toBeEnabled();
    await translate.click();

    await expect(
      frigateApp.page.getByText(
        "Assign a model to the chat role before translating.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(polishRequests).toHaveLength(0);
  });

  test("shows an error when translation fails", async ({ frigateApp }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    await frigateApp.page.route("**/api/genai/polish", (route) =>
      route.fulfill({
        status: 502,
        json: { message: "provider failed" },
      }),
    );
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await prompt.fill("Custom prompt for $camera.");
    await frigateApp.page
      .getByRole("button", {
        name: "Translate to local language",
        exact: true,
      })
      .click();

    await expect(
      frigateApp.page.getByText("Translation failed: provider failed", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(prompt).toHaveValue("Custom prompt for $camera.");
    await expect(
      frigateApp.page.getByText("Translation preview", { exact: true }),
    ).toHaveCount(0);
  });

  test("blocks a prompt longer than 20000 characters", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, { enabled: true });
    const polishRequests: Record<string, unknown>[] = [];
    await frigateApp.page.route("**/api/genai/polish", async (route) => {
      polishRequests.push(route.request().postDataJSON());
      await route.fulfill({ json: { markdown: "unused" } });
    });
    await openFastTriage(frigateApp.page, GLOBAL_URL);

    const prompt = frigateApp.page.locator("#root_genai_fast_triage_prompt");
    await prompt.fill("a".repeat(20001));

    await expect(
      frigateApp.page.getByText(
        "The prompt must be at most 20000 characters.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      frigateApp.page.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();

    await frigateApp.page
      .getByRole("button", {
        name: "Translate to local language",
        exact: true,
      })
      .click();
    await expect(
      frigateApp.page.getByText(/The translated prompt is too long/),
    ).toBeVisible();
    expect(polishRequests).toHaveLength(0);
  });
});

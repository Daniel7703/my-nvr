/**
 * Review GenAI config UI tests -- MEDIUM tier.
 *
 * `preferred_language` is a free-form string in the schema, so the UI offers
 * the same languages as the UI language switcher, labeled in the current
 * interface language while saving the English language name. `response_style`
 * keeps its enum value in the config and localizes only the option labels.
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

const SETTINGS_URL = "/settings?page=globalReview";

type GenaiReview = {
  enabled?: boolean;
  preferred_language?: string;
  response_style?: string;
};

async function installRoutes(page: Page, genai: GenaiReview) {
  const config = configFactory({ review: { genai } });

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

  return { capturedConfig: () => lastSavedConfig };
}

async function openGenaiSection(page: Page) {
  await page.goto(SETTINGS_URL);
  await page.waitForSelector("#pageRoot", { timeout: 10_000 });

  const heading = page.getByText(/GenAI config|生成式 AI 配置/).first();
  await heading.click();
  await expect(page.locator("#root_genai_preferred_language")).toBeVisible();
}

test.describe("review GenAI config labels @medium", () => {
  test("preferred language lists the UI languages and saves the English name", async ({
    frigateApp,
  }) => {
    const capture = await installRoutes(frigateApp.page, {
      preferred_language: "Spanish",
      response_style: "concise",
    });
    await openGenaiSection(frigateApp.page);

    const preferred = frigateApp.page.locator("#root_genai_preferred_language");
    await expect(preferred).toContainText("Español (Spanish)");

    await preferred.click();
    const options = frigateApp.page.getByRole("option");
    await expect(options).toHaveCount(34);
    await expect(
      frigateApp.page.getByRole("option", {
        name: "简体中文 (Simplified Chinese)",
      }),
    ).toBeVisible();
    await frigateApp.page
      .getByRole("option", { name: "简体中文 (Simplified Chinese)" })
      .click();

    await expect(preferred).toContainText("简体中文 (Simplified Chinese)");

    const style = frigateApp.page.locator("#root_genai_response_style");
    await expect(style).toContainText("Concise");
    await style.click();
    await frigateApp.page.getByRole("option", { name: "Detailed" }).click();

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect
      .poll(() => capture.capturedConfig(), { timeout: 5_000 })
      .toMatchObject({
        config_data: {
          review: {
            genai: {
              preferred_language: "Simplified Chinese",
              response_style: "detailed",
            },
          },
        },
      });
  });

  test("a saved language outside the list stays selectable", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, { preferred_language: "Klingon" });
    await openGenaiSection(frigateApp.page);

    const preferred = frigateApp.page.locator("#root_genai_preferred_language");
    await expect(preferred).toContainText("Klingon");

    await preferred.click();
    await expect(
      frigateApp.page.getByRole("option", { name: "Klingon" }),
    ).toBeVisible();
  });

  test("Chinese UI localizes labels without changing saved values", async ({
    frigateApp,
  }) => {
    await frigateApp.page.addInitScript(() => {
      localStorage.setItem("frigate-ui-language", "zh-CN");
    });
    const capture = await installRoutes(frigateApp.page, {
      preferred_language: "Spanish",
      response_style: "concise",
    });
    await openGenaiSection(frigateApp.page);

    const preferred = frigateApp.page.locator("#root_genai_preferred_language");
    await expect(preferred).toContainText("西班牙语 (Español)");

    const style = frigateApp.page.locator("#root_genai_response_style");
    await expect(style).toContainText("简洁");

    await preferred.click();
    const zhOption = frigateApp.page.getByRole("option", {
      name: "简体中文",
      exact: true,
    });
    await expect(zhOption).toBeVisible();
    await zhOption.click();
    await expect(preferred).toContainText("简体中文");

    await frigateApp.page
      .getByRole("button", { name: "保存", exact: true })
      .click();

    await expect
      .poll(
        () => {
          const cfg = capture.capturedConfig() as {
            config_data?: {
              review?: { genai?: { preferred_language?: string } };
            };
          } | null;
          return cfg?.config_data?.review?.genai?.preferred_language;
        },
        { timeout: 5_000 },
      )
      .toBe("Simplified Chinese");
  });
});

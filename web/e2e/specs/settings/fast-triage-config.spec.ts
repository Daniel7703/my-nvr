/**
 * Fast behavior triage config tests -- MEDIUM tier.
 *
 * The triage form is camera-level GenAI config. These tests cover the
 * defaults, the missing-descriptions warning, zone selection and clearing,
 * the cooldown bounds, and the values sent on save.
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
};

async function installRoutes(
  page: Page,
  fastTriage: FastTriage,
  cameraZones = false,
) {
  const genai = { preferred_language: "English", fast_triage: fastTriage };
  const config = configFactory({
    review: { genai },
    ...(cameraZones
      ? {
          cameras: {
            front_door: {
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
              review: { genai },
            },
          },
        }
      : {}),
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
  await expandHeading(page, "Fast behavior triage");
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
});

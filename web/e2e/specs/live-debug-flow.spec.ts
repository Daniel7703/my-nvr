/**
 * Live debug flow overlay tests -- MEDIUM tier.
 *
 * The debug view draws counting lines in the latest-frame image and shows a
 * current-hour panel beside it. This test enables the debug overlay for a
 * camera with one configured line and checks that the frame request carries
 * the flow flag and that the panel renders the summary counts.
 */

import { test, expect } from "../fixtures/frigate-test";
import type { Page } from "@playwright/test";
import { configFactory } from "../fixtures/mock-data/config";

// A 1x1 transparent PNG so the debug image finishes loading.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const SUMMARY = {
  totals: [
    {
      camera: "front_door",
      line: "mid",
      direction: "in",
      label: "person",
      count: 3,
    },
    {
      camera: "front_door",
      line: "mid",
      direction: "out",
      label: "person",
      count: 1,
    },
  ],
  series: [],
  start: 0,
  end: 3600,
  bucket: "hour",
};

async function installRoutes(page: Page) {
  const config = configFactory({
    cameras: {
      front_door: {
        flow_counting: {
          enabled: true,
          retention_days: 0,
          lines: [
            {
              name: "mid",
              enabled: true,
              coordinates: [
                [0.2, 0.5],
                [0.8, 0.5],
              ],
              labels: ["person"],
              forward: "in",
              reverse: "out",
              anchor: "bottom_center",
              hysteresis: 0.02,
              cooldown: 2,
            },
          ],
        },
      },
    },
  } as never);

  await page.route("**/api/config", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: config });
    }
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/api/flow/summary**", (route) =>
    route.fulfill({ json: SUMMARY }),
  );
  await page.route("**/api/*/latest.webp**", (route) =>
    route.fulfill({ body: PIXEL, contentType: "image/png" }),
  );
}

test.describe("live debug flow overlay @medium", () => {
  test("flow option is available in the mobile debug view @mobile", async ({
    frigateApp,
  }) => {
    test.skip(!frigateApp.isMobile, "Mobile-only smoke check");
    await installRoutes(frigateApp.page);
    await frigateApp.goto("/?debug=true#front_door");
    await expect(frigateApp.page.locator("#flow")).toBeVisible({
      timeout: 10_000,
    });
  });

  test("flow toggle draws lines and shows current-hour counts", async ({
    frigateApp,
  }) => {
    test.skip(frigateApp.isMobile, "Debug settings are desktop-only");
    await installRoutes(frigateApp.page);
    await frigateApp.goto("/?debug=true#front_door");

    const flowSwitch = frigateApp.page.locator("#flow");
    await expect(flowSwitch).toBeVisible({ timeout: 10_000 });
    const flowRequest = frigateApp.page.waitForRequest(
      (request) =>
        request.url().includes("/latest.webp") &&
        request.url().includes("flow=1"),
      { timeout: 10_000 },
    );
    await flowSwitch.click();

    await flowRequest;
    await expect(
      frigateApp.page.locator('[data-testid="flow-debug-panel"]'),
    ).toBeVisible();
    await expect(frigateApp.page.getByText("Current hour")).toBeVisible();
    await expect(
      frigateApp.page.locator('[data-testid="flow-debug-count-mid-in"]'),
    ).toHaveText("3");
    await expect(
      frigateApp.page.locator('[data-testid="flow-debug-count-mid-out"]'),
    ).toHaveText("1");
  });
});

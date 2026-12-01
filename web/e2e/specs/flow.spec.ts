/**
 * Flow counting page tests -- MEDIUM tier.
 *
 * The page must keep its totals current while it stays open: counts are
 * written in batches and pushed over the websocket, with a slow poll as a
 * fallback. Both paths are covered here.
 */

import { test, expect } from "../fixtures/frigate-test";
import type { Page } from "@playwright/test";

const LINES = {
  lines: [
    {
      camera: "front_door",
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
    },
  ],
};

function summary(count: number) {
  return {
    totals: [
      {
        camera: "front_door",
        line: "mid",
        direction: "in",
        label: "person",
        count,
      },
    ],
    series: [],
    start: 0,
    end: 3600,
    bucket: "hour",
  };
}

async function installRoutes(page: Page, counts: number[]) {
  const requests: URL[] = [];

  await page.route("**/api/flow/lines**", (route) =>
    route.fulfill({ json: LINES }),
  );
  await page.route("**/api/flow/summary**", (route) => {
    requests.push(new URL(route.request().url()));
    const index = Math.min(requests.length - 1, counts.length - 1);
    return route.fulfill({ json: summary(counts[index]) });
  });

  return requests;
}

test.describe("flow counting page @medium", () => {
  test("polling keeps the totals current", async ({ frigateApp }) => {
    const requests = await installRoutes(frigateApp.page, [2, 4]);
    await frigateApp.goto("/flow");

    await expect(frigateApp.page.getByTestId("flow-total")).toHaveText("2");

    // The next poll returns the newer count without a reload.
    await expect(frigateApp.page.getByTestId("flow-total")).toHaveText("4", {
      timeout: 12_000,
    });
    expect(requests.length).toBeGreaterThanOrEqual(2);

    // The default window stays open ended so every poll asks for the latest
    // 24 hours instead of the range from when the page first mounted.
    expect(requests[0].searchParams.has("start")).toBe(false);
    expect(requests[0].searchParams.has("end")).toBe(false);
  });

  test("flow_counting websocket message refreshes immediately", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, [2, 7]);
    await frigateApp.goto("/flow");

    await expect(frigateApp.page.getByTestId("flow-total")).toHaveText("2");

    frigateApp.ws.send("flow_counting", {
      camera: "front_door",
      line: "mid",
      direction: "in",
      label: "person",
      bucket_start: new Date().toISOString(),
      count: 5,
      total: 7,
      timestamp: Date.now() / 1000,
    });

    // Faster than the 5s poll, so this proves the websocket path did the work.
    await expect(frigateApp.page.getByTestId("flow-total")).toHaveText("7", {
      timeout: 4_000,
    });
  });

  test("flow totals render on mobile @mobile", async ({ frigateApp }) => {
    test.skip(!frigateApp.isMobile, "Mobile-only smoke check");
    await installRoutes(frigateApp.page, [2]);
    await frigateApp.goto("/flow");

    await expect(frigateApp.page.getByTestId("flow-total")).toHaveText("2");
  });
});

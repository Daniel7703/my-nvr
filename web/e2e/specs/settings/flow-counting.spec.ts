/**
 * Flow counting line editor tests -- MEDIUM tier.
 *
 * Counting lines are stored in relative 0-1 coordinates but edited on a
 * pixel-sized canvas. This test places both endpoints by clicking the camera
 * preview, then pins the saved body to that same camera section.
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

const SETTINGS_URL = "/settings?page=cameraFlowCounting&camera=front_door";
const CANVAS = '[data-testid="flow-lines-canvas"] canvas';

// A 1x1 transparent PNG so the Konva stage finishes loading its snapshot.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type ConfigSetRequest = { url: string; body: Record<string, unknown> };

async function installRoutes(page: Page) {
  const config = configFactory({
    cameras: {
      front_door: {
        flow_counting: {
          enabled: true,
          retention_days: 0,
          lines: [
            {
              name: "entry",
              enabled: true,
              coordinates: [],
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

  const requests: ConfigSetRequest[] = [];

  await page.route("**/api/config/schema.json", (route) =>
    route.fulfill({ json: CONFIG_SCHEMA }),
  );
  await page.route("**/api/config", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: config });
    }
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/api/config/raw_paths", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/*/latest.webp**", (route) =>
    route.fulfill({ body: PIXEL, contentType: "image/png" }),
  );
  await page.route("**/api/config/set**", async (route) => {
    requests.push({
      url: route.request().url(),
      body: route.request().postDataJSON(),
    });
    await route.fulfill({ json: { success: true, require_restart: false } });
  });

  return requests;
}

test.describe("flow counting line editor @medium", () => {
  test("placing both endpoints saves relative coordinates", async ({
    frigateApp,
  }) => {
    const requests = await installRoutes(frigateApp.page);
    await frigateApp.goto(SETTINGS_URL);

    const canvas = frigateApp.page.locator(CANVAS);
    await expect(canvas).toBeVisible();
    await canvas.scrollIntoViewIfNeeded();

    // The stage starts at its 240px fallback and grows once the container is
    // measured. The threshold stays below the narrowest mobile column so the
    // same spec can run at both viewports.
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan(300);

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Two clicks place the start and end of the counting line.
    await frigateApp.page.mouse.click(
      box!.x + box!.width * 0.25,
      box!.y + box!.height * 0.5,
    );
    await frigateApp.page.mouse.click(
      box!.x + box!.width * 0.75,
      box!.y + box!.height * 0.5,
    );

    await expect(
      frigateApp.page.getByText("You have unsaved changes"),
    ).toBeVisible();
    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect.poll(() => requests.length).toBe(1);
    expect(new URL(requests[0].url).search).toBe("");
    expect(requests[0].body).toMatchObject({
      config_data: {
        cameras: {
          front_door: {
            flow_counting: {
              lines: [{ name: "entry" }],
            },
          },
        },
      },
    });

    const saved = requests[0].body as {
      requires_restart: number;
      config_data: {
        cameras: {
          front_door: {
            flow_counting: {
              lines: { name: string; coordinates: number[][] }[];
            };
          };
        };
      };
    };
    const line = saved.config_data.cameras.front_door.flow_counting.lines[0];
    expect(saved.requires_restart).toBe(0);
    expect(line.name).toBe("entry");
    expect(line.coordinates).toHaveLength(2);
    expect(line.coordinates[0][0]).toBeCloseTo(0.25, 1);
    expect(line.coordinates[1][0]).toBeCloseTo(0.75, 1);
  });
});

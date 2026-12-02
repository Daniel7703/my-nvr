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

type KonvaNodeInfo = {
  name: () => string;
  text: () => string;
};

type KonvaStageInfo = {
  container: () => HTMLElement;
  find: (selector: string) => KonvaNodeInfo[];
};

async function readStageInfo(page: Page) {
  return page.evaluate((canvasSelector) => {
    const canvas = document.querySelector(canvasSelector);
    const konva = (
      window as unknown as { Konva?: { stages?: KonvaStageInfo[] } }
    ).Konva;
    const stage = konva?.stages?.find((candidate) =>
      candidate.container().contains(canvas),
    );
    if (!stage) {
      return null;
    }
    return {
      circles: stage.find("Circle").map((node) => node.name()),
      texts: stage.find("Text").map((node) => node.text()),
      arrows: stage.find("Arrow").length,
    };
  }, CANVAS);
}

type FlowLineConfig = {
  name: string;
  enabled: boolean;
  coordinates: number[][];
  labels: string[];
  forward: string;
  reverse: string;
  anchor: "bottom_center" | "center";
  hysteresis: number;
  cooldown: number;
};

const DEFAULT_LINE: FlowLineConfig = {
  name: "entry",
  enabled: true,
  coordinates: [],
  labels: ["person"],
  forward: "in",
  reverse: "out",
  anchor: "bottom_center",
  hysteresis: 0.02,
  cooldown: 2,
};

async function installRoutes(
  page: Page,
  coordinates: number[][] = [],
  lines?: FlowLineConfig[],
) {
  const configuredLines = lines ?? [
    {
      ...DEFAULT_LINE,
      coordinates,
    },
  ];
  const config = configFactory({
    cameras: {
      front_door: {
        flow_counting: {
          enabled: true,
          retention_days: 0,
          lines: configuredLines,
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

  test("dragging an endpoint keeps the direction markers and two points", async ({
    frigateApp,
  }) => {
    const requests = await installRoutes(frigateApp.page, [
      [0.2, 0.5],
      [0.8, 0.5],
    ]);
    await frigateApp.goto(SETTINGS_URL);

    const canvas = frigateApp.page.locator(CANVAS);
    await expect(canvas).toBeVisible();
    await canvas.scrollIntoViewIfNeeded();
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan(300);

    await expect
      .poll(async () => (await readStageInfo(frigateApp.page))?.circles.length)
      .toBe(2);

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Drag the start endpoint; helper children used to shift its index and
    // silently add a third point, which hid the direction markers.
    const startX = box!.x + box!.width * 0.2;
    const startY = box!.y + box!.height * 0.5;
    await frigateApp.page.mouse.move(startX, startY);
    await frigateApp.page.mouse.down();
    await frigateApp.page.mouse.move(startX + box!.width * 0.1, startY + 20, {
      steps: 10,
    });
    await frigateApp.page.mouse.up();

    await expect
      .poll(async () => (await readStageInfo(frigateApp.page))?.circles.length)
      .toBe(2);

    const stage = await readStageInfo(frigateApp.page);
    expect(stage?.circles).toEqual(
      expect.arrayContaining(["point-0", "point-1"]),
    );
    expect(stage?.arrows).toBe(1);
    expect(stage?.texts).toEqual(expect.arrayContaining(["in", "out"]));

    await expect(
      frigateApp.page.getByText("You have unsaved changes"),
    ).toBeVisible();
    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect.poll(() => requests.length).toBe(1);
    const saved = requests[0].body as {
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
    expect(line.coordinates).toHaveLength(2);
    expect(line.coordinates[0][0]).toBeCloseTo(0.3, 1);
    expect(line.coordinates[1][0]).toBeCloseTo(0.8, 1);
  });

  test("label switches reuse the shared list and keep unknown labels", async ({
    frigateApp,
  }) => {
    const requests = await installRoutes(
      frigateApp.page,
      [],
      [
        { ...DEFAULT_LINE, labels: ["person", "pedestrian"] },
        {
          ...DEFAULT_LINE,
          name: "exit",
          coordinates: [
            [0.3, 0.4],
            [0.7, 0.4],
          ],
          labels: ["car"],
        },
      ],
    );
    await frigateApp.goto(SETTINGS_URL);

    const labels = frigateApp.page.getByTestId("flow-line-labels");
    await expect(labels).toBeVisible();
    await expect(
      labels.getByRole("button", { name: "2 object types selected" }),
    ).toBeVisible();

    // The unknown configured label is preserved as a checked switch, and
    // labels on other lines are offered as candidates.
    const pedestrian = labels.getByRole("switch", {
      name: "Pedestrian",
      exact: true,
    });
    await expect(pedestrian).toBeChecked();
    await expect(
      labels.getByRole("switch", { name: "Car", exact: true }),
    ).not.toBeChecked();

    // Search filters by the translated display name.
    const search = labels.getByPlaceholder("Search...");
    await search.fill("ped");
    await expect(pedestrian).toBeVisible();
    await expect(
      labels.getByRole("switch", { name: "Person", exact: true }),
    ).toHaveCount(0);

    await search.fill("");
    await labels.getByRole("switch", { name: "Person", exact: true }).click();
    await expect(pedestrian).toBeChecked();

    await expect(
      frigateApp.page.getByText("You have unsaved changes"),
    ).toBeVisible();
    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect.poll(() => requests.length).toBe(1);
    const saved = requests[0].body as {
      config_data: {
        cameras: {
          front_door: {
            flow_counting: { lines: { labels: string[] }[] };
          };
        };
      };
    };
    expect(
      saved.config_data.cameras.front_door.flow_counting.lines[0].labels,
    ).toEqual(["pedestrian"]);
  });

  test("label switch state follows the selected line", async ({
    frigateApp,
  }) => {
    await installRoutes(
      frigateApp.page,
      [],
      [
        { ...DEFAULT_LINE, labels: ["person"] },
        {
          ...DEFAULT_LINE,
          name: "exit",
          coordinates: [
            [0.3, 0.4],
            [0.7, 0.4],
          ],
          labels: ["pedestrian"],
        },
      ],
    );
    await frigateApp.goto(SETTINGS_URL);

    const labels = frigateApp.page.getByTestId("flow-line-labels");
    await expect(
      labels.getByRole("switch", { name: "Person", exact: true }),
    ).toBeChecked();
    await expect(
      labels.getByRole("switch", { name: "Pedestrian", exact: true }),
    ).not.toBeChecked();

    await frigateApp.page
      .getByRole("button", { name: "exit", exact: true })
      .click();

    await expect(
      labels.getByRole("switch", { name: "Person", exact: true }),
    ).not.toBeChecked();
    await expect(
      labels.getByRole("switch", { name: "Pedestrian", exact: true }),
    ).toBeChecked();
  });

  test("clearing every label saves an empty array", async ({ frigateApp }) => {
    const requests = await installRoutes(
      frigateApp.page,
      [],
      [{ ...DEFAULT_LINE, labels: ["person", "pedestrian"] }],
    );
    await frigateApp.goto(SETTINGS_URL);

    const labels = frigateApp.page.getByTestId("flow-line-labels");
    await labels.getByRole("switch", { name: "Person", exact: true }).click();
    await labels
      .getByRole("switch", { name: "Pedestrian", exact: true })
      .click();

    await expect(
      labels.getByRole("button", { name: "0 object types selected" }),
    ).toBeVisible();

    await frigateApp.page
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect.poll(() => requests.length).toBe(1);
    const saved = requests[0].body as {
      config_data: {
        cameras: {
          front_door: {
            flow_counting: { lines: { labels: string[] }[] };
          };
        };
      };
    };
    expect(
      saved.config_data.cameras.front_door.flow_counting.lines[0].labels,
    ).toEqual([]);
  });
});

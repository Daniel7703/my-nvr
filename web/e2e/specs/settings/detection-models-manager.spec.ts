/**
 * Detection model manager tests -- MEDIUM tier.
 *
 * Covers the Manage tab of the detection model settings page: the combined
 * catalog, the import wizard, camera assignment saves, and delete handling.
 * The Advanced tab keeps its own spec and is only switched to here to check
 * that both tabs stay reachable.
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

const PAGE = "/settings?page=systemDetectorsAndModel";

type Model = {
  scene: string;
  devices: string[];
  path?: string | null;
};

type Asset = {
  model_id: string;
  original_filename: string;
  model_file: string;
  path: string;
  source: string;
  format: string;
  input_shape: number[];
  input_layout: string;
  input_pixel_format: string;
  input_dtype: string;
  model_type: string;
  class_count: number;
  labelmap_class_count: number;
  license: string;
  exists: boolean;
  configured: boolean;
  configured_scenes: string[];
  referenced_by: string[];
};

type SavedConfig = {
  config_data?: {
    cameras?: Record<string, { detect?: { scene?: string } }>;
    models?: Model[];
  };
};

const BASE_ASSET: Asset = {
  model_id: "imported1",
  original_filename: "yolo26n.onnx",
  model_file: "yolo26n.onnx",
  path: "/config/model_cache/imported/imported1/yolo26n.onnx",
  source: "upload",
  format: "onnx",
  input_shape: [1, 3, 640, 640],
  input_layout: "nchw",
  input_pixel_format: "rgb",
  input_dtype: "float",
  model_type: "yolo-generic",
  class_count: 80,
  labelmap_class_count: 80,
  license: "AGPL-3.0",
  exists: true,
  configured: false,
  configured_scenes: [],
  referenced_by: [],
};

const MODELS: Model[] = [
  { scene: "default", devices: ["cpu"] },
  {
    scene: "outdoor",
    devices: ["openvino:GPU.0"],
    path: "/config/model_cache/outdoor.onnx",
  },
];

async function installRoutes(
  page: Page,
  assets: Asset[] = [],
  models: Model[] = MODELS,
  cameraScene?: string,
) {
  const config = configFactory({
    models,
    ...(cameraScene
      ? { cameras: { front_door: { detect: { scene: cameraScene } } } }
      : {}),
  } as never);
  const saves: SavedConfig[] = [];
  let currentAssets = assets;

  await page.route("**/api/config/schema.json", (route) =>
    route.fulfill({ json: CONFIG_SCHEMA }),
  );
  await page.route("**/api/config", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: config })
      : route.fulfill({ json: { success: true } }),
  );
  await page.route("**/api/config/raw_paths", (route) =>
    route.fulfill({ json: { models } }),
  );
  await page.route("**/api/plus/models", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/hardware/probe**", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/config/set", async (route) => {
    saves.push(route.request().postDataJSON() as SavedConfig);
    await route.fulfill({ json: { success: true, require_restart: true } });
  });
  await page.route("**/api/models", (route) =>
    route.fulfill({ json: currentAssets }),
  );
  await page.route("**/api/stats", (route) =>
    route.fulfill({
      json: {
        detectors: {
          cpu: {
            state: "running",
            inference_speed: 12.5,
            pid: 101,
            detection_start: 1,
          },
          "openvino:GPU.0": {
            state: "running",
            inference_speed: 8.5,
            pid: 102,
            detection_start: 1,
          },
        },
      },
    }),
  );
  await page.route("**/api/models/*", async (route) => {
    if (route.request().method() === "DELETE") {
      currentAssets = [];
      await route.fulfill({ json: { success: true } });
      return;
    }

    await route.fulfill({ json: { success: false } });
  });

  return saves;
}

async function openPage(page: Page) {
  await page.goto(PAGE);
  await page.waitForSelector("#pageRoot", { timeout: 10_000 });
}

test.describe("Detection model manager @medium", () => {
  test("the Frigate+ change model action opens the Advanced tab", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page);
    const config = configFactory({
      models: MODELS,
      plus: { enabled: true },
    } as never);

    await frigateApp.page.route("**/api/config", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: config })
        : route.fulfill({ json: { success: true } }),
    );

    await frigateApp.page.goto("/settings?page=frigateplus");
    await frigateApp.page.waitForSelector("#pageRoot", { timeout: 10_000 });
    await frigateApp.page.getByRole("button", { name: "Change model" }).click();

    await expect(
      frigateApp.page.getByRole("tab", { name: "Advanced" }),
    ).toHaveAttribute("data-state", "active");
  });

  test("lists configured models and imported files together", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, [BASE_ASSET], MODELS, "outdoor");
    await openPage(frigateApp.page);

    await expect(
      frigateApp.page.getByRole("tab", { name: "Manage" }),
    ).toHaveAttribute("data-state", "active");

    const root = frigateApp.page.locator("#pageRoot");
    await expect(root).toContainText("Model catalog");
    await expect(root).toContainText("outdoor");

    const importedRow = frigateApp.page
      .getByRole("row")
      .filter({ hasText: "yolo26n.onnx" });
    await expect(importedRow).toContainText("Imported");
    await expect(importedRow).toContainText("Not configured");

    const configuredRow = frigateApp.page
      .getByRole("row")
      .filter({ hasText: "outdoor.onnx" });
    await expect(configuredRow).toContainText("openvino:GPU.0");
    await expect(configuredRow).toContainText("Front Door");
  });

  test("the import wizard applies the YOLO26n preset", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page);
    await openPage(frigateApp.page);

    await frigateApp.page
      .getByRole("button", { name: "Import model", exact: true })
      .click();

    const dialog = frigateApp.page.getByRole("dialog");
    await expect(dialog).toContainText("Import detection model");

    await dialog.getByRole("button", { name: "From URL" }).click();
    await dialog
      .locator("#detection-model-url")
      .fill("https://example.com/yolo26n.onnx");
    await dialog.getByRole("button", { name: "Next" }).click();

    await dialog.getByRole("button", { name: "Apply YOLO26n preset" }).click();

    await expect(dialog.locator("#detection-model-type")).toContainText(
      "yolo-generic",
    );
    await expect(
      dialog.locator("#detection-model-expected-classes"),
    ).toHaveValue("80");
    await expect(dialog.locator("#detection-model-license")).toHaveValue(
      "AGPL-3.0",
    );
    await expect(dialog).toContainText("AGPL-3.0 licensed");

    await dialog.getByRole("button", { name: "Next" }).click();
    await expect(dialog).toContainText("Validation runs on import");
  });

  test("making another model the default swaps scenes and keeps its cameras", async ({
    frigateApp,
  }) => {
    const saves = await installRoutes(
      frigateApp.page,
      [BASE_ASSET],
      MODELS,
      "outdoor",
    );
    await openPage(frigateApp.page);

    const row = frigateApp.page
      .getByRole("row")
      .filter({ hasText: "outdoor.onnx" });
    await row.getByRole("button", { name: "Set as default" }).click();

    const confirm = frigateApp.page.getByRole("alertdialog");
    await expect(confirm).toContainText(
      "outdoor becomes the new default model.",
    );
    await confirm
      .getByRole("button", { name: "Set as default", exact: true })
      .click();

    await expect.poll(() => saves.length).toBeGreaterThan(0);

    const savedModels = saves.at(-1)?.config_data?.models;
    expect(savedModels?.find((model) => model.scene === "default")?.path).toBe(
      "/config/model_cache/outdoor.onnx",
    );
    expect(
      savedModels?.find((model) => model.scene === "outdoor")?.devices,
    ).toEqual(["cpu"]);
    expect(saves.at(-1)?.config_data?.cameras?.front_door.detect?.scene).toBe(
      "default",
    );

    await expect(frigateApp.page.getByRole("alertdialog")).toContainText(
      "Are you sure you want to restart myVision?",
    );
  });

  test("assigning several cameras saves scenes and asks for a restart", async ({
    frigateApp,
  }) => {
    const saves = await installRoutes(frigateApp.page);
    await openPage(frigateApp.page);

    await frigateApp.page
      .getByRole("checkbox", { name: "Select front door" })
      .click();
    await frigateApp.page
      .getByRole("checkbox", { name: "Select backyard" })
      .click();

    await frigateApp.page.locator("#detection-model-batch-scene").click();
    await frigateApp.page
      .getByRole("option", { name: "outdoor", exact: true })
      .click();
    await frigateApp.page
      .getByRole("button", { name: "Apply to the selected cameras" })
      .click();

    await expect(frigateApp.page.locator("#pageRoot")).toContainText(
      "2 cameras have unsaved changes",
    );

    await frigateApp.page
      .getByRole("button", { name: "Review and save" })
      .click();

    const confirm = frigateApp.page.getByRole("alertdialog");
    await expect(confirm).toContainText("Save camera assignments?");
    await confirm.getByRole("button", { name: "Save assignments" }).click();

    await expect.poll(() => saves.length).toBeGreaterThan(0);

    const cameras = saves.at(-1)?.config_data?.cameras;
    expect(cameras?.front_door.detect?.scene).toBe("outdoor");
    expect(cameras?.backyard.detect?.scene).toBe("outdoor");
    expect(cameras?.garage).toBeUndefined();

    await expect(frigateApp.page.getByRole("alertdialog")).toContainText(
      "Are you sure you want to restart myVision?",
    );
  });

  test("a configured model explains why it cannot be deleted", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, [
      {
        ...BASE_ASSET,
        path: "/config/model_cache/outdoor.onnx",
        configured: true,
        configured_scenes: ["outdoor"],
        referenced_by: ["front_door"],
      },
    ]);
    await openPage(frigateApp.page);

    await frigateApp.page
      .getByRole("button", { name: "Delete yolo26n.onnx" })
      .click();

    const dialog = frigateApp.page.getByRole("alertdialog");
    await expect(dialog).toContainText("Model is in use");
    await expect(dialog).toContainText("outdoor");
    await expect(
      dialog.getByRole("button", { name: "Delete model" }),
    ).toBeDisabled();
  });

  test("an imported file that is not configured can be deleted", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, [BASE_ASSET]);
    await openPage(frigateApp.page);

    const row = frigateApp.page
      .getByRole("row")
      .filter({ hasText: "yolo26n.onnx" });
    await expect(row).toContainText("Not configured");

    await frigateApp.page
      .getByRole("button", { name: "Delete yolo26n.onnx" })
      .click();

    const dialog = frigateApp.page.getByRole("alertdialog");
    await expect(dialog).toContainText("Delete model file?");
    await dialog.getByRole("button", { name: "Delete model" }).click();

    await expect(
      frigateApp.page.getByRole("row").filter({ hasText: "yolo26n.onnx" }),
    ).toHaveCount(0);
  });

  test("a running model can be stopped and started again", async ({
    frigateApp,
  }) => {
    let modelState: "running" | "stopped" = "running";
    const page = frigateApp.page;

    await installRoutes(page, [], MODELS, "default");
    await page.route("**/api/stats", (route) =>
      route.fulfill({
        json: {
          detectors: {
            cpu: {
              state: modelState,
              inference_speed: modelState === "running" ? 12.5 : 0,
              pid: modelState === "running" ? 101 : null,
              detection_start: modelState === "running" ? 1 : 0,
            },
            "openvino:GPU.0": {
              state: "running",
              inference_speed: 8.5,
              pid: 102,
              detection_start: 1,
            },
          },
        },
      }),
    );
    await page.route("**/api/models/default/stop", async (route) => {
      modelState = "stopped";
      await route.fulfill({
        json: {
          success: true,
          scene: "default",
          state: "stopped",
          affected_cameras: ["front_door"],
          persisted: true,
        },
      });
    });
    await page.route("**/api/models/default/start", async (route) => {
      modelState = "running";
      await route.fulfill({
        json: {
          success: true,
          scene: "default",
          state: "starting",
          affected_cameras: ["front_door"],
        },
      });
    });

    await openPage(page);

    const row = page.getByRole("row").filter({ hasText: "cpu" });
    await expect(row.getByRole("button", { name: "Stop" })).toBeVisible();
    await row.getByRole("button", { name: "Stop" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Stop default?");
    await expect(dialog).toContainText("Front Door");
    await expect(dialog).toContainText("Default model");
    await dialog.getByRole("button", { name: "Stop model" }).click();

    await expect(row).toContainText("Stopped");
    await expect(row).toContainText("Not running");
    await expect(row.getByRole("button", { name: "Start" })).toBeVisible();

    await row.getByRole("button", { name: "Start" }).click();
    await expect(row).toContainText("Running");
    await expect(row.getByRole("button", { name: "Stop" })).toBeVisible();
  });
});

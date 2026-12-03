/**
 * Tracked targets page tests -- MEDIUM tier.
 *
 * Covers listing targets and hits, creating face and plate targets through
 * the management dialog, and toggling a target on and off.
 */

import { test, expect, type FrigateApp } from "../fixtures/frigate-test";
import type { ApiMockOverrides } from "../helpers/api-mocker";

const NOW = 1775487131.3863528;

function faceTarget(overrides: Record<string, unknown> = {}) {
  return {
    id: "target-face",
    name: "Alice",
    kind: "face",
    enabled: true,
    cameras: [],
    face_name: "Alice",
    plate_pattern: null,
    match_mode: "exact",
    match_distance: null,
    cooldown: 60,
    notify: true,
    thumbnail_path: null,
    notes: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function plateTarget(overrides: Record<string, unknown> = {}) {
  return {
    id: "target-plate",
    name: "Delivery van",
    kind: "plate",
    enabled: true,
    cameras: ["front_door"],
    face_name: null,
    plate_pattern: "ABC123",
    match_mode: "exact",
    match_distance: null,
    cooldown: 120,
    notify: true,
    thumbnail_path: null,
    notes: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function hitsFor(targetId: string, value: string) {
  return {
    hits: [
      {
        id: "hit-1",
        target_id: targetId,
        camera: "front_door",
        event_id: "event-1",
        object_id: "object-1",
        kind: "face",
        value,
        score: 0.93,
        snapshot_path: null,
        timestamp: NOW,
      },
    ],
    total: 1,
  };
}

async function openPage(
  frigateApp: FrigateApp,
  overrides: Partial<ApiMockOverrides> = {},
) {
  await frigateApp.installDefaults({
    trackedTargets: overrides.trackedTargets ?? [faceTarget(), plateTarget()],
    trackedTargetHits:
      overrides.trackedTargetHits ?? hitsFor("target-face", "Alice"),
    ...overrides,
  });
  await frigateApp.gotoAndWait("/tracked-targets", "#pageRoot");
}

test.describe("tracked targets", () => {
  test("lists targets and their recent hits", async ({ frigateApp }) => {
    await openPage(frigateApp);
    const page = frigateApp.page;

    await expect(
      page.getByRole("heading", { name: "Tracked targets" }),
    ).toBeVisible();
    await expect(
      page.getByRole("row", { name: /Alice/ }).first(),
    ).toBeVisible();
    await expect(page.getByRole("row", { name: /Delivery van/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Delivery van/ })).toContainText(
      "front_door",
    );
    await expect(page.getByRole("row", { name: /Alice/ }).last()).toContainText(
      "0.93",
    );
  });

  test("creates a face target", async ({ frigateApp }) => {
    await openPage(frigateApp);
    const page = frigateApp.page;

    await page.getByRole("button", { name: "Add target" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Name", { exact: true }).fill("Mallory");
    await dialog.getByLabel("Face name").fill("Mallory");
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("row", { name: /Mallory/ }).first(),
    ).toBeVisible();
  });

  test("creates a plate target", async ({ frigateApp }) => {
    await openPage(frigateApp);
    const page = frigateApp.page;

    await page.getByRole("button", { name: "Add target" }).click();
    const dialog = page.getByRole("dialog");

    await dialog.getByLabel("Name", { exact: true }).fill("Night van");
    await dialog.getByLabel("Type").selectOption("plate");
    await dialog.getByLabel("Plate number").fill("XYZ987");
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect(dialog).toBeHidden();
    const row = page.getByRole("row", { name: /Night van/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText("License plate");
  });

  test("shows runtime diagnostics without changing config", async ({
    frigateApp,
  }) => {
    await openPage(frigateApp, {
      config: {
        face_recognition: { enabled: true },
        lpr: { enabled: true },
        cameras: {
          front_door: {
            detect: { enabled: true },
            face_recognition: { enabled: false },
            lpr: { enabled: true },
          },
        },
      },
    });
    const page = frigateApp.page;
    const configWrites: string[] = [];

    page.on("request", (request) => {
      if (
        ["PUT", "PATCH"].includes(request.method()) &&
        request.url().includes("/api/config")
      ) {
        configWrites.push(request.url());
      }
    });

    await page.getByTestId("target-diagnostics").locator("summary").click();
    await page.getByTestId("diagnostics-camera").selectOption("front_door");

    await expect(page.getByTestId("diagnostics-resolution")).toHaveText(
      "1280 x 720",
    );
    await expect(
      page.locator('[data-risk-code="face_camera_disabled"]'),
    ).toContainText("Face recognition is disabled on this camera");
    await expect(
      page.getByTestId("diagnostic-config-face_camera_disabled"),
    ).toHaveAttribute("href", /page=cameraFaceRecognition/);
    await expect(
      page.getByTestId("diagnostic-config-face_camera_disabled"),
    ).toHaveAttribute("href", /camera=front_door/);
    await expect(
      page.getByTestId("diagnostic-docs-night_imaging"),
    ).toHaveAttribute("href", /usage\/tracked-targets#night-tuning/);
    await expect(page.getByTestId("diagnostics-read-only")).toContainText(
      "Nothing is changed automatically",
    );
    expect(configWrites).toHaveLength(0);
  });

  test("renders diagnostics in Simplified Chinese", async ({ frigateApp }) => {
    await frigateApp.page.addInitScript(() => {
      localStorage.setItem("frigate-ui-language", "zh-CN");
    });
    await openPage(frigateApp, {
      config: {
        face_recognition: { enabled: true },
        lpr: { enabled: true },
        cameras: {
          front_door: {
            detect: { enabled: true },
            face_recognition: { enabled: false },
            lpr: { enabled: true },
          },
        },
      },
    });
    const page = frigateApp.page;

    await expect(page.getByRole("heading", { name: "追踪目标" })).toBeVisible();
    await page.getByTestId("target-diagnostics").locator("summary").click();
    await page.getByTestId("diagnostics-camera").selectOption("front_door");

    const panel = page.getByTestId("target-diagnostics");
    await expect(panel).toContainText("运行时准确率诊断");
    await expect(
      page.locator('[data-risk-code="face_camera_disabled"]'),
    ).toContainText("此摄像头已禁用人脸识别");
    await expect(page.getByTestId("diagnostics-read-only")).toContainText(
      "系统不会自动更改任何配置",
    );
    await expect(panel).not.toContainText("page.diagnostics");
    await expect(panel).not.toContainText("diagnostics.title");
  });

  test("flags a low detect resolution", async ({ frigateApp }) => {
    await openPage(frigateApp, {
      config: {
        face_recognition: { enabled: true },
        lpr: { enabled: false },
        cameras: {
          front_door: {
            detect: { enabled: true, width: 640, height: 360 },
            face_recognition: { enabled: true },
          },
        },
      },
    });
    const page = frigateApp.page;

    await page.getByTestId("target-diagnostics").locator("summary").click();
    await page.getByTestId("diagnostics-camera").selectOption("front_door");

    await expect(
      page.locator('[data-risk-code="low_detect_resolution"]'),
    ).toContainText("Detect resolution is 640 x 360");
    await expect(page.getByTestId("diagnostics-reference")).toContainText(
      "18 px",
    );
  });

  test("toggles a target off and back on", async ({ frigateApp }) => {
    await openPage(frigateApp);
    const page = frigateApp.page;

    const aliceRow = page.getByRole("row", { name: /Alice/ }).first();
    await aliceRow.getByRole("button", { name: "Enabled" }).click();
    await expect(
      page.getByRole("row", { name: /Alice/ }).first(),
    ).toContainText("Disabled");

    await page
      .getByRole("row", { name: /Alice/ })
      .first()
      .getByRole("button", { name: "Disabled" })
      .click();
    await expect(
      page.getByRole("row", { name: /Alice/ }).first(),
    ).toContainText("Enabled");
  });
});

test.describe("tracked targets mobile @medium @mobile", () => {
  test.skip(({ frigateApp }) => !frigateApp.isMobile, "Mobile-only");

  test("lists targets on a phone", async ({ frigateApp }) => {
    await openPage(frigateApp);
    const page = frigateApp.page;

    await expect(
      page.getByRole("heading", { name: "Tracked targets" }),
    ).toBeVisible();
    await expect(
      page.getByRole("row", { name: /Alice/ }).first(),
    ).toBeVisible();
  });
});

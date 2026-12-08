/**
 * Camera clone dialog E2E tests.
 *
 * Covers the design invariants that don't depend on per-camera resolution
 * differences in the mock fixture:
 *   1. Dialog opens from the "Clone settings" button below Add/Delete.
 *   2. A source camera must be chosen inside the dialog before cloning.
 *   3. "Stream URLs and roles" is forced on and disabled for new-camera target.
 *   4. Cloning to a new camera issues a single add PUT and shows a restart prompt.
 *   5. The existing-camera target selects multiple destinations via a switch
 *      popover (with an "All cameras" toggle and source exclusion); the closed
 *      trigger summarizes the selection by name or as "All cameras".
 *   6. Cloning onto an identical existing camera produces no diff, shows the
 *      no-changes footer, disables Clone, and issues no PUT.
 *
 * The spatial-mismatch warning path is exercised in unit-level review and via
 * manual QA — the shared mock fixture ships every camera at 1280×720.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { test, expect } from "../fixtures/frigate-test";
import { configFactory } from "../fixtures/mock-data/config";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_SCHEMA = JSON.parse(
  readFileSync(
    resolve(__dirname, "../fixtures/mock-data/config-schema.json"),
    "utf-8",
  ),
);

async function openCloneDialog(frigateApp: {
  page: import("@playwright/test").Page;
}) {
  await frigateApp.page
    .getByRole("button", { name: /^Clone settings$/i })
    .click();
  await expect(frigateApp.page.getByRole("dialog")).toBeVisible();
}

async function selectSource(
  frigateApp: { page: import("@playwright/test").Page },
  source: string,
) {
  await frigateApp.page.getByRole("dialog").getByRole("combobox").click();
  await frigateApp.page
    .getByRole("option", { name: source, exact: true })
    .click();
}

test.describe("Camera clone dialog @medium @mobile", () => {
  test.beforeEach(async ({ frigateApp }) => {
    // The clone dialog resolves section schemas to diff settings; the default
    // E2E mock schema is empty, which would hide real differences.
    await frigateApp.page.route("**/api/config/schema.json", (route) =>
      route.fulfill({ json: CONFIG_SCHEMA }),
    );
    await frigateApp.goto("/settings?page=cameraManagement");
    await expect(
      frigateApp.page.getByRole("heading", { name: /Manage Cameras/i }),
    ).toBeVisible();
  });

  test("opens the dialog from the Clone settings button", async ({
    frigateApp,
  }) => {
    await openCloneDialog(frigateApp);

    await expect(
      frigateApp.page.getByRole("dialog").getByText(/Clone camera settings/i),
    ).toBeVisible();

    // The Clone button is disabled until a source (and target) is chosen.
    await expect(
      frigateApp.page.getByRole("button", { name: /^Clone$/i }),
    ).toBeDisabled();
  });

  test("forces Stream URLs and roles on for new-camera target", async ({
    frigateApp,
  }) => {
    await openCloneDialog(frigateApp);
    await selectSource(frigateApp, "Front Door");

    // The "New camera" radio is selected by default; the Streams group renders
    // the ffmpeg_live checkbox as forced-checked and disabled.
    const streamsLabel = frigateApp.page
      .locator("label")
      .filter({ hasText: /Stream URLs and roles/i });
    await expect(streamsLabel).toBeVisible();

    const streamsCheckbox = streamsLabel.getByRole("checkbox");
    await expect(streamsCheckbox).toBeChecked();
    await expect(streamsCheckbox).toBeDisabled();
  });

  test("issues a single add PUT and shows restart toast for new-camera target", async ({
    frigateApp,
  }) => {
    const requests: { body: unknown }[] = [];

    await frigateApp.page.route("**/api/config/set", async (route) => {
      const body = route.request().postDataJSON();
      requests.push({ body });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, require_restart: false }),
      });
    });

    await frigateApp.goto("/settings?page=cameraManagement");
    await expect(
      frigateApp.page.getByRole("heading", { name: /Manage Cameras/i }),
    ).toBeVisible();

    await openCloneDialog(frigateApp);
    await selectSource(frigateApp, "Front Door");

    const nameInput = frigateApp.page.getByPlaceholder(
      /e\.g\., back_door or Back Door/i,
    );
    await nameInput.fill("clone_target_one");

    // With a source picked and a valid name, changeCount > 0 enables Clone.
    await expect(
      frigateApp.page.getByRole("button", { name: /^Clone$/i }),
    ).toBeEnabled({ timeout: 5_000 });

    await frigateApp.page.getByRole("button", { name: /^Clone$/i }).click();

    // New-camera clones bundle into a single atomic add PUT (avoids
    // per-section validation ordering issues).
    await expect.poll(() => requests.length, { timeout: 10_000 }).toBe(1);

    const firstBody = requests[0].body as {
      requires_restart?: number;
      update_topic?: string;
    };
    expect(firstBody.update_topic).toMatch(
      /config\/cameras\/clone_target_one\/add/,
    );
    expect(firstBody.requires_restart).toBe(1);

    // The toast offers a Restart action because new-camera always needs restart.
    // .first() avoids strict-mode rejection when both the toast action and the
    // RestartDialog trigger render concurrently.
    await expect(
      frigateApp.page.getByRole("button", { name: /Restart/i }).first(),
    ).toBeVisible({ timeout: 8_000 });
  });

  test("selects multiple existing destination cameras via a switch popover", async ({
    frigateApp,
  }) => {
    await openCloneDialog(frigateApp);
    await selectSource(frigateApp, "Front Door");

    await frigateApp.page
      .getByRole("radio", { name: /Existing cameras/i })
      .click();

    const dialog = frigateApp.page.getByRole("dialog");

    // The destination trigger starts with the empty-selection placeholder.
    await dialog
      .getByRole("button", { name: /Select at least one camera/i })
      .click();

    // The chosen source is excluded from the destination switch list.
    await expect(
      dialog.getByRole("switch", { name: /Backyard/i }),
    ).toBeVisible();
    await expect(dialog.getByRole("switch", { name: /Garage/i })).toBeVisible();
    await expect(
      dialog.getByRole("switch", { name: /^Front Door$/i }),
    ).toHaveCount(0);

    // Selecting a single camera summarizes by name once the popover closes.
    await dialog.getByRole("switch", { name: /Backyard/i }).click();
    await frigateApp.page.keyboard.press("Escape");
    await expect(
      dialog.getByRole("button", { name: /^Backyard$/i }),
    ).toBeVisible();

    // Reopen and select everything; the trigger collapses to "All cameras".
    await dialog.getByRole("button", { name: /^Backyard$/i }).click();
    await dialog.getByRole("switch", { name: /^All cameras$/i }).click();
    await frigateApp.page.keyboard.press("Escape");
    await expect(
      dialog.getByRole("button", { name: /^All cameras$/i }),
    ).toBeVisible();
  });

  test("reports no differences for an identical existing camera", async ({
    frigateApp,
  }) => {
    const requests: unknown[] = [];

    await frigateApp.page.route("**/api/config/set", async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { success: true, require_restart: false } });
    });

    await openCloneDialog(frigateApp);
    await selectSource(frigateApp, "Front Door");

    await frigateApp.page
      .getByRole("radio", { name: /Existing cameras/i })
      .click();

    const dialog = frigateApp.page.getByRole("dialog");
    await dialog
      .getByRole("button", { name: /Select at least one camera/i })
      .click();
    await dialog.getByRole("switch", { name: /Backyard/i }).click();
    await frigateApp.page.keyboard.press("Escape");

    // Existing-target categories start unselected; pick the profiles category,
    // which is empty on both cameras in the fixture, so nothing differs.
    await dialog.getByRole("checkbox", { name: /^Profiles$/i }).check();

    await expect(dialog.getByText(/No differences to copy/i)).toBeVisible();
    await expect(
      frigateApp.page.getByRole("button", { name: /^Clone$/i }),
    ).toBeDisabled();
    expect(requests).toHaveLength(0);
  });

  test("reports which settings failed and which were copied", async ({
    frigateApp,
  }) => {
    // Give the target real differences from the source. Existing-target
    // categories start unselected, so the test opts into Recording and
    // Snapshots explicitly.
    const config = configFactory({
      cameras: {
        backyard: {
          record: { enabled: true, enabled_in_config: true },
          snapshots: { enabled: true },
        },
      },
    });

    await frigateApp.page.route("**/api/config", (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ json: config });
      }
      return route.fulfill({ json: { success: true } });
    });
    await frigateApp.goto("/settings?page=cameraManagement");
    await expect(
      frigateApp.page.getByRole("heading", { name: /Manage Cameras/i }),
    ).toBeVisible();

    const requests: unknown[] = [];
    await frigateApp.page.route("**/api/config/set", async (route) => {
      requests.push(route.request().postDataJSON());

      // Fail the first section (Recording) and let the rest succeed so the
      // test proves later sections are still attempted.
      if (requests.length === 1) {
        return route.fulfill({
          status: 400,
          json: { success: false, message: "record write rejected" },
        });
      }
      return route.fulfill({ json: { success: true, require_restart: false } });
    });

    await openCloneDialog(frigateApp);
    await selectSource(frigateApp, "Front Door");

    await frigateApp.page
      .getByRole("radio", { name: /Existing cameras/i })
      .click();

    const dialog = frigateApp.page.getByRole("dialog");
    await dialog
      .getByRole("button", { name: /Select at least one camera/i })
      .click();
    await dialog.getByRole("switch", { name: /Backyard/i }).click();
    await frigateApp.page.keyboard.press("Escape");

    await dialog.getByRole("checkbox", { name: /^Recording$/i }).check();
    await dialog.getByRole("checkbox", { name: /^Snapshots$/i }).check();

    await dialog.getByRole("button", { name: /^Clone$/i }).click();

    // Both sections are attempted even though the first one fails.
    await expect.poll(() => requests.length, { timeout: 10_000 }).toBe(2);

    // The toast names the uncopied category with the backend error and lists
    // the category that was successfully applied afterwards.
    await expect(
      frigateApp.page.getByText(/Recording \(record write rejected\)/i),
    ).toBeVisible();
    await expect(frigateApp.page.getByText(/copied: Snapshots/i)).toBeVisible();
  });
});

/**
 * Media sync reset mode tests -- HIGH tier.
 *
 * Verifies option mutual exclusion, destructive confirmation, request
 * payload, and reset-specific result labels.
 */

import { test, expect } from "../../fixtures/frigate-test";

const resetJob = {
  id: "reset-job",
  job_type: "media_sync",
  status: "success",
  reset: true,
  start_time: 1_700_000_000,
  end_time: 1_700_000_010,
  results: {
    reset: true,
    event_snapshots: {
      files_checked: 2,
      orphans_found: 0,
      orphans_deleted: 0,
      files_deleted: 2,
      records_deleted: 3,
      skipped: 1,
      bytes_reclaimed: 4096,
      aborted: false,
      error: null,
    },
    events: {
      files_checked: 4,
      orphans_found: 0,
      orphans_deleted: 0,
      files_deleted: 4,
      records_deleted: 6,
      skipped: 0,
      bytes_reclaimed: 2048,
      aborted: false,
      error: null,
    },
    face_attempts: {
      files_checked: 5,
      orphans_found: 0,
      orphans_deleted: 0,
      files_deleted: 5,
      records_deleted: 0,
      skipped: 0,
      bytes_reclaimed: 1024,
      aborted: false,
      error: null,
    },
    totals: {
      files_checked: 11,
      orphans_found: 0,
      orphans_deleted: 0,
      files_deleted: 11,
      records_deleted: 9,
      skipped: 1,
      bytes_reclaimed: 7168,
    },
  },
};

const normalJob = {
  id: "normal-job",
  job_type: "media_sync",
  status: "success",
  reset: false,
  start_time: 1_700_000_000,
  end_time: 1_700_000_010,
  results: {
    reset: false,
    event_snapshots: {
      files_checked: 9,
      orphans_found: 4,
      orphans_deleted: 4,
      files_deleted: 0,
      records_deleted: 0,
      skipped: 0,
      bytes_reclaimed: 8192,
      aborted: false,
      error: null,
    },
    totals: {
      files_checked: 9,
      orphans_found: 4,
      orphans_deleted: 4,
      files_deleted: 0,
      records_deleted: 0,
      skipped: 0,
      bytes_reclaimed: 8192,
    },
  },
};

test.describe("Media sync reset mode @high", () => {
  test("reset mode closes and disables ordinary options", async ({
    frigateApp,
  }) => {
    await frigateApp.installDefaults();
    await frigateApp.goto("/settings?page=mediaSync");

    const page = frigateApp.page;
    const resetSwitch = page.locator("#reset-mode");
    const dryRunSwitch = page.locator("#dry-run");
    const forceSwitch = page.locator("#force");
    const verboseSwitch = page.locator("#verbose");

    await expect(resetSwitch).not.toBeChecked();
    await expect(dryRunSwitch).toBeChecked();
    await expect(forceSwitch).not.toBeChecked();
    await expect(verboseSwitch).not.toBeChecked();
    await expect(page.locator("#events")).toBeVisible();
    await expect(page.locator("#face_attempts")).toBeVisible();

    await resetSwitch.click();

    await expect(resetSwitch).toBeChecked();
    await expect(dryRunSwitch).not.toBeChecked();
    await expect(forceSwitch).not.toBeChecked();
    await expect(verboseSwitch).not.toBeChecked();
    await expect(dryRunSwitch).toBeDisabled();
    await expect(forceSwitch).toBeDisabled();
    await expect(verboseSwitch).toBeDisabled();

    await resetSwitch.click();

    await expect(resetSwitch).not.toBeChecked();
    await expect(dryRunSwitch).not.toBeChecked();
    await expect(dryRunSwitch).toBeEnabled();
    await expect(forceSwitch).toBeEnabled();
    await expect(verboseSwitch).toBeEnabled();
  });

  test("reset confirmation cancels without a request and confirms the expected payload", async ({
    frigateApp,
  }) => {
    const payloads: unknown[] = [];

    await frigateApp.installDefaults();
    await frigateApp.page.route("**/api/media/sync", async (route) => {
      payloads.push(route.request().postDataJSON());
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({
          job: {
            job_type: "media_sync",
            status: "queued",
            id: "test-job",
          },
        }),
      });
    });
    await frigateApp.goto("/settings?page=mediaSync");

    const page = frigateApp.page;
    const dialog = page.getByRole("alertdialog");

    await page.locator("#reset-mode").click();
    await page.getByRole("button", { name: "Start Sync" }).click();

    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText("Confirm media reset", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Review thumbnails also delete review records", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Active recordings and review records", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Tracked object records also delete Browse history", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Recent face recognitions only delete recognition", {
        exact: false,
      }),
    ).toBeVisible();

    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(payloads).toHaveLength(0);

    await page.getByRole("button", { name: "Start Sync" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Reset Media" }).click();

    await expect.poll(() => payloads.length).toBe(1);
    expect(payloads[0]).toEqual({
      reset: true,
      dry_run: false,
      force: false,
      verbose: false,
      media_types: ["all"],
    });
  });

  test("new media types can be selected and submitted explicitly", async ({
    frigateApp,
  }) => {
    const payloads: unknown[] = [];

    await frigateApp.installDefaults();
    await frigateApp.page.route("**/api/media/sync", async (route) => {
      payloads.push(route.request().postDataJSON());
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({
          job: {
            job_type: "media_sync",
            status: "queued",
            id: "test-job",
          },
        }),
      });
    });
    await frigateApp.goto("/settings?page=mediaSync");

    const page = frigateApp.page;
    const dialog = page.getByRole("alertdialog");

    await page.locator("#reset-mode").click();
    await page.locator("#all-media").click();
    await page.locator("#events").click();
    await page.locator("#face_attempts").click();
    await page.getByRole("button", { name: "Start Sync" }).click();

    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText("Tracked object records also delete Browse history", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Recent face recognitions only delete recognition", {
        exact: false,
      }),
    ).toBeVisible();

    await dialog.getByRole("button", { name: "Reset Media" }).click();

    await expect.poll(() => payloads.length).toBe(1);
    expect(payloads[0]).toEqual({
      reset: true,
      dry_run: false,
      force: false,
      verbose: false,
      media_types: ["events", "face_attempts"],
    });
  });

  test("status stays hidden until a sync job reaches a terminal state", async ({
    frigateApp,
  }) => {
    await frigateApp.installDefaults();
    await frigateApp.goto("/settings?page=mediaSync");

    const page = frigateApp.page;
    const status = page.getByTestId("media-sync-status");

    await expect(page.locator("#reset-mode")).toBeVisible();
    await expect(status).toHaveCount(0);
    await expect(page.getByText("Not Running", { exact: true })).toHaveCount(0);

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({
        media_sync: {
          ...normalJob,
          id: "queued-job",
          status: "queued",
          results: undefined,
          end_time: undefined,
        },
      }),
    );
    await expect(status).toHaveCount(0);

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({
        media_sync: {
          ...normalJob,
          id: "running-job",
          status: "running",
          results: undefined,
          end_time: undefined,
        },
      }),
    );
    await expect(status).toHaveCount(0);

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({
        media_sync: {
          ...normalJob,
          id: "failed-job",
          status: "failed",
          error_message: "Disk unavailable",
        },
      }),
    );
    await expect(status).toBeVisible();
    await expect(status.getByText("Failed", { exact: true })).toBeVisible();
    await expect(status.getByText("Disk unavailable")).toBeVisible();

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({
        media_sync: {
          ...normalJob,
          id: "cancelled-job",
          status: "cancelled",
          results: undefined,
        },
      }),
    );
    await expect(status.getByText("Cancelled", { exact: true })).toBeVisible();

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({ media_sync: normalJob }),
    );
    await expect(status.getByText("Completed", { exact: true })).toBeVisible();
  });

  test("submitting a new sync hides the previous result until completion", async ({
    frigateApp,
  }) => {
    let requests = 0;

    await frigateApp.installDefaults();
    await frigateApp.page.route("**/api/media/sync", async (route) => {
      requests += 1;
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({
          job: {
            job_type: "media_sync",
            status: "queued",
            id: "new-job",
          },
        }),
      });
    });
    await frigateApp.goto("/settings?page=mediaSync");

    const page = frigateApp.page;
    const status = page.getByTestId("media-sync-status");

    await expect(page.locator("#reset-mode")).toBeVisible();
    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({ media_sync: normalJob }),
    );
    await expect(status.getByText("Completed", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Start Sync" }).click();
    await expect.poll(() => requests).toBe(1);
    await expect(status).toHaveCount(0);

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({
        media_sync: {
          ...normalJob,
          id: "new-job",
          status: "queued",
          results: undefined,
          end_time: undefined,
        },
      }),
    );
    await expect(status).toHaveCount(0);

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({
        media_sync: {
          ...normalJob,
          id: "new-job",
          start_time: 1_700_001_000,
          end_time: 1_700_001_010,
          results: {
            ...normalJob.results,
            totals: {
              ...normalJob.results.totals,
              files_checked: 3,
            },
          },
        },
      }),
    );
    await expect(status).toBeVisible();
    await expect(status.getByText("Completed", { exact: true })).toBeVisible();
  });

  test("reset and normal results use different labels", async ({
    frigateApp,
  }) => {
    await frigateApp.installDefaults();
    await frigateApp.goto("/settings?page=mediaSync");

    const page = frigateApp.page;
    await expect(page.locator("#reset-mode")).toBeVisible();
    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({ media_sync: resetJob }),
    );

    const status = page.getByTestId("media-sync-status");
    await expect(status).toBeVisible();
    await expect(
      status.getByText("Deleted Files", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Deleted Records", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Skipped", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Space Reclaimed", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Tracked Object Records", { exact: true }).last(),
    ).toBeVisible();
    await expect(
      status.getByText("Recent Face Recognitions", { exact: true }).last(),
    ).toBeVisible();
    await expect(
      status.getByText("Files Checked", { exact: true }),
    ).toHaveCount(0);

    await frigateApp.ws.send(
      "job_state",
      JSON.stringify({ media_sync: normalJob }),
    );

    await expect(
      status.getByText("Files Checked", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Orphans Found", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Orphans Deleted", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      status.getByText("Deleted Records", { exact: true }),
    ).toHaveCount(0);
  });
});

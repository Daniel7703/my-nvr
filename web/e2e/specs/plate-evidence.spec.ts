import { test, expect, type FrigateApp } from "../fixtures/frigate-test";
import { PLACEHOLDER_PNG } from "../helpers/api-mocker";

const BASE_EVENT = {
  id: "event-car-plate",
  label: "car",
  sub_label: null,
  camera: "backyard",
  start_time: 1780673409.365581,
  end_time: 1780673454.365581,
  false_positive: false,
  zones: ["driveway"],
  thumbnail: null,
  has_clip: true,
  has_snapshot: true,
  retain_indefinitely: false,
  plus_id: null,
  model_hash: "def456",
  detector_type: "cpu",
  model_type: "ssd",
};

const BASE_DATA = {
  top_score: 0.87,
  score: 0.87,
  region: [0.3, 0.2, 0.9, 0.7],
  box: [0.35, 0.25, 0.85, 0.65],
  area: 0.2,
  ratio: 1.25,
  type: "object",
  path_data: [],
  snapshot_frame_time: 1780673410,
};

function plateEvent(
  id: string,
  data: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...BASE_EVENT,
    id,
    data: {
      ...BASE_DATA,
      ...data,
    },
  };
}

async function openTrackingDetails(
  frigateApp: FrigateApp,
  event: Record<string, unknown>,
  plate: string,
) {
  const page = frigateApp.page;

  await frigateApp.installDefaults({ events: [event] });
  await page.route("**/api/timeline**", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/*/recordings**", (route) => {
    if (route.request().url().includes("/snapshot.jpg")) {
      return route.fulfill({
        contentType: "image/png",
        body: PLACEHOLDER_PNG,
      });
    }

    return route.fulfill({ json: [] });
  });
  await page.route("**/vod/clip/**", (route) =>
    route.fulfill({ json: { sequences: [] } }),
  );

  await frigateApp.goto("/explore?labels=car");

  const card = page.locator("[data-start]").first();
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click();

  const trackingTab = page
    .locator('[data-nav-item="tracking_details"]')
    .first();
  await expect(trackingTab).toBeVisible({ timeout: 10_000 });
  await trackingTab.click();

  const plateLink = page.getByRole("link", { name: plate, exact: true });
  await expect(plateLink).toBeVisible({ timeout: 10_000 });

  return plateLink;
}

test.describe("plate evidence @mobile", () => {
  test("shows plate crop, confidence, and zoom controls", async ({
    frigateApp,
  }) => {
    const page = frigateApp.page;
    const event = plateEvent("event-car-plate-crop", {
      recognized_license_plate: "京M76967",
      recognized_license_plate_score: 0.93,
      plate_frame_time: 1780673410,
      snapshot_frame_time: 1780673410,
      plate_box: [0.5, 0.7, 0.55, 0.73],
      plate_source: "snapshot",
      plate_conflict: false,
      plate_variants: [],
      plate_crop: "backyard-event-car-plate-crop-plate.webp",
    });

    let plateRequests = 0;
    page.on("request", (request) => {
      if (request.url().includes(`/api/events/${event.id}/plate.jpg`)) {
        plateRequests += 1;
      }
    });

    const plateLink = await openTrackingDetails(frigateApp, event, "京M76967");

    await expect(plateLink).toHaveText("京M76967");
    await expect(page.getByTestId("plate-score")).toHaveText("93%");
    await expect(page.getByTestId("plate-crop")).toBeVisible();
    await expect
      .poll(() => plateRequests, { timeout: 5_000 })
      .toBeGreaterThan(0);

    await page.getByTestId("plate-crop").click();
    await expect(page.getByTestId("plate-zoom")).toBeVisible();
  });

  test("shows plate text and score without an empty image", async ({
    frigateApp,
  }) => {
    const page = frigateApp.page;
    const event = plateEvent("event-car-plate-no-image", {
      recognized_license_plate: "京M76967",
      recognized_license_plate_score: 0.81,
      plate_frame_time: 1780673410,
      snapshot_frame_time: 1780673410,
      plate_box: [0.5, 0.7, 0.55, 0.73],
      plate_source: "snapshot",
      plate_conflict: false,
    });

    const plateLink = await openTrackingDetails(frigateApp, event, "京M76967");

    await expect(plateLink).toHaveText("京M76967");
    await expect(page.getByTestId("plate-score")).toHaveText("81%");
    await expect(page.getByTestId("plate-crop")).toHaveCount(0);
    await expect(page.getByTestId("plate-evidence")).toHaveCount(0);
    await expect(page.getByTestId("plate-time")).toHaveCount(0);
  });

  test("shows the read time for cross-frame evidence", async ({
    frigateApp,
  }) => {
    const page = frigateApp.page;
    const event = plateEvent("event-car-plate-cross-frame", {
      recognized_license_plate: "京M76967",
      recognized_license_plate_score: 0.88,
      plate_frame_time: 1780673424.5,
      snapshot_frame_time: 1780673410,
      plate_box: [0.5, 0.7, 0.55, 0.73],
      plate_source: "best_observation",
      plate_conflict: false,
    });

    await openTrackingDetails(frigateApp, event, "京M76967");

    const plateTime = page.getByTestId("plate-time");
    await expect(plateTime).toBeVisible();
    await expect(plateTime).toContainText("License plate read at");
    await expect(plateTime).toContainText(/\d{1,2}:\d{2}:\d{2}/);
  });

  test("shows a conflict hint and keeps the confirmed plate", async ({
    frigateApp,
  }) => {
    const page = frigateApp.page;
    const event = plateEvent("event-car-plate-conflict", {
      recognized_license_plate: "京M76967",
      recognized_license_plate_score: 0.9,
      plate_frame_time: 1780673410,
      snapshot_frame_time: 1780673410,
      plate_box: [0.5, 0.7, 0.55, 0.73],
      plate_source: "snapshot",
      plate_conflict: true,
      plate_variants: [{ plate: "京L87802", count: 2 }],
    });

    const plateLink = await openTrackingDetails(frigateApp, event, "京M76967");

    await expect(plateLink).toHaveText("京M76967");
    await expect(page.getByTestId("plate-conflict")).toHaveText(
      "Plate conflict",
    );
    await expect(
      page.getByText(
        "Multiple license plates appeared in this event. Showing the confirmed plate.",
      ),
    ).toBeVisible();
  });

  test("keeps the old plate display for events without evidence", async ({
    frigateApp,
  }) => {
    const page = frigateApp.page;
    const event = plateEvent("event-car-plate-old", {
      recognized_license_plate: "京A12345",
    });

    const plateLink = await openTrackingDetails(frigateApp, event, "京A12345");

    await expect(plateLink).toHaveText("京A12345");
    await expect(page.getByTestId("plate-evidence")).toHaveCount(0);
    await expect(page.getByTestId("plate-crop")).toHaveCount(0);
    await expect(page.getByTestId("plate-time")).toHaveCount(0);
  });
});

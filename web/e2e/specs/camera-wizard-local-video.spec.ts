/**
 * Local video camera wizard tests.
 *
 * The wizard must let an admin pick an existing server-side video, probe it,
 * and create the camera through the dedicated local video endpoint without
 * issuing the network-camera config or go2rtc writes.
 */

import { test, expect } from "../fixtures/frigate-test";

const LIST_RESPONSE = {
  success: true,
  media_root: "/media/frigate",
  supported_extensions: [".mp4", ".mkv"],
  videos: [
    {
      name: "demo.mp4",
      path: "/media/frigate/demo.mp4",
      size: 4_500_000,
      modified_at: "2026-12-03T10:00:00+00:00",
    },
  ],
  directories: [
    {
      name: "clips",
      path: "/media/frigate/clips",
      video_count: 2,
    },
  ],
};

const PROBE_RESPONSE = {
  success: true,
  path: "/media/frigate/demo.mp4",
  source_type: "file",
  video: {
    codec: "h264",
    width: 1920,
    height: 1080,
    fps: 25,
    duration: 12.5,
    pixel_format: "yuv420p",
  },
  audio: {
    has_audio: true,
    codec: "aac",
    sample_rate: 48000,
    channel_layout: "stereo",
    channels: 2,
  },
  container: { format: "mov,mp4", duration: 12.5, size: 4_500_000 },
};

const DIRECTORY_PROBE_RESPONSE = {
  success: true,
  path: "/media/frigate/clips",
  source_type: "directory",
  directory: {
    name: "clips",
    path: "/media/frigate/clips",
    video_count: 2,
  },
  files: [
    {
      name: "clip1.mp4",
      path: "/media/frigate/clips/clip1.mp4",
      size: 1_000_000,
      modified_at: "2026-12-03T10:00:00+00:00",
      video: {
        codec: "h264",
        width: 1280,
        height: 720,
        fps: 25,
        duration: 4,
        pixel_format: "yuv420p",
      },
      audio: { has_audio: false },
      container: { format: "mov,mp4", duration: 4, size: 1_000_000 },
    },
    {
      name: "clip10.mp4",
      path: "/media/frigate/clips/clip10.mp4",
      size: 2_000_000,
      modified_at: "2026-12-03T10:05:00+00:00",
      video: {
        codec: "h264",
        width: 1920,
        height: 1080,
        fps: 30,
        duration: 5,
        pixel_format: "yuv420p",
      },
      audio: { has_audio: true },
      container: { format: "mov,mp4", duration: 5, size: 2_000_000 },
    },
  ],
  video: {
    codec: "h264",
    width: 1280,
    height: 720,
    fps: 25,
    duration: 4,
    pixel_format: "yuv420p",
  },
  total_duration: 9,
};

async function openWizard(page: import("@playwright/test").Page) {
  await page.goto("/settings?page=cameraManagement");
  await expect(
    page.getByRole("heading", { name: /Manage Cameras/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Add New Camera/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

function installLocalVideoRoutes(
  page: import("@playwright/test").Page,
  createResponse: Record<string, unknown>,
  onCreate?: (body: unknown) => void,
) {
  return Promise.all([
    page.route("**/api/local_videos", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(LIST_RESPONSE),
      }),
    ),
    page.route("**/api/local_videos/probe", (route) => {
      const path = (route.request().postDataJSON() as { path?: string }).path;
      const body = path?.startsWith("/media/frigate/clips")
        ? DIRECTORY_PROBE_RESPONSE
        : PROBE_RESPONSE;

      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    }),
    page.route("**/api/local_videos/cameras", (route) => {
      onCreate?.(route.request().postDataJSON());
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(createResponse),
      });
    }),
  ]);
}

test.describe("Camera wizard local video @medium @mobile", () => {
  test("creates a camera from a selected local video", async ({
    frigateApp,
  }) => {
    const createBodies: unknown[] = [];
    let configSetCalls = 0;
    let go2rtcStreamCalls = 0;

    await installLocalVideoRoutes(
      frigateApp.page,
      {
        success: true,
        name: "local_demo",
        path: "/media/frigate/demo.mp4",
        restart_required: true,
        message: "Camera created. Restart myVision to apply all changes.",
      },
      (body) => createBodies.push(body),
    );
    await frigateApp.page.route("**/api/config/set", (route) => {
      configSetCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
    });
    await frigateApp.page.route("**/api/go2rtc/streams/local_demo", (route) => {
      go2rtcStreamCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
    });

    const dialog = await openWizard(frigateApp.page);
    await dialog.getByPlaceholder(/front_door/i).fill("local_demo");

    await dialog.getByRole("radio", { name: /Local video/i }).click();
    await expect(dialog.getByPlaceholder("192.168.1.100")).toBeHidden();
    await expect(dialog.getByTestId("local-video-list")).toBeVisible();
    await expect(dialog.getByTestId("local-video-loop-notice")).toContainText(
      "5 seconds",
    );

    await dialog.getByTestId("local-video-file-demo.mp4").click();
    await expect(dialog.getByTestId("local-video-probe-result")).toContainText(
      "1920x1080",
    );
    await expect(dialog.getByTestId("local-video-probe-result")).toContainText(
      "25 fps",
    );

    await dialog.getByRole("button", { name: /^Continue$/i }).click();

    await expect(dialog.getByTestId("local-video-summary")).toBeVisible();
    await expect(dialog.getByTestId("local-video-summary")).toContainText(
      "Detect resolution: 1280x720",
    );
    await expect(dialog.getByTestId("local-video-summary")).toContainText(
      "5 seconds",
    );

    await dialog.getByRole("button", { name: /Save New Camera/i }).click();

    await expect.poll(() => createBodies.length).toBe(1);
    expect(createBodies[0]).toMatchObject({
      name: "local_demo",
      path: "/media/frigate/demo.mp4",
    });
    expect(configSetCalls).toBe(0);
    expect(go2rtcStreamCalls).toBe(0);
    await expect(frigateApp.page.getByText(/created/i)).toBeVisible();
    await expect(
      frigateApp.page.getByText(/live preview is not ready/i),
    ).toHaveCount(0);
  });

  test("creates a camera from a directory in filename order", async ({
    frigateApp,
  }) => {
    const createBodies: unknown[] = [];
    let configSetCalls = 0;
    let go2rtcStreamCalls = 0;

    await installLocalVideoRoutes(
      frigateApp.page,
      {
        success: true,
        name: "local_demo",
        path: "/media/frigate/clips",
        source_type: "directory",
        file_count: 2,
        restart_required: true,
        message: "Camera created. Restart myVision to apply all changes.",
      },
      (body) => createBodies.push(body),
    );
    await frigateApp.page.route("**/api/config/set", (route) => {
      configSetCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
    });
    await frigateApp.page.route("**/api/go2rtc/streams/local_demo", (route) => {
      go2rtcStreamCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
    });

    const dialog = await openWizard(frigateApp.page);
    await dialog.getByPlaceholder(/front_door/i).fill("local_demo");
    await dialog.getByRole("radio", { name: /Local video/i }).click();
    await dialog.getByRole("radio", { name: /^Directory$/i }).click();

    await expect(
      dialog.getByTestId("local-video-directory-list"),
    ).toBeVisible();
    await expect(
      dialog.getByTestId("local-video-directory-clips"),
    ).toContainText("2 videos");
    await dialog.getByTestId("local-video-directory-clips").click();

    const probeResult = dialog.getByTestId(
      "local-video-directory-probe-result",
    );
    await expect(probeResult).toContainText("2 files");
    await expect(probeResult).toContainText("9 s total");
    await expect(probeResult).toContainText("5 second pause");
    await expect(
      dialog.getByTestId("local-video-directory-file-0"),
    ).toContainText("1. clip1.mp4");
    await expect(
      dialog.getByTestId("local-video-directory-file-1"),
    ).toContainText("2. clip10.mp4");

    await dialog.getByRole("button", { name: /^Continue$/i }).click();

    const summary = dialog.getByTestId("local-video-summary");
    await expect(summary).toBeVisible();
    await expect(summary).toContainText("Local video directory");
    await expect(summary).toContainText("2 files · 9 s total");
    await expect(summary).toContainText("First file (reference): clip1.mp4");
    await expect(summary).toContainText("filename order");

    await dialog.getByRole("button", { name: /Save New Camera/i }).click();

    await expect.poll(() => createBodies.length).toBe(1);
    expect(createBodies[0]).toMatchObject({
      name: "local_demo",
      path: "/media/frigate/clips",
    });
    expect(configSetCalls).toBe(0);
    expect(go2rtcStreamCalls).toBe(0);
    await expect(frigateApp.page.getByText(/created/i)).toBeVisible();
  });

  test("keeps the wizard open when creation fails", async ({ frigateApp }) => {
    await installLocalVideoRoutes(frigateApp.page, {
      success: false,
      path: "/media/frigate/demo.mp4",
      message: "A camera with this name already exists.",
    });

    const dialog = await openWizard(frigateApp.page);
    await dialog.getByPlaceholder(/front_door/i).fill("local_demo");
    await dialog.getByRole("radio", { name: /Local video/i }).click();
    await dialog.getByTestId("local-video-file-demo.mp4").click();
    await dialog.getByRole("button", { name: /^Continue$/i }).click();
    await dialog.getByRole("button", { name: /Save New Camera/i }).click();

    await expect(
      frigateApp.page.getByText(/A camera with this name already exists/i),
    ).toBeVisible();
    await expect(dialog).toBeVisible();
  });

  test("shows guidance when the media library has no videos", async ({
    frigateApp,
  }) => {
    await frigateApp.page.route("**/api/local_videos", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...LIST_RESPONSE,
          videos: [],
          directories: [],
        }),
      }),
    );

    const dialog = await openWizard(frigateApp.page);
    await dialog.getByPlaceholder(/front_door/i).fill("local_demo");
    await dialog.getByRole("radio", { name: /Local video/i }).click();

    await expect(dialog.getByTestId("local-video-empty")).toContainText(
      "/media/frigate",
    );
    await dialog.getByRole("radio", { name: /^Directory$/i }).click();
    await expect(
      dialog.getByTestId("local-video-directory-empty"),
    ).toContainText("/media/frigate");
    await expect(
      dialog.getByRole("button", { name: /^Continue$/i }),
    ).toBeDisabled();
  });

  test("renders translated local video labels in Chinese", async ({
    frigateApp,
  }) => {
    await frigateApp.page.addInitScript(() =>
      localStorage.setItem("frigate-ui-language", "zh-CN"),
    );
    await installLocalVideoRoutes(frigateApp.page, {
      success: true,
      name: "local_demo",
      path: "/media/frigate/demo.mp4",
      restart_required: true,
      message: "Camera created. Restart myVision to apply all changes.",
    });

    await frigateApp.page.goto("/settings?page=cameraManagement");
    await expect(
      frigateApp.page.getByRole("heading", { name: /管理摄像头/ }),
    ).toBeVisible();
    await frigateApp.page.getByRole("button", { name: /添加新摄像头/ }).click();
    const dialog = frigateApp.page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/摄像头名称/).fill("local_demo");
    await dialog.getByRole("radio", { name: /本地视频/ }).click();
    await expect(dialog.getByTestId("local-video-loop-notice")).toContainText(
      "停顿 5 秒",
    );
    await dialog.getByTestId("local-video-file-demo.mp4").click();

    await expect(dialog.getByTestId("local-video-probe-result")).toContainText(
      "1920x1080",
    );
    await expect(dialog).not.toContainText("cameraWizard.");
  });
});

/**
 * Camera connection information -- MEDIUM tier.
 *
 * The connection editor is part of Camera Management and reads the normalized
 * connection detail endpoint. Routes are mocked locally because the feature
 * endpoints are not part of the default API mocker.
 */

import { test, expect } from "../../fixtures/frigate-test";
import type { Page } from "@playwright/test";
import type { CameraConnectionDetail } from "../../../src/types/cameraConnection";

const NETWORK_DETAIL: CameraConnectionDetail = {
  camera: "front_door",
  source_type: "network",
  upstream: "rtsp://viewer:********@10.0.0.2:554/main",
  inputs: [
    {
      path: "rtsp://viewer:********@10.0.0.2:554/main",
      roles: ["detect", "record"],
      restream: true,
      restream_name: "front_door",
      editable: false,
    },
  ],
  go2rtc_stream: {
    name: "front_door",
    source_type: "rtsp",
    source: ["rtsp://viewer:********@10.0.0.2:554/main"],
    shared: false,
    cameras: ["front_door"],
    editable: true,
  },
  webui_url: "http://10.0.0.2",
  onvif_host: "10.0.0.2",
  status: {
    configured: true,
    online: true,
    last_publish_at: null,
    never_published: true,
    error: null,
  },
  capabilities: {
    edit_source: true,
    read_only: false,
    credentials: true,
    clear_credential: true,
    manage_pairing: false,
    manage_publish: false,
    requires_restart: false,
  },
};

const RAW_DETAIL: CameraConnectionDetail = {
  ...NETWORK_DETAIL,
  upstream: "rtsp://viewer:secret@10.0.0.2:554/main",
  inputs: [
    {
      ...NETWORK_DETAIL.inputs[0],
      path: "rtsp://viewer:secret@10.0.0.2:554/main",
    },
  ],
  go2rtc_stream: {
    ...NETWORK_DETAIL.go2rtc_stream!,
    source: ["rtsp://viewer:secret@10.0.0.2:554/main"],
  },
};

const LOCAL_VIDEO_DETAIL: CameraConnectionDetail = {
  camera: "front_door",
  source_type: "local_video_file",
  upstream: "/media/frigate/old.mp4",
  inputs: [
    {
      path: "/media/frigate/old.mp4",
      roles: ["detect", "record"],
      restream: false,
      restream_name: null,
      editable: true,
    },
  ],
  go2rtc_stream: null,
  webui_url: null,
  onvif_host: null,
  status: {
    configured: true,
    online: false,
    last_publish_at: null,
    never_published: true,
    error: null,
  },
  capabilities: {
    edit_source: true,
    read_only: false,
    credentials: false,
    clear_credential: false,
    manage_pairing: false,
    manage_publish: false,
    requires_restart: true,
  },
};

const DEVICE_DETAIL: CameraConnectionDetail = {
  camera: "front_door",
  source_type: "device",
  upstream: "/dev/video0",
  inputs: [
    {
      path: "/dev/video0",
      roles: ["detect", "record"],
      restream: true,
      restream_name: "front_door",
      editable: true,
    },
  ],
  go2rtc_stream: {
    name: "front_door",
    source_type: "exec",
    source: ["/dev/video0"],
    shared: false,
    cameras: ["front_door"],
    editable: true,
  },
  webui_url: null,
  onvif_host: null,
  status: {
    configured: true,
    online: true,
    last_publish_at: null,
    never_published: true,
    error: null,
  },
  capabilities: {
    edit_source: true,
    read_only: false,
    credentials: false,
    clear_credential: false,
    manage_pairing: false,
    manage_publish: false,
    requires_restart: true,
  },
};

const BROWSER_DETAIL: CameraConnectionDetail = {
  camera: "front_door",
  source_type: "browser",
  upstream: null,
  inputs: [],
  go2rtc_stream: null,
  webui_url: null,
  onvif_host: null,
  status: {
    configured: true,
    online: false,
    last_publish_at: null,
    never_published: true,
    error: null,
  },
  capabilities: {
    edit_source: false,
    read_only: true,
    credentials: false,
    clear_credential: false,
    manage_pairing: false,
    manage_publish: true,
    requires_restart: false,
  },
};

type UpdateCall = {
  source?: string;
  confirm_probe_failure?: boolean;
  clear_credential?: boolean;
};

async function installRoutes(
  page: Page,
  options: {
    detail?: CameraConnectionDetail;
    raw?: CameraConnectionDetail;
    onUpdate?: (body: UpdateCall) => void;
    updateResponse?: (body: UpdateCall) => {
      status: number;
      json: Record<string, unknown>;
    };
  } = {},
) {
  const detail = options.detail ?? NETWORK_DETAIL;

  await page.route("**/api/config/raw_paths", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/cameras/front_door/connection/raw", (route) =>
    route.fulfill({ json: options.raw ?? RAW_DETAIL }),
  );
  await page.route("**/api/cameras/front_door/connection", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as UpdateCall;
      options.onUpdate?.(body);

      if (options.updateResponse) {
        const response = options.updateResponse(body);
        return route.fulfill({
          status: response.status,
          json: response.json,
        });
      }

      return route.fulfill({
        json: {
          success: true,
          applied: true,
          restart_required: false,
          warnings: [],
          camera: { ...NETWORK_DETAIL, upstream: body.source },
        },
      });
    }

    return route.fulfill({ json: detail });
  });
}

async function openConnectionEditor(page: Page) {
  const row = page.getByText("Front Door", { exact: true }).locator("..");
  await row.getByRole("button", { name: "Edit camera details" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("camera-connection-section")).toBeVisible();
  return dialog;
}

test.describe("camera connection information @medium", () => {
  test.beforeEach(async ({ frigateApp }) => {
    await frigateApp.page.route("**/api/local_cameras/cameras", (route) =>
      route.fulfill({ json: { cameras: [] } }),
    );
    await frigateApp.goto("/settings?page=cameraManagement");
    await expect(
      frigateApp.page.getByRole("heading", { name: /Manage Cameras/i }),
    ).toBeVisible();
  });

  test("shows the normalized network source and keeps credentials masked", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page);
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await expect(section.getByText("Network camera")).toBeVisible();
    await expect(
      section.getByText("rtsp://viewer:********@10.0.0.2:554/main").first(),
    ).toBeVisible();
    await expect(section.getByText("Online")).toBeVisible();
    await expect(section.getByText("front_door").first()).toBeVisible();
    await expect(section.getByText("http://10.0.0.2")).toBeVisible();
    await expect(section.getByText("10.0.0.2", { exact: true })).toBeVisible();
    await expect(section.getByText("secret")).toHaveCount(0);
  });

  test("reveals credentials only on request and hides them again", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page);
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await section.getByRole("button", { name: "Show credentials" }).click();
    await expect(
      section.getByText("rtsp://viewer:secret@10.0.0.2:554/main").first(),
    ).toBeVisible();

    await section.getByRole("button", { name: "Hide credentials" }).click();
    await expect(section.getByText("secret")).toHaveCount(0);
  });

  test("saves a new go2rtc source", async ({ frigateApp }) => {
    let update: UpdateCall | null = null;
    await installRoutes(frigateApp.page, {
      onUpdate: (body) => {
        update = body;
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await section.getByRole("button", { name: "Edit connection" }).click();
    const source = section.locator("#connection-source");
    await expect(source).toHaveValue(
      "rtsp://viewer:********@10.0.0.2:554/main",
    );
    await source.fill("rtsp://10.0.0.9:554/live");
    await section.getByRole("button", { name: /^Save$/i }).click();

    await expect.poll(() => update?.source).toBe("rtsp://10.0.0.9:554/live");
    await expect(
      section.getByText("Connection updated and applied immediately."),
    ).toBeVisible();
  });

  test("saves a direct ffmpeg input", async ({ frigateApp }) => {
    let update: UpdateCall | null = null;
    await installRoutes(frigateApp.page, {
      detail: {
        ...NETWORK_DETAIL,
        go2rtc_stream: {
          ...NETWORK_DETAIL.go2rtc_stream!,
          editable: false,
        },
        inputs: [
          {
            ...NETWORK_DETAIL.inputs[0],
            editable: true,
          },
        ],
      },
      onUpdate: (body) => {
        update = body;
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await section.getByRole("button", { name: "Edit connection" }).click();
    await expect(section.getByText("Input source")).toBeVisible();
    const source = section.locator("#connection-source");
    await expect(source).toHaveValue(
      "rtsp://viewer:********@10.0.0.2:554/main",
    );
    await source.fill("rtsp://10.0.0.9/live");
    await section.getByRole("button", { name: /^Save$/i }).click();

    await expect.poll(() => update?.source).toBe("rtsp://10.0.0.9/live");
    expect(update?.input_index).toBe(0);
  });

  test("keeps the form and the old detail when saving fails", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, {
      updateResponse: () => ({
        status: 500,
        json: { message: "The configuration could not be written." },
      }),
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await section.getByRole("button", { name: "Edit connection" }).click();
    await section.locator("#connection-source").fill("rtsp://10.0.0.9/live");
    await section.getByRole("button", { name: /^Save$/i }).click();

    await expect(
      section.getByText("The configuration could not be written."),
    ).toBeVisible();
    await expect(section.locator("#connection-source")).toHaveValue(
      "rtsp://10.0.0.9/live",
    );
    await expect(
      section.getByText("rtsp://viewer:********@10.0.0.2:554/main").first(),
    ).toBeVisible();
  });

  test("confirms before saving a source that failed to probe", async ({
    frigateApp,
  }) => {
    const updates: UpdateCall[] = [];
    await installRoutes(frigateApp.page, {
      onUpdate: (body) => {
        updates.push(body);
      },
      updateResponse: (body) => {
        if (body.confirm_probe_failure) {
          return {
            status: 200,
            json: {
              success: true,
              applied: true,
              restart_required: false,
              warnings: [],
              camera: NETWORK_DETAIL,
            },
          };
        }

        return {
          status: 400,
          json: {
            code: "probe_failed",
            can_confirm: true,
            message: "The new source could not be probed.",
          },
        };
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await section.getByRole("button", { name: "Edit connection" }).click();
    await section.locator("#connection-source").fill("rtsp://10.0.0.9/live");
    await section.getByRole("button", { name: /^Save$/i }).click();

    const confirm = frigateApp.page.getByRole("alertdialog");
    await expect(confirm).toBeVisible();
    await expect(
      confirm.getByText("Save without a successful probe?"),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Save anyway" }).click();

    await expect.poll(() => updates.length).toBe(2);
    expect(updates[1].confirm_probe_failure).toBe(true);
  });

  test("shows a shared go2rtc stream as read only", async ({ frigateApp }) => {
    await installRoutes(frigateApp.page, {
      detail: {
        ...NETWORK_DETAIL,
        go2rtc_stream: {
          ...NETWORK_DETAIL.go2rtc_stream!,
          shared: true,
          cameras: ["front_door", "backyard"],
          editable: false,
        },
        inputs: [
          {
            ...NETWORK_DETAIL.inputs[0],
            editable: false,
          },
        ],
        capabilities: {
          ...NETWORK_DETAIL.capabilities,
          edit_source: false,
          read_only: true,
        },
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await expect(section.getByText("Shared")).toBeVisible();
    await expect(
      section.getByText("Also used by: front_door, backyard"),
    ).toBeVisible();
    await expect(
      section.getByRole("button", { name: "Edit connection" }),
    ).toHaveCount(0);
  });

  test("shows phone cameras as read only with a pairing entry", async ({
    frigateApp,
  }) => {
    await installRoutes(frigateApp.page, {
      detail: {
        camera: "front_door",
        source_type: "phone",
        upstream: null,
        inputs: [],
        go2rtc_stream: null,
        webui_url: null,
        onvif_host: null,
        status: {
          configured: true,
          online: false,
          last_publish_at: null,
          never_published: true,
          error: null,
          paired: false,
          pairing_active: false,
          pairing_expires_at: null,
        },
        capabilities: {
          edit_source: false,
          read_only: true,
          credentials: false,
          clear_credential: false,
          manage_pairing: true,
          manage_publish: false,
          requires_restart: false,
        },
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await expect(section.getByText("Phone camera")).toBeVisible();
    await expect(section.getByText("Not paired")).toBeVisible();
    await expect(
      section.getByRole("button", { name: "Re-pair phone" }),
    ).toBeVisible();
    await expect(
      section.getByRole("button", { name: "Edit connection" }),
    ).toHaveCount(0);
  });

  test("replaces a local video source after probing it", async ({
    frigateApp,
  }) => {
    let probed: { path?: string } | null = null;
    let update: { path?: string } | null = null;
    await frigateApp.page.route("**/api/local_videos/probe", (route) => {
      probed = route.request().postDataJSON() as { path?: string };
      return route.fulfill({
        json: {
          success: true,
          path: "/media/frigate/new.mp4",
          source_type: "file",
          video: { width: 1920, height: 1080, fps: 25 },
          container: { format: "mp4", duration: 12 },
        },
      });
    });
    await frigateApp.page.route(
      "**/api/local_videos/cameras/front_door/source",
      (route) => {
        update = route.request().postDataJSON() as { path?: string };
        return route.fulfill({
          json: {
            success: true,
            applied: true,
            source_type: "file",
            source_path: "/media/frigate/new.mp4",
            playlist: "/media/frigate/new.m3u8",
            restart_required: true,
            message:
              "Local video source updated. Restart myVision to apply the new source.",
          },
        });
      },
    );
    await installRoutes(frigateApp.page, { detail: LOCAL_VIDEO_DETAIL });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await expect(section.getByText("Local video file")).toBeVisible();
    await section.getByRole("button", { name: "Edit connection" }).click();
    const source = section.locator("#connection-source");
    await expect(source).toHaveValue("/media/frigate/old.mp4");
    await source.fill("/media/frigate/new.mp4");
    await section.getByRole("button", { name: "Test source" }).click();

    await expect.poll(() => probed?.path).toBe("/media/frigate/new.mp4");
    await expect(section.getByText("1920x1080 · 25 fps")).toBeVisible();

    await section.getByRole("button", { name: /^Save$/i }).click();
    await expect.poll(() => update?.path).toBe("/media/frigate/new.mp4");
    await expect(
      section.getByText(
        "Local video source updated. Restart myVision to apply the new source.",
      ),
    ).toBeVisible();
  });

  test("replaces a server capture device", async ({ frigateApp }) => {
    let update: UpdateCall | null = null;
    await frigateApp.page.route("**/api/local_cameras/devices**", (route) =>
      route.fulfill({
        json: {
          sysfs_available: true,
          devices: [
            {
              path: "/dev/video0",
              name: "USB Camera",
              available: true,
              readable: true,
              capture: true,
              formats: [],
            },
            {
              path: "/dev/video1",
              name: "Laptop Camera",
              available: true,
              readable: true,
              capture: true,
              formats: [],
            },
          ],
        },
      }),
    );
    await installRoutes(frigateApp.page, {
      detail: DEVICE_DETAIL,
      onUpdate: (body) => {
        update = body;
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await expect(section.getByText("Server device")).toBeVisible();
    await expect(section.getByText("/dev/video0").first()).toBeVisible();
    await section.getByRole("button", { name: "Edit connection" }).click();

    const select = section.getByRole("combobox");
    await expect(select).toBeVisible();
    await select.click();
    await frigateApp.page
      .getByRole("option", { name: "Laptop Camera - /dev/video1" })
      .click();
    await section.getByRole("button", { name: /^Save$/i }).click();

    await expect.poll(() => update?.source).toBe("/dev/video1");
    await expect(
      section.getByText(
        "Connection saved. Restart myVision to apply the new stream.",
      ),
    ).toBeVisible();
  });

  test("clears saved credentials only after confirmation", async ({
    frigateApp,
  }) => {
    const updates: UpdateCall[] = [];
    await installRoutes(frigateApp.page, {
      onUpdate: (body) => {
        updates.push(body);
      },
    });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await section.getByRole("button", { name: "Edit connection" }).click();
    await section
      .getByRole("button", { name: "Remove saved credentials" })
      .click();
    await section.getByRole("button", { name: /^Save$/i }).click();

    const confirm = frigateApp.page.getByRole("alertdialog");
    await expect(confirm).toBeVisible();
    await expect(confirm.getByText("Remove saved credentials?")).toBeVisible();
    expect(updates).toHaveLength(0);

    await confirm.getByRole("button", { name: "Remove credentials" }).click();
    await expect.poll(() => updates.length).toBe(1);
    expect(updates[0].clear_credential).toBe(true);
  });

  test("issues a new publishing token for a browser camera", async ({
    frigateApp,
  }) => {
    let tokenRequests = 0;
    await frigateApp.page.route(
      "**/api/local_cameras/cameras/front_door/publish-token",
      (route) => {
        tokenRequests += 1;
        return route.fulfill({
          json: {
            success: true,
            camera: BROWSER_DETAIL,
            device_token: "publish-token",
            token_type: "Bearer",
            expires_at: 9999999999,
            publish_path: "/api/go2rtc/webrtc?src=front_door",
          },
        });
      },
    );
    await installRoutes(frigateApp.page, { detail: BROWSER_DETAIL });
    const dialog = await openConnectionEditor(frigateApp.page);
    const section = dialog.getByTestId("camera-connection-section");

    await expect(section.getByText("Browser camera")).toBeVisible();
    await section
      .getByRole("button", { name: "Publish from this browser" })
      .click();

    await expect.poll(() => tokenRequests).toBe(1);
    await expect(dialog.getByTestId("browser-camera-publisher")).toBeVisible();
    await expect(
      section.getByRole("button", { name: "Edit connection" }),
    ).toHaveCount(0);
  });
});

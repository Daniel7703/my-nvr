/**
 * Product branding tests -- MEDIUM tier.
 *
 * Browser tabs and the desktop sidebar must use the myVision brand.
 */

import { test, expect } from "../fixtures/frigate-test";
import { installFirstRun } from "../helpers/setup-wizard";

test.describe("Product branding @medium @mobile", () => {
  test("browser tab titles use myVision", async ({ frigateApp }) => {
    await frigateApp.goto("/");
    await expect(frigateApp.page).toHaveTitle("Live - myVision");

    await frigateApp.goto("/settings");
    await expect(frigateApp.page).toHaveTitle("Settings - myVision");
  });

  test("Chinese browser tab titles keep the myVision brand", async ({
    frigateApp,
  }) => {
    await frigateApp.page.addInitScript(() =>
      localStorage.setItem("frigate-ui-language", "zh-CN"),
    );

    await frigateApp.goto("/");
    await expect(frigateApp.page).toHaveTitle("实时监控 - myVision");

    await frigateApp.goto("/settings");
    await expect(frigateApp.page).toHaveTitle("设置 - myVision");
  });

  test("desktop sidebar shows the brand logo", async ({ frigateApp }) => {
    test.skip(frigateApp.isMobile, "The sidebar is desktop only");

    await frigateApp.goto("/");
    await expect(frigateApp.page.getByTestId("brand-logo")).toBeVisible();
  });

  test("brand mark follows the theme accent and manifest uses myVision", async ({
    frigateApp,
  }) => {
    await frigateApp.goto("/");

    const logo = frigateApp.page.getByTestId("brand-logo");
    await expect(logo).toBeVisible();

    const colors = await logo.evaluate((element) => {
      const probe = document.createElement("span");
      probe.style.color = "hsl(var(--selected))";
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return {
        actual: getComputedStyle(element).color,
        expected,
      };
    });
    expect(colors.actual).toBe(colors.expected);

    const ring = logo.locator("circle").last();
    await expect(ring).toHaveAttribute("stroke", "currentColor");
    expect(
      await ring.evaluate((element) => getComputedStyle(element).strokeWidth),
    ).toBe("3.5px");

    const manifest = await frigateApp.page.evaluate(async () => {
      const href = document.querySelector<HTMLLinkElement>(
        'link[rel="manifest"]',
      )?.href;
      return href
        ? await fetch(href).then((response) => response.json())
        : null;
    });
    expect(manifest?.name).toBe("myVision");
    expect(manifest?.short_name).toBe("myVision");

    const favicon = await frigateApp.page.evaluate(async () => {
      const link = [
        ...document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']"),
      ].find((element) => element.sizes.value === "32x32");
      if (!link) {
        return null;
      }
      const image = new Image();
      image.src = link.href;
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    });
    expect(favicon).toEqual({ width: 32, height: 32 });
  });

  test("setup welcome renders the large brand mark", async ({ frigateApp }) => {
    await installFirstRun(frigateApp, frigateApp.page);
    await frigateApp.goto("/");

    const logo = frigateApp.page.getByTestId("brand-logo");
    await expect(logo).toBeVisible();
    const box = await logo.boundingBox();
    expect(box?.width).toBe(64);
    expect(box?.height).toBe(64);
    await expect(logo.locator("path").first()).toHaveAttribute("d", /M8 32C14/);

    const legacyBirdPaths = await frigateApp.page
      .locator("svg path")
      .evaluateAll((nodes) =>
        nodes
          .map((node) => node.getAttribute("d") ?? "")
          .filter((path) => path.includes("M130 446.5")),
      );
    expect(legacyBirdPaths).toEqual([]);
  });
});

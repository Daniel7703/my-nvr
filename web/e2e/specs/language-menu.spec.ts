/**
 * Language menu tests -- HIGH tier.
 *
 * The language switcher must resolve every supported language through the
 * shared menu-key mapping so labels never fall back to raw keys.
 */

import { test, expect } from "../fixtures/frigate-test";

test.describe("Language menu @high", () => {
  test.skip(
    ({ frigateApp }) => frigateApp.isMobile,
    "The sidebar menu is desktop-only",
  );

  test("renders labels for languages that previously missed menu keys", async ({
    frigateApp,
  }) => {
    await frigateApp.page.addInitScript(() => {
      localStorage.setItem("frigate-ui-language", "vi");
    });
    await frigateApp.installDefaults();
    await frigateApp.goto("/");

    await frigateApp.page.getByTestId("settings-menu-trigger").click();
    await frigateApp.page.getByRole("menuitem", { name: "Ngôn ngữ" }).hover();

    // Vietnamese used to miss zhHant, bs, srLatn, and be while every other
    // locale also missed srLatn.
    await expect(
      frigateApp.page.getByRole("menuitem", {
        name: "繁體中文 (Traditional Chinese)",
      }),
    ).toBeVisible({ timeout: 5_000 });
    await expect(
      frigateApp.page.getByRole("menuitem", {
        name: "Srpski (Serbian, Latin)",
      }),
    ).toBeVisible();
  });
});

test.describe("Language menu mobile @mobile", () => {
  test("opens the settings drawer and lists languages", async ({
    frigateApp,
  }) => {
    test.skip(!frigateApp.isMobile, "The drawer only renders on mobile");

    await frigateApp.page.addInitScript(() => {
      localStorage.setItem("frigate-ui-language", "vi");
    });
    await frigateApp.installDefaults();
    await frigateApp.goto("/");

    await frigateApp.page.getByTestId("settings-menu-trigger").click();
    await frigateApp.page.getByText("Ngôn ngữ", { exact: true }).click();

    await expect(
      frigateApp.page.getByText("繁體中文 (Traditional Chinese)", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 5_000 });
  });
});

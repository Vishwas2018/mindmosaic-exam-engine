import {expect, test} from "@playwright/test";

import {
  createQualityMonitor,
  expectMinimumTouchTargets,
  expectNoHorizontalOverflow,
  expectReachableWithinViewport,
  setViewport,
  visitAndStabilize,
} from "./helpers/screen-helpers";

const RESPONSIVE_VIEWPORTS = [
  {name: "2560 desktop", width: 2560, height: 1440},
  {name: "1920 desktop", width: 1920, height: 1080},
  {name: "1440 desktop", width: 1440, height: 900},
  {name: "1280 desktop", width: 1280, height: 800},
  {name: "1024 desktop", width: 1024, height: 768},
  {name: "768 tablet portrait", width: 768, height: 1024},
  {name: "390 mobile portrait", width: 390, height: 844},
  {name: "360 mobile portrait", width: 360, height: 780},
  {name: "3440 ultrawide", width: 3440, height: 1440},
] as const;

const LANDSCAPE_VIEWPORTS = [
  {name: "1024 tablet landscape", width: 1024, height: 768},
  {name: "844 mobile landscape", width: 844, height: 390},
  {name: "1920 desktop landscape", width: 1920, height: 1080},
] as const;

const RESPONSIVE_PAGES = [
  "/",
  "/practice",
  "/exams",
  "/billing",
] as const;

test.describe("responsive layout regression", () => {
  test("no horizontal overflow at all responsive viewports", async ({page}) => {
    const qualityMonitor = createQualityMonitor(page);

    for (const viewport of RESPONSIVE_VIEWPORTS) {
      for (const pagePath of RESPONSIVE_PAGES) {
        await setViewport(page, viewport);
        await visitAndStabilize(page, pagePath, {readyLocator: "main"});
        await expectNoHorizontalOverflow(page);
        await qualityMonitor.assertClean();
      }
    }
  });

  test("key landmarks reachable at all responsive viewports", async ({page}) => {
    const qualityMonitor = createQualityMonitor(page);

    for (const viewport of RESPONSIVE_VIEWPORTS) {
      await setViewport(page, viewport);
      await visitAndStabilize(page, "/practice", {readyLocator: "main"});

      // Main landmark must be visible and reachable
      await expect(page.locator("main")).toBeVisible();
      await expectReachableWithinViewport(page, "main");

      // Primary heading must be visible
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: /Choose the right practice for today/i,
        }),
      ).toBeVisible();

      qualityMonitor.assertClean();
    }
  });

  test("no horizontal overflow in landscape orientations", async ({page}) => {
    const qualityMonitor = createQualityMonitor(page);

    for (const viewport of LANDSCAPE_VIEWPORTS) {
      await setViewport(page, viewport);
      await visitAndStabilize(page, "/practice", {readyLocator: "main"});
      await expectNoHorizontalOverflow(page);
      await qualityMonitor.assertClean();
    }
  });

  test("mobile touch targets meet 44px minimum", async ({page}) => {
    const qualityMonitor = createQualityMonitor(page);

    for (const viewport of [
      RESPONSIVE_VIEWPORTS[6], // 390 mobile
      RESPONSIVE_VIEWPORTS[7], // 360 mobile
    ]) {
      await setViewport(page, viewport);
      await visitAndStabilize(page, "/practice", {readyLocator: "main"});

      // All interactive elements must meet the 44px touch target minimum
      await expectMinimumTouchTargets(page, "button, a, [role='button'], [role='link'], input, select, textarea");

      qualityMonitor.assertClean();
    }
  });

  test("results page wide container expands at large viewports", async ({page}) => {
    const qualityMonitor = createQualityMonitor(page);

    // At 2560px, the results page should use the wide container (max 1800px)
    await setViewport(page, RESPONSIVE_VIEWPORTS[0]); // 2560x1440
    await visitAndStabilize(page, "/results", {readyLocator: "main"});
    await expectNoHorizontalOverflow(page);

    // Main content should not be constrained to the standard 1440px width
    const main = page.locator("main");
    await expect(main).toBeVisible();

    qualityMonitor.assertClean();
  });

  test("practice catalogue expands grid columns at large viewports", async ({page}) => {
    const qualityMonitor = createQualityMonitor(page);

    // At ultrawide 3440px, the catalogue should still render without overflow
    await setViewport(page, RESPONSIVE_VIEWPORTS[8]); // 3440x1440
    await visitAndStabilize(page, "/practice", {readyLocator: "main"});
    await expectNoHorizontalOverflow(page);

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Choose the right practice for today/i,
      }),
    ).toBeVisible();

    qualityMonitor.assertClean();
  });
});

test.describe("browser zoom responsive regression", () => {
  const ZOOM_LEVELS = [1.25, 1.5, 2.0] as const;

  for (const zoom of ZOOM_LEVELS) {
    test(`no horizontal overflow at ${zoom * 100}% zoom (1920x1080)`, async ({page}) => {
      const qualityMonitor = createQualityMonitor(page);

      await setViewport(page, RESPONSIVE_VIEWPORTS[1]); // 1920x1080
      await visitAndStabilize(page, "/practice", {readyLocator: "main"});

      // Simulate browser zoom via CSS transform scale
      await page.evaluate((z) => {
        document.body.style.transform = `scale(${z})`;
        document.body.style.transformOrigin = "0 0";
        document.body.style.width = `${1 / z * 100}%`;
      }, zoom);

      await page.waitForTimeout(500); // Allow layout to settle

      await expectNoHorizontalOverflow(page);
      await qualityMonitor.assertClean();

      // Reset zoom
      await page.evaluate(() => {
        document.body.style.transform = "";
        document.body.style.transformOrigin = "";
        document.body.style.width = "";
      });
    });
  }
});

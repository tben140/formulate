import { expect, test, type Page, type Request } from "@playwright/test";

import { addToCart } from "./helpers";

/**
 * ⚠️ PECR consent (ADR 0008), checked in a real browser: nothing reaches
 * Klaviyo or PostHog before the shopper accepts, or after they decline.
 *
 * Every request to either is intercepted and answered here, so the suite
 * never sends real events, whichever keys the build has. Without either key
 * there's no banner and nothing to test, so it skips.
 */

const TRACKERS =
  /(^https:\/\/([a-z-]+\.)?klaviyo\.com\/)|(^https:\/\/[a-z.]*posthog\.com\/)/;

const recordTrackers = async (page: Page) => {
  const seen: Request[] = [];
  await page.route(TRACKERS, async (route) => {
    seen.push(route.request());
    await route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
  });
  return seen;
};

const banner = (page: Page) => page.getByRole("region", { name: "Cookies" });

const openWithBanner = async (page: Page) => {
  await page.goto("/products/magnesium-glycinate", { waitUntil: "networkidle" });
  test.skip(!(await banner(page).isVisible()), "no Klaviyo or PostHog key in this build");
};

test("nothing is sent before the shopper chooses", async ({ page }) => {
  const seen = await recordTrackers(page);
  await openWithBanner(page);
  // Browse and add to cart: the events that would be tracked.
  await addToCart(page);
  expect(seen.map((r) => r.url())).toEqual([]);
});

test("nothing is sent after the shopper declines, and no Klaviyo cookie is set", async ({
  page,
  context,
}) => {
  const seen = await recordTrackers(page);
  await openWithBanner(page);
  await banner(page).getByRole("button", { name: "Decline" }).click();
  await expect(banner(page)).toBeHidden();
  await page.reload({ waitUntil: "networkidle" });
  await expect(banner(page)).toBeHidden();
  expect(seen.map((r) => r.url())).toEqual([]);
  const cookies = await context.cookies();
  expect(cookies.filter((c) => c.name.startsWith("__kla"))).toEqual([]);
  expect(cookies.find((c) => c.name === "formulate_tracking_consent")?.value).toBe(
    "denied",
  );
});

test("accepting starts tracking, and withdrawing from the footer stops it", async ({
  page,
}) => {
  const seen = await recordTrackers(page);
  await openWithBanner(page);
  await banner(page).getByRole("button", { name: "Accept" }).click();
  await expect(banner(page)).toBeHidden();
  await expect.poll(() => seen.length, { timeout: 10_000 }).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Cookie preferences" }).click();
  // Withdrawal after Accept reloads the page; from the click on, nothing.
  const beforeWithdrawal = seen.length;
  const reloaded = page.waitForEvent("load");
  await banner(page).getByRole("button", { name: "Decline" }).click();
  await reloaded;
  await page.waitForLoadState("networkidle");
  expect(seen.length).toBe(beforeWithdrawal);
  await page.goto("/collections/best-sellers", { waitUntil: "networkidle" });
  expect(seen.length).toBe(beforeWithdrawal);
});

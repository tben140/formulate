import { expect, test, type Page } from "@playwright/test";

import { decideConsent } from "./helpers";

/**
 * What a shopper sees when a service behind the browser fails. Requests are
 * intercepted and answered with errors, so nothing real is sent.
 *
 * Shopify outages on server-rendered pages aren't reachable from here: those
 * requests leave the server, not the browser. components/error-state.test.tsx
 * covers the error page itself.
 */

test.beforeEach(async ({ context, baseURL }) => {
  await decideConsent(context, baseURL);
});

const signUp = (page: Page) =>
  page.getByLabel("Get restock and subscription news");

test("email sign-up explains a Klaviyo outage and keeps the address", async ({
  page,
}) => {
  await page.route("https://a.klaviyo.com/client/**", (route) =>
    route.fulfill({ status: 503, body: "" }),
  );
  await page.goto("/", { waitUntil: "networkidle" });
  test.skip(!(await signUp(page).isVisible()), "no email sign-up on this build");
  await signUp(page).fill("sam.taylor@gmail.com");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(
    page.getByText(/Something went wrong at our end|We couldn't reach/),
  ).toBeVisible();
  await expect(signUp(page)).toHaveValue("sam.taylor@gmail.com");
  await expect(signUp(page)).toHaveAttribute("aria-invalid", "true");
});

test("email sign-up explains a dropped connection", async ({ page }) => {
  await page.route("https://a.klaviyo.com/client/**", (route) => route.abort("failed"));
  await page.goto("/", { waitUntil: "networkidle" });
  test.skip(!(await signUp(page).isVisible()), "no email sign-up on this build");
  await signUp(page).fill("sam.taylor@gmail.com");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(
    page.getByText(/couldn't reach our email service|Something went wrong/),
  ).toBeVisible();
});

test("a missing product is a proper 404, not an error", async ({ page }) => {
  const response = await page.goto("/products/no-such-product-e2e");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});

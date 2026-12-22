import { expect, test } from "@playwright/test";

/**
 * Collection pagination (SHO-44). Every demo collection fits on one page of
 * 24, so these check the edges: no pagination when there's one page, and a bad
 * cursor in a link falls back to the first page instead of an error. Paging
 * itself is unit-tested in packages/shopify (pagination.test.ts) and was
 * checked by hand at 4 per page.
 */

test("a collection that fits on one page has no pagination", async ({ page }) => {
  await page.goto("/collections/best-sellers");
  await expect(
    // A product card: its link is the title; the price sits beside it.
    page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ has: page.getByRole("link") })
      .filter({ hasText: "£" })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pagination" })).toHaveCount(0);
});

test("a malformed cursor shows the first page, not an error", async ({ page }) => {
  const response = await page.goto("/collections/best-sellers?after=not%20a%20cursor!");
  expect(response?.status()).toBe(200);
  await expect(
    // The collection's own title: the menu calls it Best Sellers, Shopify
    // "Featured" (an editorial pick, not measured sales).
    page.getByRole("heading", { level: 1, name: "Featured" }),
  ).toBeVisible();
  await expect(
    // A product card: its link is the title; the price sits beside it.
    page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ has: page.getByRole("link") })
      .filter({ hasText: "£" })
      .first(),
  ).toBeVisible();
});

test("the first page's canonical is the bare collection URL", async ({ page }) => {
  await page.goto("/collections/best-sellers?filter.v.availability=1");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/collections\/best-sellers$/,
  );
});

import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { applyFilter, decideConsent } from "./helpers";

/**
 * Product search with filters (SHO-153). Results depend on the catalogue and
 * on Search & Discovery's settings, so these assert on products that should
 * always match rather than on exact counts.
 */

const results = (page: Page) =>
  page.locator('section[aria-labelledby="search-results"] a[href^="/products/"]');

const search = async (page: Page, term: string) => {
  await page.getByRole("combobox", { name: "Search products" }).fill(term);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(term)}`));
};

test("the header's Search link opens product search", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole("search")).toBeVisible();
});

test("a search finds matching products", async ({ page }) => {
  await page.goto("/search");
  await search(page, "omega");
  await expect(results(page).filter({ hasText: "Omega-3 Fish Oil" })).toBeVisible();
  await expect(results(page).filter({ hasText: "Omega-3 Algae Oil" })).toBeVisible();
});

test("filters narrow search results and keep the search term", async ({ page }) => {
  await page.goto("/search?q=protein");
  await applyFilter(page, "Flavour", /^Chocolate/);

  await expect(page).toHaveURL(/q=protein/);
  await expect(page).toHaveURL(/filter\.v\.option\.flavour=Chocolate/);
  await expect(results(page).filter({ hasText: "Whey Protein" })).toBeVisible();
  await expect(results(page).filter({ hasText: "Plant Protein" })).toBeVisible();
  await expect(results(page).filter({ hasText: "Creatine" })).toHaveCount(0);
});

test("a search with no matches says so", async ({ page }) => {
  await page.goto("/search?q=zzzqqqxx");
  await expect(page.getByText(/No products match/)).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test.beforeEach(async ({ context, baseURL }) => decideConsent(context, baseURL));

  test("search still works: it's a plain form", async ({ page }) => {
    await page.goto("/search");
    await search(page, "omega");
    await expect(results(page).filter({ hasText: "Omega-3 Fish Oil" })).toBeVisible();
  });
});

/**
 * Search suggestions as you type (SHO-103), against the real store's catalogue.
 * "magn" only matches Magnesium Glycinate's family of words, so the first
 * suggestion is stable while the catalogue is.
 */
test("suggestions appear as you type, and the keyboard picks one", async ({ page }) => {
  await page.goto("/search", { waitUntil: "networkidle" });
  const box = page.getByRole("combobox", { name: "Search products" });

  await box.fill("m");
  // One letter is below the shared minimum: no request, no list.
  await expect(page.getByRole("listbox")).toBeHidden();

  await box.fill("magn");
  const list = page.getByRole("listbox", { name: "Suggested products" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toContainText("Magnesium Glycinate");
  // Straight from Shopify's CDN, like every other image: not through
  // Next's image optimiser, which the site doesn't use (docs/security.md).
  await expect(list.getByRole("option").first().locator("img")).toHaveAttribute(
    "src",
    /^https:\/\/cdn\.shopify\.com\//,
  );
  await expect(
    page.getByRole("status").filter({ hasText: /suggestions?\./ }),
  ).toBeAttached();

  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  await box.press("ArrowDown");
  const first = list.getByRole("option").first();
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(box).toHaveAttribute(
    "aria-activedescendant",
    (await first.getAttribute("id"))!,
  );

  await box.press("Enter");
  await page.waitForURL(/\/products\/magnesium-glycinate/);
});

test("Up from the box highlights the last suggestion", async ({ page }) => {
  await page.goto("/search", { waitUntil: "networkidle" });
  const box = page.getByRole("combobox", { name: "Search products" });
  await box.fill("vitamin");
  const options = page
    .getByRole("listbox", { name: "Suggested products" })
    .getByRole("option");
  await expect(options.first()).toBeVisible();

  await box.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(options.first()).toHaveAttribute("aria-selected", "false");
});

test("Escape closes the list, and Enter still runs a full search", async ({ page }) => {
  await page.goto("/search", { waitUntil: "networkidle" });
  const box = page.getByRole("combobox", { name: "Search products" });
  await box.fill("magn");
  await expect(page.getByRole("listbox")).toBeVisible();

  await box.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(box).toHaveValue("magn");

  await box.press("Enter");
  await page.waitForURL(/\/search\?q=magn/);
  // The results page doesn't suggest its own term back.
  await expect(page.getByRole("listbox")).toBeHidden();
});

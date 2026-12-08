import { expect, type BrowserContext, type Page } from "@playwright/test";

/**
 * Shared steps. Each test gets a fresh browser context, so a fresh cart
 * cookie: tests never see each other's carts.
 */

/** The cart drawer, by its accessible name. */
export const drawer = (page: Page) => page.getByRole("dialog", { name: "Shopping cart" });

/** The header's cart button, whatever its count. */
export const cartButton = (page: Page) =>
  page.getByRole("button", { name: /^Open cart/ });

/**
 * Opens a product page and waits for hydration. The form is a Server Action,
 * so clicking before React attaches submits it natively and reloads the page.
 */
export const openProduct = async (page: Page, handle: string) => {
  await page.goto(`/products/${handle}`, { waitUntil: "networkidle" });
};

/** Adds whatever is selected and waits for the drawer to open. */
export const addToCart = async (page: Page) => {
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(drawer(page)).toBeVisible();
};

/**
 * The product titles of the drawer's lines, top to bottom.
 *
 * Read from each line's "Remove … from cart" button, which only cart lines
 * have: other lists in the drawer (suggestions, SHO-116) stay out of it, and
 * no styling class is involved.
 */
export const lineTitles = async (page: Page) => {
  const buttons = await drawer(page)
    .getByRole("button", { name: /^Remove .+ from cart$/ })
    .all();
  // The name is the button's text: "Remove", then a screen-reader-only title.
  const names = await Promise.all(buttons.map((button) => button.textContent()));
  return names.map((name) =>
    (name ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^Remove (.+) from cart$/, "$1"),
  );
};

/**
 * Starts the test as a shopper who has already declined tracking, so the
 * consent banner (fixed to the bottom of the screen) isn't covering anything.
 * Needed without JavaScript, where the banner's buttons can't dismiss it.
 */
export const decideConsent = async (
  context: BrowserContext,
  baseURL: string | undefined,
) => {
  if (!baseURL) return;
  await context.addCookies([
    { name: "formulate_tracking_consent", value: "denied", url: baseURL },
  ]);
};

/**
 * Whether every variant of a product is sold out, read from its Product
 * JSON-LD (one Offer per variant, lib/structured-data.ts). For tests that rely
 * on the demo store's stock plan (docs/demo-store.md): they skip, saying why,
 * when the store's stock has drifted from it, rather than failing.
 */
export const isSoldOut = async (page: Page, handle: string): Promise<boolean> => {
  const response = await page.request.get(`/products/${handle}`);
  expect(response.ok(), `GET /products/${handle}`).toBe(true);
  const html = await response.text();
  const offers = [
    ...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs),
  ]
    .map(
      (match) => JSON.parse(match[1] ?? "null") as { "@type"?: string; offers?: unknown },
    )
    .filter((data) => data?.["@type"] === "Product")
    .flatMap((data) => (data.offers ?? []) as { availability?: string }[]);
  // No offers means the probe can't tell, not that it's sold out.
  expect(offers.length, `offers in ${handle}'s Product JSON-LD`).toBeGreaterThan(0);
  return offers.every((o) => o.availability !== "https://schema.org/InStock");
};

/**
 * The filter sidebar, or on a phone the sheet, which FilterSheetFocus makes a
 * dialog while it's open.
 */
export const filterPanel = (page: Page) =>
  page
    .getByRole("complementary", { name: "Filters" })
    .or(page.getByRole("dialog", { name: "Filters" }));

/**
 * Opens the filter panel and applies one value. On a wide screen the panel is
 * a sidebar, always open; on a phone it's a sheet behind the "Filter" link,
 * which works without JavaScript too (`:target`). Groups past the first few
 * start collapsed.
 */
export const applyFilter = async (page: Page, group: string, value: RegExp) => {
  const opener = page.getByRole("link", { name: /^Filter( \d+ active)?$/ });
  if (await opener.isVisible()) await opener.click();
  const panel = filterPanel(page);
  await expect(panel).toBeVisible();
  // A collapsed group's values are hidden, so its fieldset isn't found.
  const values = panel.getByRole("group", { name: group });
  if (!(await values.isVisible())) {
    await panel.getByText(group, { exact: true }).click();
  }
  const box = values.getByLabel(value);
  // Values past the first few sit under "Show N more".
  if (!(await box.isVisible())) {
    await values.getByText(/^Show \d+ more$/).click();
  }
  const before = page.url();
  await box.check();
  // With JavaScript, ticking applies at once (components/auto-submit-form.tsx);
  // without it, the panel is a plain form with an Apply button.
  const apply = panel.getByRole("button", { name: "Apply" });
  if (await apply.isVisible()) await apply.click();
  await page.waitForURL((url) => url.toString() !== before);
};

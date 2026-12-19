import { expect, test, type Page } from "@playwright/test";

/**
 * Shopper journeys on the theme (SHO-223), against the temporary theme CI
 * pushes. The accessibility spec opens these pages; this one uses them.
 *
 * Relies on the demo store's stock plan (docs/demo-store.md): Magnesium
 * Glycinate is sold out in 200 mg and in stock in 375 mg, and has app-owned
 * subscription plans. Each test makes its own cart (a fresh browser context).
 *
 * Run by hand, not on every PR: Shopify rate-limits cart requests from one IP
 * (429) and puts its bot check ("Your connection needs to be verified") in
 * front of a runner that makes several, so from GitHub's runners these fail
 * for reasons that aren't the theme's. Start them from Actions →
 * "Accessibility (theme)" → Run workflow, which sets THEME_JOURNEYS=1, or
 * locally with the same variable. Desktop only, and no checkout, to keep the
 * request count down; checkout's handoff is on the release checklist
 * (docs/runbook.md).
 */

test.beforeEach(({}, testInfo) => {
  test.skip(!process.env.THEME_JOURNEYS, "journeys run by hand (THEME_JOURNEYS=1)");
  test.skip(
    testInfo.project.name !== "desktop",
    "cart requests are rate-limited; desktop only",
  );
});

const open = async (page: Page, path: string) => {
  await page.goto(path, { waitUntil: "load" });
  await page.waitForFunction(() => customElements.get("product-form") !== undefined);
};

const drawer = (page: Page) => page.getByRole("dialog", { name: "Cart" });
const cartLink = (page: Page) => page.getByRole("link", { name: /^Open cart/ });
const addButton = (page: Page) =>
  page.locator("product-form").getByRole("button", { name: "Add to cart", exact: true });

test("choosing a sold-out size says so, and offers a restock alert", async ({ page }) => {
  await open(page, "/products/magnesium-glycinate");
  await page.locator("product-form label", { hasText: "375 mg" }).click();
  await expect(addButton(page)).toBeEnabled();
  await expect(page.locator("back-in-stock")).toBeHidden();

  await page.locator("product-form label", { hasText: "200 mg" }).click();
  await expect(
    page.locator("product-form").getByRole("button", { name: "Sold out" }),
  ).toBeDisabled();
  await expect(page.getByLabel("Email me when it's back")).toBeVisible();
});

test("adding a subscription opens the drawer with the plan on the line", async ({
  page,
}) => {
  await open(page, "/products/magnesium-glycinate");
  await page.locator("product-form label", { hasText: "375 mg" }).click();
  const plan = page
    .locator("product-form")
    .getByRole("radio", { name: /subscription|deliver/i })
    .first();
  // The demo store's subscription product (docs/demo-store.md): no plan is a
  // broken purchase path, not a reason to skip.
  await expect(plan).toBeVisible();
  const planName = ((await plan.locator("..").textContent()) ?? "").trim();
  await plan.check();
  await addButton(page).click();

  await expect(drawer(page)).toHaveAttribute("open", "");
  await expect(drawer(page).locator(".cart-line__title")).toHaveText(
    /Magnesium Glycinate/,
  );
  await expect(drawer(page).locator(".cart-line__plan")).toContainText(
    planName.split(" £")[0] ?? "",
  );
  // The header badge follows.
  await expect(cartLink(page)).toHaveAccessibleName("Open cart, 1 item");
});

test("the drawer changes a quantity and removes a line, and the badge follows", async ({
  page,
}) => {
  await open(page, "/products/daily-multivitamin");
  await addButton(page).click();
  await expect(drawer(page)).toHaveAttribute("open", "");

  const quantity = drawer(page)
    .getByLabel(/^Quantity for/)
    .first();
  await expect(quantity).toHaveAccessibleDescription(/up to 6/);
  await quantity.fill("7");
  expect(
    await quantity.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow),
  ).toBe(true);
  await expect(quantity).toHaveAttribute("max", "6");
  await quantity.fill("3");
  await drawer(page)
    .getByRole("button", { name: /^Update/ })
    .first()
    .click();
  await expect(cartLink(page)).toHaveAccessibleName("Open cart, 3 items");

  await drawer(page)
    .getByRole("button", { name: /^Remove/ })
    .first()
    .click();
  await expect(cartLink(page)).toHaveAccessibleName("Open cart, empty");
});

test("the cart page enforces the drawer limit without submitting an invalid edit", async ({
  page,
}) => {
  await open(page, "/products/daily-multivitamin");
  await addButton(page).click();
  await expect(drawer(page)).toHaveAttribute("open", "");
  await open(page, "/cart");
  const quantity = page
    .getByRole("main")
    .getByRole("spinbutton", { name: /^Quantity for/ })
    .first();
  await expect(quantity).toHaveAccessibleDescription(/up to 6/);
  await quantity.fill("7");
  expect(
    await quantity.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow),
  ).toBe(true);
  await quantity.fill("6");
  expect(
    await quantity.evaluate((input: HTMLInputElement) => input.checkValidity()),
  ).toBe(true);
});

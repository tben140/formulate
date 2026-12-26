import { BRAND_NAME } from "@formulate/tokens";
import { expect, test, type APIRequestContext } from "@playwright/test";

import { openProduct } from "./helpers";

test("a collection renders its products", async ({ page }) => {
  await page.goto("/collections/best-sellers");
  // The page's heading is the collection's title in Shopify, "Featured";
  // the menu links to it as "Best Sellers".
  await expect(page.getByRole("heading", { level: 1, name: "Featured" })).toBeVisible();
  // Each product card links to its page and shows a price. The link is the
  // title, stretched over the card, so the price is in the card, not the link.
  const cards = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.getByRole("link"), hasText: "£" });
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThan(0);
  await expect(cards.first().getByRole("link").first()).toHaveAttribute(
    "href",
    /^\/products\/[^/]+$/,
  );
  await expect(cards.first()).toContainText("£");
});

/**
 * The first card's image is the Largest Contentful Paint at every column count,
 * so it alone is eager and high priority. Every other card is lazy: React
 * preloads each eager image in <head>, and several raced the LCP image on a
 * phone (SHO-148). A hard-coded "first row" broke when the column count
 * changed; this holds for any layout.
 */
for (const path of ["/collections/best-sellers", "/search?q=vitamin"]) {
  test(`only the first card's image loads first on ${path}`, async ({ page }) => {
    await page.goto(path);
    const images = page.locator("main li img");
    await expect(images.first()).toBeVisible();
    expect(await images.count(), "a grid of several").toBeGreaterThan(1);
    await expect(page.locator('main li img:not([loading="lazy"])')).toHaveCount(1);
    await expect(page.locator('main li img[fetchpriority="high"]')).toHaveCount(1);
    await expect(images.first()).toHaveAttribute("loading", "eager");
    await expect(images.first()).toHaveAttribute("fetchpriority", "high");
  });
}

test("a search with no results links back to the collections", async ({ page }) => {
  await page.goto("/search?q=zzqxnomatch");
  await expect(page.getByText("No products match “zzqxnomatch”")).toBeVisible();
  await page.getByRole("link", { name: "browse the collections" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("a product page renders title, price and a buyable button", async ({ page }) => {
  await openProduct(page, "whey-protein");
  await expect(
    page.getByRole("heading", { level: 1, name: "Whey Protein" }),
  ).toBeVisible();
  await expect(page.getByText(/£\d+\.\d{2}/).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Add to cart – £[\d.]+$/ }),
  ).toBeEnabled();
});

/**
 * Needs one variant sold out (inventory tracked, `inventoryPolicy: DENY`)
 * while its product's other variant stays in stock. The demo store's plan
 * holds **Magnesium Glycinate 200 mg / 30 days at 0 available** (docs/demo-store.md,
 * added with #26). When that variant is back in stock, as before a sale, the
 * test is skipped and says why, rather than failing on the store's stock.
 */
const SOLD_OUT = {
  handle: "magnesium-glycinate",
  // The option value shown on the page, and the variant's full title, which
  // names its JSON-LD offer. They differ since the pack-size option was added
  // (8 Nov): the page shows only options with more than one value.
  option: "200 mg",
  variant: "200 mg / 30 days",
};

test("a sold-out option is marked and cannot be bought", async ({ page }) => {
  await openProduct(page, SOLD_OUT.handle);
  // Whether it's in stock comes from the page's Product JSON-LD (one Offer per
  // variant, lib/structured-data.ts), not from the label under test, so a
  // label that forgets "(sold out)" fails rather than skipping.
  const jsonLd = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  const offer = jsonLd
    .map((text) => JSON.parse(text) as { "@type"?: string; offers?: unknown })
    .filter((data) => data["@type"] === "Product")
    .flatMap((data) => (data.offers ?? []) as { name?: string; availability?: string }[])
    .find((o) => o.name === SOLD_OUT.variant);
  expect(offer, `no JSON-LD offer for ${SOLD_OUT.variant}`).toBeDefined();
  test.skip(
    offer?.availability === "https://schema.org/InStock",
    `${SOLD_OUT.handle} ${SOLD_OUT.variant} is in stock; the stock plan needs it at 0`,
  );

  // What a screen reader announces, and what a sighted shopper sees.
  await expect(
    page.getByRole("radio", { name: `${SOLD_OUT.option} (sold out)` }),
  ).toBeAttached();
  await expect(page.locator("label", { hasText: SOLD_OUT.option })).toHaveClass(
    /line-through/,
  );

  // The label's text includes its screen-reader-only "(sold out)".
  await page.getByText(`${SOLD_OUT.option} (sold out)`, { exact: true }).click();
  // `exact`: on a phone the sticky bar (SHO-117) adds a second, differently
  // named "Sold out, …" button.
  await expect(
    page.getByRole("button", { name: "Sold out", exact: true }),
  ).toBeDisabled();
});

test("an unknown product is a 404", async ({ page }) => {
  const response = await page.goto("/products/this-product-does-not-exist");
  expect(response?.status()).toBe(404);
});

/**
 * The root layout's title template appends " — <brand>" to every page below
 * it, so those pages set only their own part. Search and the policies pages
 * once added the brand themselves too and read "Search — Formulate —
 * Formulate".
 */
test("page titles name the brand once", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(BRAND_NAME);
  await page.goto("/search?q=magnesium");
  await expect(page).toHaveTitle(`Search — ${BRAND_NAME}`);
  await page.goto("/policies/privacy-policy");
  await expect(page).toHaveTitle(`Policy — ${BRAND_NAME}`);
});

test("the product photo keeps its own shape beside a tall details column", async ({
  page,
}) => {
  // At 768 px the details column was 961 px tall and the photo stretched to
  // match, cropped to fit. Checked at the widths where the two columns sit
  // side by side, and at phone width.
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/products/magnesium-glycinate");
    const photo = page.locator("main img").first();
    await expect(photo).toBeVisible();
    const { shown, natural } = await photo.evaluate((img: HTMLImageElement) => {
      const box = img.getBoundingClientRect();
      return {
        shown: box.width / box.height,
        natural: img.naturalWidth / img.naturalHeight,
      };
    });
    expect(Math.abs(shown - natural), `at ${width}px`).toBeLessThan(0.02);
  }
});

/**
 * The first product with exactly one photo, going by each page's structured
 * data, which lists every photo whatever the gallery draws. Looked up rather
 * than named: the products are gaining photos in Shopify, and each one named
 * here stopped having a single photo within days.
 */
const oneImageProduct = async (request: APIRequestContext) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/\/products\/[^/<\s]+(?=<\/loc>)/g)].map(([p]) => p);
  for (const path of new Set(paths)) {
    const html = await (await request.get(path)).text();
    const images = /"image":(\[[^\]]*\])/.exec(html)?.[1];
    if (images && (JSON.parse(images) as string[]).length === 1) return path;
  }
  return null;
};

test("a one-image product shows a plain photo, not a carousel", async ({
  page,
  request,
}) => {
  // With more than one photo, the gallery becomes a swipeable carousel
  // (components/product-gallery.tsx). This pins the single-image case: no
  // arrows, thumbnails or count, and the photo is still the eager LCP image.
  const path = await oneImageProduct(request);
  test.skip(
    !path,
    "every product has several photos; product-gallery.test.tsx covers one",
  );
  await page.goto(path!);
  // Found by what the gallery sets, not its description: the merchant can
  // change an image's alt text.
  const photo = page.getByRole("main").locator('img[fetchpriority="high"]').first();
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute("loading", "eager");
  // A carousel is a region named "<title> images".
  await expect(page.getByRole("region", { name: / images$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Next|Previous) image$/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: /^Show image/ })).toHaveCount(0);
});

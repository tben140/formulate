import type { ProductByHandleResult } from "@formulate/shopify";

/**
 * Shared fixtures (SHO-221). Plain data, so the same objects can become
 * Storybook story args after v1 (SHO-227). Only the fields the code under test
 * reads are filled in.
 */

type Product = NonNullable<ProductByHandleResult["product"]>;

const money = (amount: string) => ({ amount, currencyCode: "GBP" }) as const;

export const SUBSCRIBE_PLAN = "gid://shopify/SellingPlan/1001";
/** A plan in a group no app owns: Shopify seed data that never charges again. */
export const SEED_PLAN = "gid://shopify/SellingPlan/2002";

const allocation = (planId: string, name: string, amount: string) => ({
  sellingPlan: { id: planId, name },
  priceAdjustments: [{ price: money(amount) }],
});

const variant = (
  id: string,
  size: string,
  amount: string,
  availableForSale: boolean,
  sku: string | null,
) => ({
  id: `gid://shopify/ProductVariant/${id}`,
  title: size,
  sku,
  availableForSale,
  price: money(amount),
  selectedOptions: [{ name: "Size", value: size }],
  sellingPlanAllocations: {
    pageInfo: { hasNextPage: false },
    nodes: [
      allocation(
        SUBSCRIBE_PLAN,
        "Deliver every 30 days, save 10%",
        (Number(amount) * 0.9).toFixed(2),
      ),
      allocation(SEED_PLAN, "Seed plan nobody manages", "1.00"),
    ],
  },
});

/** Two sizes, the larger sold out, with one app-owned plan and one seed plan. */
export const productFixture = {
  id: "gid://shopify/Product/1",
  handle: "magnesium-glycinate",
  title: "Magnesium Glycinate",
  vendor: "Double Helix",
  description: "Two strength options.Gentle on the stomach.",
  featuredImage: { url: "https://cdn.shopify.com/featured.jpg" },
  images: {
    nodes: [
      { url: "https://cdn.shopify.com/a.jpg" },
      { url: "https://cdn.shopify.com/b.jpg" },
    ],
  },
  options: [
    {
      name: "Size",
      optionValues: [{ name: "60 capsules" }, { name: "120 capsules" }],
    },
  ],
  sellingPlanGroups: {
    nodes: [
      {
        appName: "Recharge",
        sellingPlans: { nodes: [{ id: SUBSCRIBE_PLAN }] },
      },
      { appName: null, sellingPlans: { nodes: [{ id: SEED_PLAN }] } },
    ],
  },
  variants: {
    pageInfo: { hasNextPage: false },
    nodes: [
      variant("11", "60 capsules", "16.00", true, "MAG-60"),
      variant("12", "120 capsules", "28.00", false, null),
    ],
  },
} as unknown as Product;

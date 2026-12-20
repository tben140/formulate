import type { Product } from "../../lib/use-purchase";

/**
 * A product as the Storefront API returns it, only the fields the app reads.
 * The same shape as apps/web/test/fixtures/product.ts: two strengths, the
 * smaller sold out, one app-owned plan and one seed plan no app manages.
 */

const money = (amount: string) => ({ amount, currencyCode: "GBP" }) as const;

export const SUBSCRIBE_PLAN = "gid://shopify/SellingPlan/1001";
export const SEED_PLAN = "gid://shopify/SellingPlan/2002";

const variant = (
  id: string,
  strength: string,
  amount: string,
  availableForSale: boolean,
) => ({
  id: `gid://shopify/ProductVariant/${id}`,
  title: strength,
  availableForSale,
  price: money(amount),
  selectedOptions: [{ name: "Strength", value: strength }],
  sellingPlanAllocations: {
    pageInfo: { hasNextPage: false },
    nodes: [
      {
        sellingPlan: { id: SUBSCRIBE_PLAN, name: "Deliver every 30 days, save 15%" },
        priceAdjustments: [{ price: money((Number(amount) * 0.85).toFixed(2)) }],
      },
      {
        sellingPlan: { id: SEED_PLAN, name: "Seed plan nobody manages" },
        priceAdjustments: [{ price: money("1.00") }],
      },
    ],
  },
});

export const productFixture = {
  id: "gid://shopify/Product/1",
  handle: "magnesium-glycinate",
  title: "Magnesium Glycinate",
  options: [{ name: "Strength", optionValues: [{ name: "200 mg" }, { name: "375 mg" }] }],
  sellingPlanGroups: {
    nodes: [
      { appName: "Recharge", sellingPlans: { nodes: [{ id: SUBSCRIBE_PLAN }] } },
      { appName: null, sellingPlans: { nodes: [{ id: SEED_PLAN }] } },
    ],
  },
  variants: {
    pageInfo: { hasNextPage: false },
    nodes: [
      variant("11", "200 mg", "17.95", false),
      variant("12", "375 mg", "24.95", true),
    ],
  },
} as unknown as Product;

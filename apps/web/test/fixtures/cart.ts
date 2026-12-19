import type { Cart } from "@formulate/shopify";

/** Shared cart fixtures (SHO-221), plain data for tests now and stories later. */

const money = (amount: string) => ({ amount, currencyCode: "GBP" }) as const;

const line = (
  id: string,
  title: string,
  variantTitle: string,
  quantity: number,
  total: string,
  plan: string | null = null,
) => ({
  id: `gid://shopify/CartLine/${id}`,
  quantity,
  cost: { totalAmount: money(total) },
  sellingPlanAllocation: plan
    ? { sellingPlan: { id: "gid://shopify/SellingPlan/1001", name: plan } }
    : null,
  merchandise: {
    sellingPlanAllocations: { nodes: [] },
    id: `gid://shopify/ProductVariant/${id}`,
    title: variantTitle,
    image: { url: `https://cdn.shopify.com/${id}.jpg` },
    price: money(total),
    product: {
      sellingPlanGroups: { nodes: [] },
      id: `gid://shopify/Product/${id}`,
      handle: title.toLowerCase().replace(/ /g, "-"),
      title,
    },
  },
});

/** One subscription line and one one-off line: £14.40 + 2 × £9.00. */
export const mixedCartFixture = {
  id: "gid://shopify/Cart/hWNFJdtNYMY5SR85qnjLSobr?key=15dc779d89b2b104786f1e37e5046250",
  checkoutUrl: "https://shop.example.co.uk/cart/c/abc?key=123",
  totalQuantity: 3,
  buyerIdentity: { customer: null, email: null },
  cost: { subtotalAmount: money("32.40"), totalAmount: money("32.40") },
  lines: {
    nodes: [
      line(
        "1",
        "Magnesium Glycinate",
        "60 capsules",
        1,
        "14.40",
        "Deliver every 30 days, save 10%",
      ),
      line("2", "Creatine Monohydrate", "Default Title", 2, "18.00"),
    ],
  },
} as unknown as Cart;

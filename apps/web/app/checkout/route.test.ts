import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

import { checkoutReference } from "@/lib/checkout-reference";
import { GET } from "./route";

const getCart = vi.hoisted(() => vi.fn());
vi.mock("@/lib/cart", () => ({ getCart }));

const openCheckout = () =>
  GET(
    new NextRequest(
      `https://example.test/checkout?basket=${checkoutReference("original")}&payment=shop_pay&key=ignored`,
    ),
  );
const checkoutUrl = "https://shop.example.test/cart?key=original";
const gift = {
  quantity: 1,
  parentRelationship: { parent: { id: "primary" } },
  cost: { totalAmount: { amount: "0.00" } },
};
const basket = {
  id: "original",
  checkoutUrl,
  totalQuantity: 2,
  lines: { nodes: [{ quantity: 1 }, gift] },
};

it("checks the current price even when an older tab previously saw a free gift", async () => {
  getCart.mockResolvedValueOnce(basket).mockResolvedValueOnce({
    ...basket,
    lines: {
      nodes: [{ quantity: 1 }, { ...gift, cost: { totalAmount: { amount: "4.99" } } }],
    },
  });
  const first = await openCheckout();
  expect(first.headers.get("location")).toBe(checkoutUrl + "&payment=shop_pay");
  expect(first.headers.get("cache-control")).toContain("no-store");
  const second = await openCheckout();
  expect(second.status).toBe(409);
  expect(second.headers.has("location")).toBe(false);
});

it.each([null, { ...basket, totalQuantity: 3 }, { ...basket, id: "replacement" }])(
  "blocks checkout without a complete cart",
  async (cart) => {
    getCart.mockResolvedValueOnce(cart);
    expect((await openCheckout()).status).toBe(409);
  },
);

it("uses standard checkout if another tab has added a subscription", async () => {
  getCart.mockResolvedValueOnce({
    ...basket,
    lines: { nodes: [{ quantity: 1, sellingPlanAllocation: {} }, gift] },
  });
  expect((await openCheckout()).headers.get("location")).toBe(checkoutUrl);
});

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storefront", () => ({ storefront: { request } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

it.each(["ordinary", "charged gift", "subscription", "changed", "duplicate", "offline"])(
  "checks the last page of a large basket (%s)",
  async (scenario) => {
    const nodes = Array.from({ length: 250 }, (_, i) => ({ id: String(i), quantity: 1 }));
    const large = { ...basket, totalQuantity: 251, updatedAt: "first" };
    getCart.mockResolvedValueOnce({ ...large, lines: { nodes: nodes.slice(0, 100) } });
    const last = {
      ...gift,
      id: scenario === "duplicate" ? "0" : "250",
      cost: { totalAmount: { amount: scenario === "charged gift" ? "6" : "0" } },
      sellingPlanAllocation: scenario === "subscription" ? {} : null,
    };
    request
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cart: {
            ...large,
            lines: { nodes, pageInfo: { hasNextPage: true, endCursor: "next" } },
          },
        },
      })
      .mockResolvedValueOnce(
        scenario === "offline"
          ? { ok: false }
          : {
              ok: true,
              data: {
                cart: {
                  ...large,
                  updatedAt: scenario === "changed" ? "second" : "first",
                  lines: { nodes: [last], pageInfo: { hasNextPage: false } },
                },
              },
            },
      );
    const response = await openCheckout();
    expect(request).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ after: "next" }),
    );
    if (scenario === "ordinary")
      expect(response.headers.get("location")).toBe(checkoutUrl + "&payment=shop_pay");
    else if (scenario === "subscription")
      expect(response.headers.get("location")).toBe(checkoutUrl);
    else expect(response.status).toBe(409);
  },
);

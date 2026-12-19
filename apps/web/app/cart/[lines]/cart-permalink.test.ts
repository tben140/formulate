import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  tokens: vi.fn(),
}));

vi.mock("@/lib/cart", () => ({ cartClient: { addLinesOrCreate: mocks.create } }));
vi.mock("@/lib/customer-account", () => ({ readCustomerTokens: mocks.tokens }));
vi.mock("@/lib/storefront", () => ({
  storefront: { request: async () => ({ ok: true, data: { nodes: [] } }) },
}));

it.each(["guest", "expiring", "signed in"])(
  "creates an express checkout for a %s shopper",
  async (state) => {
    mocks.tokens.mockResolvedValue(
      state === "guest"
        ? null
        : {
            expiresAt: Date.now() + (state === "expiring" ? 1000 : 120000),
            accessToken: "test",
          },
    );
    mocks.create.mockResolvedValue({
      result: {
        ok: true,
        data: {
          lines: {
            nodes: [
              {
                id: "line",
                merchandise: { id: "gid://shopify/ProductVariant/42" },
                quantity: 1,
              },
            ],
          },
          checkoutUrl: "https://example.test/checkout",
        },
      },
    });
    const response = await GET(
      new NextRequest("https://example.test/cart/42:1?payment=shop_pay"),
      { params: Promise.resolve({ lines: "42:1" }) },
    );
    expect(mocks.create).toHaveBeenCalledWith({
      lines: [{ merchandiseId: "gid://shopify/ProductVariant/42", quantity: 1 }],
      cartId: null,
      customerAccessToken: expect.any(Function),
    });
    expect(await mocks.create.mock.lastCall?.[0].customerAccessToken()).toBe(
      state === "signed in" ? "test" : null,
    );
    expect(response.headers.get("location")).toBe(
      "https://example.test/checkout?payment=shop_pay",
    );
  },
);

it.each([
  ["https://other.test/path", "/"],
  ["invalid", "/"],
  ["https://example.test/products/a", "/products/a"],
])("recovers locally on a short fill from %s", async (referer, path) => {
  mocks.create.mockResolvedValue({
    result: {
      ok: true,
      data: {
        checkoutUrl: "https://example.test/checkout",
        lines: {
          nodes: [
            {
              id: "line",
              merchandise: { id: "gid://shopify/ProductVariant/42" },
              quantity: 1,
            },
          ],
        },
      },
    },
  });
  const response = await GET(
    new NextRequest("https://example.test/cart/42:2", { headers: { referer } }),
    { params: Promise.resolve({ lines: "42:2" }) },
  );
  expect(response.headers.get("location")).toBe("https://example.test" + path);
});

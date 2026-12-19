import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  tokens: vi.fn(),
}));

vi.mock("@/lib/cart", () => ({ cartClient: { create: mocks.create } }));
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
      ok: true,
      data: { checkoutUrl: "https://example.test/checkout" },
    });
    const response = await GET(
      new NextRequest("https://example.test/cart/42:1?payment=shop_pay"),
      { params: Promise.resolve({ lines: "42:1" }) },
    );
    expect(mocks.create).toHaveBeenCalledWith({
      lines: [{ merchandiseId: "gid://shopify/ProductVariant/42", quantity: 1 }],
      ...(state === "signed in" ? { customerAccessToken: "test" } : {}),
    });
    expect(response.headers.get("location")).toBe(
      "https://example.test/checkout?payment=shop_pay",
    );
  },
);

import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  add: vi.fn(),
  lookup: vi.fn(async () => ({ ok: true, data: { nodes: [] as unknown[] } })),
  tokens: vi.fn(),
}));

vi.mock("@/lib/cart", () => ({
  cartClient: { addLinesOrCreate: mocks.create, addLines: mocks.add },
}));
vi.mock("@/lib/customer-account", () => ({ readCustomerTokens: mocks.tokens }));
vi.mock("@/lib/storefront", () => ({
  storefront: { request: mocks.lookup },
}));

it.each(["guest", "expiring", "signed in", "cross-site", "same-site", "missing"])(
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
      new NextRequest("https://example.test/cart/42:1?payment=shop_pay", {
        headers:
          state === "missing"
            ? {}
            : { "sec-fetch-site": state.endsWith("-site") ? state : "same-origin" },
      }),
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
  expect(response.headers.get("location")).toBe(
    `https://example.test${path}?express-stopped=stock${path === "/" ? "" : "&express-variant=42"}`,
  );
});

it.each([
  { ok: false, error: { kind: "network", message: "timeout", cause: null } },
  { ok: true, data: null },
])("abandons express checkout when the gift write is unconfirmed", async (outcome) => {
  const id = "gid://shopify/ProductVariant/42";
  mocks.create.mockResolvedValueOnce({
    result: {
      ok: true,
      data: {
        id: "cart",
        checkoutUrl: "https://example.test/checkout",
        lines: { nodes: [{ id: "line", merchandise: { id }, quantity: 1 }] },
      },
    },
  });
  mocks.lookup.mockResolvedValueOnce({
    ok: true,
    data: {
      nodes: [
        {
          id,
          product: {
            freeGift: {
              reference: {
                id: "gift",
                availableForSale: true,
                product: { title: "Shaker" },
              },
            },
          },
        },
      ],
    },
  });
  vi.stubEnv("NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED", "true");
  mocks.add.mockClear().mockResolvedValueOnce(outcome);
  const response = await GET(new NextRequest("https://example.test/cart/42:1"), {
    params: Promise.resolve({ lines: "42:1" }),
  });
  expect(mocks.add).toHaveBeenCalledTimes(1);
  expect(response.headers.get("location")).toBe(
    "https://example.test/?express-stopped=failed",
  );
});

it.each([
  [
    "says so first",
    "https://example.test/products/a",
    "https://example.test/products/a?express-stopped=gift&express-variant=42",
  ],
  [
    "goes ahead once told",
    "https://example.test/products/a?express-stopped=gift&express-variant=42",
    "https://example.test/checkout",
  ],
  [
    "⚠️ says so again for another size",
    "https://example.test/products/a?express-stopped=gift&express-variant=41",
    "https://example.test/products/a?express-stopped=gift&express-variant=42",
  ],
  ["goes ahead with no page to return to", "", "https://example.test/checkout"],
])("when Shopify refuses the gift, %s", async (_, referer, location) => {
  const id = "gid://shopify/ProductVariant/42";
  const reference = { id: "gift", availableForSale: true, product: { title: "Shaker" } };
  mocks.create.mockResolvedValueOnce({
    result: {
      ok: true,
      data: {
        id: "cart",
        checkoutUrl: "https://example.test/checkout",
        lines: { nodes: [{ id: "line", merchandise: { id }, quantity: 1 }] },
      },
    },
  });
  mocks.lookup.mockResolvedValueOnce({
    ok: true,
    data: { nodes: [{ id, product: { freeGift: { reference } } }] },
  });
  vi.stubEnv("NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED", "true");
  mocks.add.mockResolvedValueOnce({
    ok: false,
    error: { kind: "userError", errors: [] },
  });
  const response = await GET(
    new NextRequest("https://example.test/cart/42:1", {
      headers: referer ? { referer } : {},
    }),
    { params: Promise.resolve({ lines: "42:1" }) },
  );
  expect(response.headers.get("location")).toBe(location);
});

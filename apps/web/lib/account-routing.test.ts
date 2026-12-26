import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { proxy as Proxy } from "@/proxy";

/**
 * Signed out, an account page answers with a real redirect. Its loading shell
 * streams first otherwise, and a redirect then needs JavaScript.
 */
let proxy: typeof Proxy;

beforeAll(async () => {
  vi.stubEnv("SHOPIFY_SHOP_ID", "1");
  vi.stubEnv("SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID", "client");
  vi.resetModules();
  ({ proxy } = await import("@/proxy"));
});

const session = (expiresAt: number) =>
  `formulate_customer=${encodeURIComponent(
    JSON.stringify({ accessToken: "a", refreshToken: "r", idToken: "i", expiresAt }),
  )}`;

const visit = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://example.test${path}`, { headers }));

describe("account pages", () => {
  it.each([
    ["/account", "/account/login?return_to=%2Faccount"],
    ["/account/orders/42", "/account/login?return_to=%2Faccount%2Forders%2F42"],
    // The page reads both of these as "/account" and order 42.
    ["/account?error=", "/account/login?return_to=%2Faccount"],
    [
      "/account/orders/%34%32",
      "/account/login?return_to=%2Faccount%2Forders%2F%2534%2532",
    ],
  ])("sends a signed-out visit to %s to sign in", (path, to) => {
    const response = visit(path);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`https://example.test${to}`);
  });

  it("refreshes an expired session, and lets a live one through", () => {
    expect(visit("/account", { cookie: session(0) }).headers.get("location")).toBe(
      "https://example.test/account/refresh?return_to=%2Faccount",
    );
    expect(visit("/account", { cookie: session(Date.now() + 3_600_000) }).status).toBe(
      200,
    );
  });

  it.each([
    ["a failed sign-in", "/account?error=sign-in", {}],
    ["an impossible order address", "/account/orders/nope", {}],
    ["a malformed order address", "/account/orders/%E0%A4%A", {}],
    ["a link followed inside the app", "/account", { "sec-fetch-dest": "empty" }],
  ])("leaves %s to the page", (_name, path, headers) => {
    expect(visit(path, headers).status).toBe(200);
  });
});

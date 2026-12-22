import type * as Shopify from "@formulate/shopify";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCookieJar, type CookieJar } from "@/test/cookie-jar";

const mocks = vi.hoisted(() => ({
  jar: null as unknown as CookieJar,
  refreshTokens: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => mocks.jar,
  headers: async () => new Headers(),
}));
vi.mock("@formulate/shopify", async (original) => ({
  ...(await original<typeof Shopify>()),
  refreshTokens: mocks.refreshTokens,
}));

// Read once, at import: a deployment with these set has sign-in.
vi.stubEnv("SHOPIFY_SHOP_ID", "12345");
vi.stubEnv("SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID", "client");
vi.stubEnv("FORMULATE_API_URL", "https://api.example.com");

const { submitReview } = await import("./reviews");

/** Expired, so sending has to renew it first. */
const TOKENS = {
  accessToken: "access",
  refreshToken: "refresh",
  idToken: "id",
  expiresAt: 0,
};

const send = () => {
  const form = new FormData();
  form.set("returnTo", "/products/whey-protein");
  form.set("body", "Mixes well.");
  return submitReview({ status: "idle" }, form);
};

describe("submitReview, when the session can't be renewed", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.jar = createCookieJar({ formulate_customer: JSON.stringify(TOKENS) });
  });

  const refuse = (status: number) =>
    mocks.refreshTokens.mockResolvedValue({
      ok: false,
      error: { kind: "http", status, message: "refused" },
    });

  it("stays signed in when Shopify is throttling or failing", async () => {
    for (const status of [429, 503]) {
      refuse(status);
      const state = await send();
      expect(state).toMatchObject({ status: "error", values: { body: "Mixes well." } });
      expect(state).not.toHaveProperty("signIn");
      expect(mocks.jar.values.has("formulate_customer")).toBe(true);
    }
  });

  it("signs out, and offers a sign-in, when Shopify refuses the token", async () => {
    refuse(400);
    expect(await send()).toMatchObject({
      status: "error",
      signIn: "/account/login?return_to=%2Fproducts%2Fwhey-protein",
    });
    expect(mocks.jar.values.has("formulate_customer")).toBe(false);
  });
});

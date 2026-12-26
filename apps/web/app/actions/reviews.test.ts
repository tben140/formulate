import type * as Shopify from "@formulate/shopify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const { customerIdValue } = await import("@/lib/customer-account");

const CUSTOMER = "gid://shopify/Customer/42";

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

describe("submitReview, when a request never answers", () => {
  /** A request that ends only when its deadline does. */
  const stalled = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason as Error));
    });
  const passed = () => AbortSignal.abort(new DOMException("slow", "TimeoutError"));

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("gives the renewal a deadline", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.jar = createCookieJar({ formulate_customer: JSON.stringify(TOKENS) });
    mocks.refreshTokens.mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "slow" },
    });
    expect(await send()).toMatchObject({ status: "error" });
    expect(mocks.refreshTokens).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ signal: expect.any(AbortSignal) as AbortSignal }),
    );
    expect(mocks.jar.values.has("formulate_customer")).toBe(true);
  });

  it("hands back what was typed when the Worker stalls", async () => {
    const live = { ...TOKENS, expiresAt: Date.now() + 3_600_000 };
    mocks.jar = createCookieJar({ formulate_customer: JSON.stringify(live) });
    vi.spyOn(AbortSignal, "timeout").mockImplementation(passed);
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
      init.signal?.aborted
        ? Promise.reject(init.signal.reason as Error)
        : stalled(init.signal),
    );
    const state = await send();
    expect(state).toMatchObject({ status: "error", values: { body: "Mixes well." } });
    // It may have been sent on, so it mustn't invite a second one.
    expect(state).toHaveProperty("message", expect.stringMatching(/may have arrived/));
    expect(state).not.toHaveProperty("signIn");
  });

  it("⚠️ sends the review when looking up a renewed session's customer stalls", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.jar = createCookieJar({
      formulate_customer: JSON.stringify(TOKENS),
      formulate_customer_id: customerIdValue(CUSTOMER, TOKENS.accessToken),
    });
    mocks.refreshTokens.mockResolvedValue({
      ok: true,
      data: { ...TOKENS, accessToken: "access-2", expiresAt: Date.now() + 3_600_000 },
    });
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 5000 ? passed() : new AbortController().signal,
    );
    vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
      url.endsWith("/reviews/new")
        ? Promise.resolve(Response.json({ ok: true }, { status: 202 }))
        : init.signal?.aborted
          ? Promise.reject(init.signal.reason as Error)
          : stalled(init.signal),
    );
    expect(await send()).toEqual({ status: "sent" });
    expect(mocks.jar.values.get("formulate_customer_id")).toBe(
      customerIdValue(CUSTOMER, "access-2"),
    );
  });
});

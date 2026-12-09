import { afterEach, describe, expect, it, vi } from "vitest";

import { handleReviewNew, type ReviewNewEnv } from "./review-new";
import { handleReviews, type ReviewsRouteEnv } from "./reviews";

/**
 * The two review routes' own checks: method, content type, size, sign-in and
 * the reviewer's purchase. What Judge.me receives, and the cache, are tested
 * in reviews.test.ts and review-submit.test.ts; the end-to-end paths through
 * the Worker in index.test.ts.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

const limiter = (success = true) => {
  const names: string[] = [];
  return {
    names,
    namespace: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        limit: () => {
          names.push(name);
          return Promise.resolve({ success });
        },
      }),
    } as unknown as ReviewNewEnv["RATE_LIMITER"],
  };
};

const env = (overrides: Partial<ReviewNewEnv> = {}): ReviewNewEnv =>
  ({
    SHOPIFY_STORE_DOMAIN: "shop.example",
    JUDGEME_PRIVATE_TOKEN: "jm_private_not_real",
    SHOPIFY_SHOP_ID: "100581966136",
    SHOPIFY_API_VERSION: "2026-04",
    RATE_LIMITER: limiter().namespace,
    ...overrides,
  }) as ReviewNewEnv;

const review = {
  productId: "gid://shopify/Product/7",
  rating: 5,
  name: "Sam Taylor",
  body: "Good.",
};

const post = (
  path: string,
  body: unknown,
  headers: Record<string, string> = { "content-type": "application/json" },
  method = "POST",
) =>
  new Request(`https://api.example${path}`, {
    method,
    headers,
    ...(method === "GET"
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

const signedIn = { "content-type": "application/json", Authorization: "Bearer token" };

/** Shopify's Customer Account API answering with this customer. */
const shopifyAnswers = (customer: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      status === 200
        ? Response.json({ data: { customer } })
        : new Response("no", { status }),
    ),
  );

const bought = (productId = "gid://shopify/Product/7") => ({
  id: "gid://shopify/Customer/42",
  emailAddress: { emailAddress: "sam@example.com" },
  orders: { nodes: [{ id: "o1", lineItems: { nodes: [{ productId }] } }] },
});

describe("POST /reviews/new", () => {
  it("takes only a JSON POST", async () => {
    expect(
      (await handleReviewNew(post("/reviews/new", null, {}, "GET"), env())).status,
    ).toBe(405);
    expect(
      (
        await handleReviewNew(
          post("/reviews/new", review, { "content-type": "text/plain" }),
          env(),
        )
      ).status,
    ).toBe(415);
  });

  it("answers 503 until Judge.me and the shop are configured", async () => {
    const res = await handleReviewNew(
      post("/reviews/new", review, signedIn),
      env({ JUDGEME_PRIVATE_TOKEN: "" } as Partial<ReviewNewEnv>),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: "not-configured" });
  });

  it("refuses an oversized body, and an invalid review, before asking Shopify", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const big = await handleReviewNew(
      post(
        "/reviews/new",
        JSON.stringify({ ...review, body: "x".repeat(8 * 1024) }),
        signedIn,
      ),
      env(),
    );
    expect(big.status).toBe(413);
    const invalid = await handleReviewNew(
      post("/reviews/new", { ...review, rating: 9 }, signedIn),
      env(),
    );
    expect(invalid.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a token Shopify rejects", async () => {
    shopifyAnswers(null, 401);
    const res = await handleReviewNew(post("/reviews/new", review, signedIn), env());
    expect(res.status).toBe(401);
  });

  it("refuses a customer who didn't buy the product", async () => {
    shopifyAnswers(bought("gid://shopify/Product/8"));
    const res = await handleReviewNew(post("/reviews/new", review, signedIn), env());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, reason: "not-purchased" });
  });

  it("refuses a phone-only account: Judge.me needs an email", async () => {
    shopifyAnswers({ ...bought(), emailAddress: null });
    const res = await handleReviewNew(post("/reviews/new", review, signedIn), env());
    expect(res.status).toBe(422);
  });

  it("says unavailable, not signed out, when Shopify fails", async () => {
    shopifyAnswers(null, 503);
    const res = await handleReviewNew(post("/reviews/new", review, signedIn), env());
    expect(res.status).toBe(502);
  });

  it("limits per customer, before reading their orders", async () => {
    shopifyAnswers(bought("gid://shopify/Product/8"));
    const { names, namespace } = limiter(false);
    const res = await handleReviewNew(
      post("/reviews/new", review, signedIn),
      env({ RATE_LIMITER: namespace }),
    );
    // Refused for the limit, though they didn't buy it: the limit came first.
    expect(res.status).toBe(429);
    expect(names).toEqual(["review-writer:42"]);
  });

  it("takes JSON in any letter case", async () => {
    shopifyAnswers(bought());
    const res = await handleReviewNew(
      post("/reviews/new", review, {
        ...signedIn,
        "content-type": "Application/JSON; charset=utf-8",
      }),
      env(),
    );
    expect(res.status).not.toBe(415);
  });
});

describe("POST /reviews", () => {
  const reviewsEnv = env() as unknown as ReviewsRouteEnv;
  it("takes JSON in any letter case, with parameters, and nothing that only contains it", async () => {
    const status = async (type: string) =>
      (await handleReviews(post("/reviews", "{", { "content-type": type }), reviewsEnv))
        .status;
    expect(await status("Application/JSON; charset=utf-8")).not.toBe(415);
    expect(await status("text/x-application/json")).toBe(415);
  });

  it("takes only a small JSON POST", async () => {
    expect(
      (await handleReviews(post("/reviews", null, {}, "GET"), reviewsEnv)).status,
    ).toBe(405);
    expect(
      (
        await handleReviews(
          post("/reviews", {}, { "content-type": "text/plain" }),
          reviewsEnv,
        )
      ).status,
    ).toBe(415);
    expect(
      (
        await handleReviews(
          post("/reviews", JSON.stringify({ handle: "x".repeat(2048) })),
          reviewsEnv,
        )
      ).status,
    ).toBe(413);
  });
});

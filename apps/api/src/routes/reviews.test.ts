import { describe, expect, it } from "vitest";

import { handleReviews, type ReviewsRouteEnv } from "./reviews";

/**
 * The reviews route's own checks: method, content type and size. What
 * Judge.me returns, and the cache, are tested in reviews.test.ts.
 */

const reviewsEnv = {
  SHOPIFY_STORE_DOMAIN: "shop.example",
  JUDGEME_PRIVATE_TOKEN: "jm_private_not_real",
  RATE_LIMITER: {
    idFromName: (name: string) => name,
    get: () => ({ limit: () => Promise.resolve({ success: true }) }),
  },
} as unknown as ReviewsRouteEnv;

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

describe("POST /reviews", () => {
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

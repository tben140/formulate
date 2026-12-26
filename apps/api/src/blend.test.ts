import { afterEach, describe, expect, it, vi } from "vitest";

import { blendRange } from "./blend";

const env = {
  SHOPIFY_STORE_DOMAIN: "shop.example",
  SHOPIFY_API_VERSION: "2026-04",
  SHOPIFY_STOREFRONT_TOKEN: "public-token",
};

afterEach(() => vi.unstubAllGlobals());

describe("blendRange", () => {
  it("is null without the Storefront token, without asking", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await blendRange({ ...env, SHOPIFY_STOREFRONT_TOKEN: "" })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is null when Shopify can't be reached, without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("network down"))),
    );
    expect(await blendRange(env)).toBeNull();
  });
});

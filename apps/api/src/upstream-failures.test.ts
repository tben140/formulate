import { afterEach, describe, expect, it, vi } from "vitest";

import { blendCodesOf, blendLabelOf, blendRange, withBlend } from "./blend";
import { rechargeList } from "./recharge-admin";
import { adminAccessToken, resetAdminTokenCache } from "./shopify-admin";
import { tryFetch } from "./try-fetch";

/**
 * How the Worker's upstream helpers behave when Shopify or Recharge answer
 * badly: each one gives its caller null, never a throw, and logs no secret.
 */

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetAdminTokenCache();
});

const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("tryFetch", () => {
  it("is null on a failure that isn't an Error, and says only that", async () => {
    const log = quiet();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject("socket closed")),
    );
    expect(await tryFetch("https://x.example", {}, "step")).toBeNull();
    expect(log).toHaveBeenCalledWith("step: request failed", { error: "unknown" });
  });
});

describe("rechargeList", () => {
  it("is null when Recharge answers without the list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ subscriptions: "nope" })),
    );
    expect(await rechargeList({}, "/subscriptions", "subscriptions")).toBeNull();
  });

  it("is null, and logs the path without its query, when Recharge refuses", async () => {
    const log = quiet();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 403 })),
    );
    expect(
      await rechargeList({}, "/subscriptions?customer_id=1", "subscriptions"),
    ).toBeNull();
    expect(log).toHaveBeenCalledWith("recharge read failed", {
      path: "/subscriptions",
      status: 403,
    });
  });
});

describe("adminAccessToken", () => {
  const env = {
    SHOPIFY_STORE_DOMAIN: "shop.example",
    SHOPIFY_CLIENT_ID: "client",
    SHOPIFY_CLIENT_SECRET: "secret",
  };

  it("keeps a token for a day when Shopify doesn't say how long", async () => {
    const fetch = vi.fn(async () => Response.json({ access_token: "tok" }));
    vi.stubGlobal("fetch", fetch);
    expect(await adminAccessToken(env, 0)).toBe("tok");
    expect(await adminAccessToken(env, 23 * 60 * 60 * 1000)).toBe("tok");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("is null when Shopify refuses, logging only its error code", async () => {
    const log = quiet();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "shop_not_permitted" }, { status: 400 })),
    );
    expect(
      await adminAccessToken({ ...env, SHOPIFY_CLIENT_SECRET: undefined }, 0),
    ).toBeNull();
    expect(log).toHaveBeenCalledWith("shopify admin token request failed", {
      status: 400,
      error: "shop_not_permitted",
    });
  });

  it("is null for an answer with no token and no error code", async () => {
    quiet();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>oops</html>")),
    );
    expect(await adminAccessToken(env, 0)).toBeNull();
  });
});

describe("blend", () => {
  const env = {
    SHOPIFY_STORE_DOMAIN: "shop.example",
    SHOPIFY_API_VERSION: "2026-04",
    SHOPIFY_STOREFRONT_TOKEN: "public",
  };

  it("is null when the Storefront answers badly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    expect(await blendRange(env)).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>")),
    );
    expect(await blendRange(env)).toBeNull();
  });

  it("reads the range in the store's order, one option per code, skipping bad entries", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: {
            metaobjects: {
              nodes: [
                {
                  code: { value: "mag" },
                  name: { value: "Magnesium (glycinate)" },
                  sort: { value: "2" },
                },
                {
                  code: { value: "zn" },
                  name: { value: " Zinc " },
                  sort: { value: "1" },
                },
                {
                  code: { value: "zn" },
                  name: { value: "Zinc again" },
                  sort: { value: "3" },
                },
                { code: { value: "bad code!" }, name: { value: "Nope" } },
                { code: { value: "vitd" } },
                {},
              ],
            },
          },
        }),
      ),
    );
    expect(await blendRange(env)).toEqual([
      { code: "zn", name: "Zinc", shortName: "Zinc" },
      { code: "mag", name: "Magnesium (glycinate)", shortName: "Magnesium" },
    ]);
  });

  it("is null when the answer has no list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: {} })),
    );
    expect(await blendRange(env)).toBeNull();
  });

  it("keeps every other property when writing a blend, in the range's order", () => {
    const range = [
      { code: "ZN", name: "Zinc", shortName: "Zinc" },
      { code: "MAG", name: "Magnesium (glycinate)", shortName: "Magnesium" },
    ];
    expect(
      withBlend(
        [
          { name: "_blend", value: "OLD" },
          { name: "Gift", value: "yes" },
          { name: 3, value: "dropped" },
        ],
        ["MAG", "ZN"],
        range,
      ),
    ).toEqual([
      { name: "Gift", value: "yes" },
      { name: "_blend", value: "ZN,MAG" },
      expect.objectContaining({ name: "Blend" }),
    ]);
    expect(withBlend(null, ["ZN"], range)[0]).toEqual({ name: "_blend", value: "ZN" });
  });

  it("reads codes and labels only from well-formed line properties", () => {
    expect(blendCodesOf(null)).toEqual([]);
    expect(blendCodesOf("nope")).toEqual([]);
    expect(blendLabelOf(null)).toBeNull();
    expect(blendLabelOf([{ name: "Other", value: "x" }])).toBeNull();
  });
});

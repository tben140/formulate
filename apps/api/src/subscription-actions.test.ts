import { afterEach, describe, expect, it, vi } from "vitest";

import {
  actOnSubscription,
  addMonths,
  isAllowedDate,
  parseAction,
  type ActionsEnv,
} from "./subscription-actions";

/**
 * The portal writes with an Admin token, so these pin that only the caller's
 * own subscription changes, and only in the ways the portal allows.
 */

const env: ActionsEnv = {
  SHOPIFY_SHOP_ID: "100581966136",
  SHOPIFY_API_VERSION: "2026-04",
  RECHARGE_ADMIN_TOKEN: "rc_not_real",
};

const TOKEN = "customer-access-token";
const CUSTOMER_ID = "8812345678";
const RECHARGE_CUSTOMER = 42;
const SUB = 891037192;
const NOW = new Date("2026-10-20T12:00:00Z");

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const subscription = (overrides: Record<string, unknown> = {}) => ({
  id: SUB,
  customer_id: RECHARGE_CUSTOMER,
  status: "active",
  is_skippable: true,
  next_charge_scheduled_at: "2026-11-05",
  external_product_id: { ecommerce: "9001" },
  ...overrides,
});

type Call = { url: string; method: string; body: unknown };

const stubUpstream = (
  options: {
    customer?: Response;
    sub?: Record<string, unknown> | "missing";
    charges?: unknown[];
    charge?: Record<string, unknown> | "missing";
    plans?: unknown[];
    writeFails?: boolean;
    /** URL fragments of Recharge reads that answer 500. */
    failReads?: string[];
    customers?: unknown[];
  } = {},
) => {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    // fallow-ignore-next-line complexity
    vi.fn((input: string, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      calls.push({
        url,
        method,
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      if (url.startsWith("https://shopify.com/")) {
        return Promise.resolve(
          options.customer ??
            jsonResponse({
              data: { customer: { id: `gid://shopify/Customer/${CUSTOMER_ID}` } },
            }),
        );
      }
      if (method === "GET" && options.failReads?.some((part) => url.includes(part))) {
        return Promise.resolve(new Response("", { status: 500 }));
      }
      if (method !== "GET" && url.startsWith("https://api.rechargeapps.com/")) {
        return Promise.resolve(
          options.writeFails ? new Response("", { status: 422 }) : jsonResponse({}),
        );
      }
      if (url.includes("/customers?")) {
        return Promise.resolve(
          jsonResponse({ customers: options.customers ?? [{ id: RECHARGE_CUSTOMER }] }),
        );
      }
      if (url.includes(`/subscriptions/`)) {
        const sub = options.sub ?? subscription();
        return Promise.resolve(
          sub === "missing"
            ? new Response("", { status: 404 })
            : jsonResponse({ subscription: sub }),
        );
      }
      if (url.includes("/charges?")) {
        return Promise.resolve(
          jsonResponse({
            charges: options.charges ?? [
              {
                id: 555,
                scheduled_at: "2026-11-05T00:00:00",
                customer_id: RECHARGE_CUSTOMER,
                line_items: [{ purchase_item_id: SUB }],
              },
            ],
          }),
        );
      }
      if (url.includes("/charges/")) {
        const charge = options.charge ?? { id: 555, customer: { id: RECHARGE_CUSTOMER } };
        return Promise.resolve(
          charge === "missing"
            ? new Response("", { status: 404 })
            : jsonResponse({ charge }),
        );
      }
      if (url.includes("/plans?")) {
        return Promise.resolve(
          jsonResponse({
            plans: options.plans ?? [
              {
                type: "subscription",
                subscription_preferences: {
                  order_interval_frequency: 30,
                  interval_unit: "day",
                },
              },
              {
                type: "subscription",
                subscription_preferences: {
                  order_interval_frequency: 60,
                  interval_unit: "day",
                },
              },
              { type: "onetime", subscription_preferences: {} },
            ],
          }),
        );
      }
      if (url.endsWith("/graphql.json") && url.includes("myshopify.com")) {
        const v = (value: string) => ({ value });
        return Promise.resolve(
          jsonResponse({
            data: {
              metaobjects: {
                nodes: [
                  { code: v("mg"), name: v("Magnesium (glycinate)"), sort: v("30") },
                  { code: v("d3"), name: v("Vitamin D3 (from lichen)"), sort: v("10") },
                  { code: v("k2"), name: v("Vitamin K2 (MK-7)"), sort: v("20") },
                  { code: v("zn"), name: v("Zinc"), sort: v("60") },
                  // A merchant's duplicate: only the first (by sort) counts.
                  { code: v("zn"), name: v("Zinc (picolinate)"), sort: v("70") },
                ],
              },
            },
          }),
        );
      }
      throw new Error(`unexpected upstream call: ${method} ${url}`);
    }),
  );
  return calls;
};

const request = (token: string | null = TOKEN) =>
  new Request("https://api.example/account/subscriptions/action", {
    method: "POST",
    headers: token ? { Authorization: token } : {},
  });

const act = (body: unknown, token: string | null = TOKEN) =>
  actOnSubscription(env, request(token), JSON.stringify(body), NOW);

// Shopify's sign-in check is a POST too; only Recharge writes count.
const writes = (calls: Call[]) =>
  calls.filter(
    (c) => c.method !== "GET" && c.url.startsWith("https://api.rechargeapps.com/"),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("⚠️ whose subscription", () => {
  it("does nothing without a token", async () => {
    const calls = stubUpstream();
    expect(
      await act(
        { subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" },
        null,
      ),
    ).toEqual({
      status: 401,
      body: { ok: false, reason: "unauthorized" },
    });
    expect(calls).toEqual([]);
  });

  it("stops at Shopify when the token isn't a live sign-in", async () => {
    const calls = stubUpstream({ customer: new Response("", { status: 401 }) });
    expect(
      (await act({ subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" }))
        .status,
    ).toBe(401);
    expect(calls).toHaveLength(1);
  });

  it("won't touch someone else's subscription, and says it doesn't exist", async () => {
    const calls = stubUpstream({ sub: subscription({ customer_id: 999 }) });
    const result = await act({ subscriptionId: SUB, action: "cancel", reason: "other" });
    expect(result).toEqual({ status: 404, body: { ok: false, reason: "not-found" } });
    expect(writes(calls)).toEqual([]);
  });

  it("answers a missing subscription the same way", async () => {
    stubUpstream({ sub: "missing" });
    expect(
      await act({ subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" }),
    ).toEqual({
      status: 404,
      body: { ok: false, reason: "not-found" },
    });
  });

  it("won't undo a skip on someone else's charge", async () => {
    const calls = stubUpstream({ charge: { id: 555, customer: { id: 999 } } });
    expect(
      (await act({ subscriptionId: SUB, action: "unskip", chargeId: 555 })).status,
    ).toBe(404);
    expect(writes(calls)).toEqual([]);
  });

  it("checks the request before asking anyone", async () => {
    const calls = stubUpstream();
    expect((await act({ subscriptionId: SUB, action: "delete" })).status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("the per-customer limit", () => {
  it("is keyed by the verified customer, and stops before Recharge", async () => {
    const calls = stubUpstream();
    const keys: string[] = [];
    const limited: ActionsEnv = {
      ...env,
      RATE_LIMITER: {
        idFromName: (name: string) => {
          keys.push(name);
          return name;
        },
        get: () => ({ limit: () => Promise.resolve({ success: false }) }),
      } as unknown as ActionsEnv["RATE_LIMITER"],
    };
    const result = await actOnSubscription(
      limited,
      request(),
      JSON.stringify({ subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" }),
      NOW,
    );
    expect(result).toEqual({ status: 429, body: { ok: false, reason: "rate-limited" } });
    expect(keys).toEqual([`customer:${CUSTOMER_ID}`]);
    expect(
      calls.filter((c) => c.url.startsWith("https://api.rechargeapps.com/")),
    ).toEqual([]);
  });
});

describe("the actions", () => {
  it("skips the next delivery of just this subscription, and offers the charge for undo", async () => {
    const calls = stubUpstream();
    expect(
      await act({ subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" }),
    ).toEqual({
      status: 200,
      body: { ok: true, skippedChargeId: 555 },
    });
    expect(writes(calls)).toEqual([
      {
        url: "https://api.rechargeapps.com/charges/555/skip",
        method: "POST",
        body: { purchase_item_ids: [SUB] },
      },
    ]);
  });

  it("won't skip a subscription Recharge marks unskippable", async () => {
    const calls = stubUpstream({ sub: subscription({ is_skippable: false }) });
    expect(
      (await act({ subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" }))
        .status,
    ).toBe(409);
    expect(writes(calls)).toEqual([]);
  });

  it("undoes a skip", async () => {
    const calls = stubUpstream();
    expect(
      (await act({ subscriptionId: SUB, action: "unskip", chargeId: 555 })).status,
    ).toBe(200);
    expect(writes(calls)[0]).toMatchObject({
      url: "https://api.rechargeapps.com/charges/555/unskip",
      body: { purchase_item_ids: [SUB] },
    });
  });

  it("moves the next delivery to a chosen date", async () => {
    const calls = stubUpstream();
    expect(
      (await act({ subscriptionId: SUB, action: "reschedule", date: "2026-11-20" }))
        .status,
    ).toBe(200);
    expect(writes(calls)[0]).toMatchObject({
      url: `https://api.rechargeapps.com/subscriptions/${SUB}/set_next_charge_date`,
      body: { date: "2026-11-20" },
    });
  });

  it("pauses by moving the next delivery out whole months", async () => {
    const calls = stubUpstream();
    expect(
      (
        await act({
          subscriptionId: SUB,
          action: "pause",
          expectedDate: "2026-11-05",
          months: 2,
        })
      ).status,
    ).toBe(200);
    expect(writes(calls)[0]?.body).toEqual({ date: "2027-01-05" });
  });

  it("changes the quantity, up to the cart's limit of 6", async () => {
    const calls = stubUpstream();
    expect(
      (await act({ subscriptionId: SUB, action: "quantity", quantity: 3 })).status,
    ).toBe(200);
    expect(writes(calls)[0]).toMatchObject({ method: "PUT", body: { quantity: 3 } });
    expect(
      (await act({ subscriptionId: SUB, action: "quantity", quantity: 7 })).status,
    ).toBe(400);
  });

  it("changes frequency only to one the product's plans offer", async () => {
    let calls = stubUpstream();
    expect(
      (
        await act({
          subscriptionId: SUB,
          action: "frequency",
          frequency: 60,
          unit: "day",
        })
      ).status,
    ).toBe(200);
    expect(writes(calls)[0]?.body).toEqual({
      order_interval_frequency: 60,
      charge_interval_frequency: 60,
      order_interval_unit: "day",
    });
    calls = stubUpstream();
    expect(
      (
        await act({
          subscriptionId: SUB,
          action: "frequency",
          frequency: 45,
          unit: "day",
        })
      ).status,
    ).toBe(400);
    expect(writes(calls)).toEqual([]);
  });

  it("won't change the frequency of a prepaid subscription", async () => {
    const calls = stubUpstream({
      sub: subscription({ order_interval_frequency: 30, charge_interval_frequency: 90 }),
    });
    expect(
      (
        await act({
          subscriptionId: SUB,
          action: "frequency",
          frequency: 60,
          unit: "day",
        })
      ).status,
    ).toBe(409);
    expect(writes(calls)).toEqual([]);
  });

  it("cancels with one of the portal's reasons and an optional comment", async () => {
    const calls = stubUpstream();
    const result = await act({
      subscriptionId: SUB,
      action: "cancel",
      reason: "too-much-product",
      comment: "  Stocked up  ",
    });
    expect(result.status).toBe(200);
    expect(writes(calls)[0]).toMatchObject({
      url: `https://api.rechargeapps.com/subscriptions/${SUB}/cancel`,
      body: {
        cancellation_reason: "too-much-product",
        cancellation_reason_comments: "Stocked up",
      },
    });
  });

  it("reactivates only a cancelled subscription", async () => {
    let calls = stubUpstream({ sub: subscription({ status: "cancelled" }) });
    expect((await act({ subscriptionId: SUB, action: "reactivate" })).status).toBe(200);
    expect(writes(calls)[0]?.url).toBe(
      `https://api.rechargeapps.com/subscriptions/${SUB}/activate`,
    );
    calls = stubUpstream();
    expect((await act({ subscriptionId: SUB, action: "reactivate" })).status).toBe(409);
    expect(writes(calls)).toEqual([]);
  });

  it("changes nothing on a cancelled subscription", async () => {
    const calls = stubUpstream({ sub: subscription({ status: "cancelled" }) });
    expect(
      (
        await act({
          subscriptionId: SUB,
          action: "pause",
          expectedDate: "2026-11-05",
          months: 1,
        })
      ).status,
    ).toBe(409);
    expect(writes(calls)).toEqual([]);
  });

  it("reports Recharge refusing a change", async () => {
    stubUpstream({ writeFails: true });
    expect(await act({ subscriptionId: SUB, action: "quantity", quantity: 2 })).toEqual({
      status: 502,
      body: { ok: false, reason: "unavailable" },
    });
  });
});

describe("when something upstream fails or refuses", () => {
  const status = async (
    body: unknown,
    options: Parameters<typeof stubUpstream>[0] = {},
  ) => {
    const calls = stubUpstream(options);
    const result = await act(body);
    return {
      status: result.status,
      reason: (result.body as { reason?: string }).reason,
      calls,
    };
  };
  const skip = { subscriptionId: SUB, action: "skip", expectedDate: "2026-11-05" };

  it("answers not-configured without Recharge's token, before asking anyone", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await actOnSubscription(
      { ...env, RECHARGE_ADMIN_TOKEN: "" },
      request(),
      JSON.stringify(skip),
      NOW,
    );
    expect(result.status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a date it would never allow, before asking anyone", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const result = await act({
      subscriptionId: SUB,
      action: "reschedule",
      date: "2020-01-01",
    });
    expect(result.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says unavailable when Shopify can't check the sign-in", async () => {
    expect(
      (await status(skip, { customer: new Response("", { status: 503 }) })).status,
    ).toBe(502);
  });

  it("says not-found for a customer Recharge has never seen", async () => {
    expect(await status(skip, { customers: [] })).toMatchObject({ status: 404 });
  });

  it("says unavailable when Recharge can't be read, and changes nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const part of ["/customers?", "/subscriptions/", "/charges?"]) {
      const { status: code, calls } = await status(skip, { failReads: [part] });
      expect(code).toBe(502);
      expect(writes(calls)).toEqual([]);
    }
    const unskip = { subscriptionId: SUB, action: "unskip", chargeId: 555 };
    expect((await status(unskip, { failReads: ["/charges/"] })).status).toBe(502);
    expect((await status(unskip, { charge: "missing" })).status).toBe(404);
    const frequency = {
      subscriptionId: SUB,
      action: "frequency",
      frequency: 60,
      unit: "day",
    };
    expect((await status(frequency, { failReads: ["/plans?"] })).status).toBe(502);
  });

  it("won't skip when no queued charge has this subscription", async () => {
    expect(
      (await status(skip, { charges: [{ id: 9, line_items: [] }, {}] })).status,
    ).toBe(409);
  });

  it("won't skip, move, change or pause a subscription that isn't active", async () => {
    const paused = { sub: subscription({ status: "paused" }) };
    for (const body of [
      skip,
      { subscriptionId: SUB, action: "reschedule", date: "2026-11-20" },
      { subscriptionId: SUB, action: "quantity", quantity: 2 },
      { subscriptionId: SUB, action: "frequency", frequency: 60, unit: "day" },
    ]) {
      expect((await status(body, paused)).status).toBe(409);
    }
  });

  it("won't change the frequency of a subscription with no product", async () => {
    const result = await status(
      { subscriptionId: SUB, action: "frequency", frequency: 60, unit: "day" },
      { sub: subscription({ external_product_id: null }) },
    );
    expect(result.status).toBe(409);
  });

  it("refuses a pause when Recharge has no next date", async () => {
    const { calls } = await status(
      { subscriptionId: SUB, action: "pause", expectedDate: "2026-11-05", months: 1 },
      { sub: subscription({ next_charge_scheduled_at: null }) },
    );
    expect(writes(calls)).toEqual([]);
  });

  it("never advances a retry to a different delivery", async () => {
    for (const body of [skip, { ...skip, action: "pause", months: 1 }]) {
      const result = await status(body, {
        sub: subscription({ next_charge_scheduled_at: "2026-12-05" }),
      });
      expect(result.status).toBe(409);
      expect(writes(result.calls)).toEqual([]);
    }
    const stale = await status(skip, {
      charges: [
        { id: 556, scheduled_at: "2026-12-05", line_items: [{ purchase_item_id: SUB }] },
      ],
    });
    expect(stale.status).toBe(409);
    expect(writes(stale.calls)).toEqual([]);
    expect(
      parseAction(JSON.stringify({ subscriptionId: SUB, action: "skip" })),
    ).toBeNull();
  });

  it("reports Recharge refusing each kind of change", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [body, options] of [
      [skip, {}],
      [{ subscriptionId: SUB, action: "unskip", chargeId: 555 }, {}],
      [{ subscriptionId: SUB, action: "reschedule", date: "2026-11-20" }, {}],
      [{ subscriptionId: SUB, action: "frequency", frequency: 60, unit: "day" }, {}],
      [{ subscriptionId: SUB, action: "cancel", reason: "too-much-product" }, {}],
      [
        { subscriptionId: SUB, action: "reactivate" },
        { sub: subscription({ status: "cancelled" }) },
      ],
    ] as const) {
      expect((await status(body, { ...options, writeFails: true })).status).toBe(502);
    }
  });
});

describe("the rules", () => {
  it("accepts only real dates from tomorrow to a year ahead", () => {
    expect(isAllowedDate("2026-10-21", NOW)).toBe(true);
    expect(isAllowedDate("2027-10-20", NOW)).toBe(true);
    expect(isAllowedDate("2026-10-20", NOW)).toBe(false);
    expect(isAllowedDate("2027-10-21", NOW)).toBe(false);
    expect(isAllowedDate("2026-02-30", NOW)).toBe(false);
    expect(isAllowedDate("20/11/2026", NOW)).toBe(false);
  });

  it("adds months without spilling into the next month", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-11-05", 3)).toBe("2027-02-05");
  });

  it("takes nothing but the known fields, in range", () => {
    expect(parseAction("[]")).toBeNull();
    expect(parseAction("not json")).toBeNull();
    expect(
      parseAction(
        JSON.stringify({
          subscriptionId: "1",
          action: "skip",
          expectedDate: "2026-11-05",
        }),
      ),
    ).toBeNull();
    expect(
      parseAction(
        JSON.stringify({
          subscriptionId: 1,
          action: "pause",
          expectedDate: "2026-11-05",
          months: 4,
        }),
      ),
    ).toBeNull();
    expect(
      parseAction(
        JSON.stringify({ subscriptionId: 1, action: "cancel", reason: "because" }),
      ),
    ).toBeNull();
    expect(
      parseAction(
        JSON.stringify({
          subscriptionId: 1,
          action: "cancel",
          reason: "other",
          comment: "x".repeat(301),
        }),
      ),
    ).toBeNull();
    expect(
      parseAction(
        JSON.stringify({
          subscriptionId: 1,
          action: "skip",
          expectedDate: "2026-11-05",
          customer_id: 999,
        }),
      ),
    ).toEqual({
      subscriptionId: 1,
      action: { action: "skip", expectedDate: "2026-11-05" },
    });
  });
});

describe("editing a daily pack's blend", () => {
  const blendEnv: ActionsEnv = {
    ...env,
    SHOPIFY_STORE_DOMAIN: "shop.myshopify.com",
    SHOPIFY_STOREFRONT_TOKEN: "public-storefront-token",
  };
  const pack = subscription({
    properties: [
      { name: "_blend", value: "d3,k2,mg" },
      { name: "Blend", value: "Vitamin D3 + Vitamin K2 + Magnesium" },
      { name: "_routine", value: "r1" },
    ],
  });
  const actBlend = (body: unknown, actEnv: ActionsEnv = blendEnv) =>
    actOnSubscription(actEnv, request(), JSON.stringify(body), NOW);

  it("swaps an ingredient, keeping the size, the order and every other property", async () => {
    const calls = stubUpstream({ sub: pack });
    const result = await actBlend({
      subscriptionId: SUB,
      action: "blend",
      codes: ["zn", "d3", "mg"],
    });
    expect(result.status).toBe(200);
    expect(writes(calls)[0]).toMatchObject({
      method: "PUT",
      body: {
        properties: [
          { name: "_routine", value: "r1" },
          { name: "_blend", value: "d3,mg,zn" },
          { name: "Blend", value: "Vitamin D3 + Magnesium + Zinc" },
        ],
      },
    });
  });

  it("refuses a different size, an unknown code, or a subscription that isn't a pack", async () => {
    stubUpstream({ sub: pack });
    expect(
      (await actBlend({ subscriptionId: SUB, action: "blend", codes: ["d3", "mg"] }))
        .status,
    ).toBe(409);
    expect(
      (
        await actBlend({
          subscriptionId: SUB,
          action: "blend",
          codes: ["d3", "mg", "xx"],
        })
      ).status,
    ).toBe(400);
    const calls = stubUpstream();
    expect(
      (
        await actBlend({
          subscriptionId: SUB,
          action: "blend",
          codes: ["d3", "mg", "zn"],
        })
      ).status,
    ).toBe(409);
    expect(writes(calls)).toHaveLength(0);
  });

  it("won't edit a stored blend with a malformed code", async () => {
    const calls = stubUpstream({
      sub: subscription({ properties: [{ name: "_blend", value: "d3,k2,vit-c" }] }),
    });
    expect(
      (await actBlend({ subscriptionId: SUB, action: "blend", codes: ["d3", "mg"] }))
        .status,
    ).toBe(409);
    expect(writes(calls)).toHaveLength(0);
  });

  it("rejects malformed codes before asking anyone", async () => {
    const calls = stubUpstream({ sub: pack });
    expect(
      (
        await actBlend({
          subscriptionId: SUB,
          action: "blend",
          codes: ["d3", "d3", "mg"],
        })
      ).status,
    ).toBe(400);
    expect(
      (await actBlend({ subscriptionId: SUB, action: "blend", codes: "d3,mg" })).status,
    ).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("answers not-configured without the Storefront token", async () => {
    stubUpstream({ sub: pack });
    const result = await actBlend(
      { subscriptionId: SUB, action: "blend", codes: ["zn", "d3", "mg"] },
      env,
    );
    expect(result).toMatchObject({ status: 503, body: { reason: "not-configured" } });
  });
});

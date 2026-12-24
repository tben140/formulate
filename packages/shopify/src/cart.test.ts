import { describe, expect, it, vi } from "vitest";

import {
  createCartClient,
  isCartGone,
  isCartId,
  stockNotice,
  withAttribute,
} from "./cart";
import { describeForShopper } from "./errors";
import {
  CartAttributesUpdateMutation,
  CartCreateMutation,
  CartLinesAddMutation,
  CartLinesRemoveMutation,
} from "./queries";

import type { StorefrontError } from "./errors";

/**
 * The behaviour `isCartId` guards is invisible at runtime — a truncated id
 * returns 200 with a valid-looking cart and no error — so the guard itself is
 * the only thing that can fail loudly. It needs to be right.
 *
 * Behaviour measured against the live store on 2026-08-05:
 * a missing OR wrong key nulls `buyerIdentity.email` while everything else
 * returns normally.
 */

const TOKEN = "hWNFJdtNYMY5SR85qnjLSobr";
const KEY = "15dc779d89b2b104786f1e37e5046250";
const COMPLETE = `gid://shopify/Cart/${TOKEN}?key=${KEY}`;

describe("isCartId", () => {
  it("accepts a complete id as Shopify issues it", () => {
    expect(isCartId(COMPLETE)).toBe(true);
  });

  it("rejects an id whose key has been stripped", () => {
    // The exact failure this exists for: somebody 'tidied away' the query
    // string, and checkout email prefill quietly stopped working.
    expect(isCartId(`gid://shopify/Cart/${TOKEN}`)).toBe(false);
  });

  it("rejects a bare token with no gid prefix", () => {
    expect(isCartId(TOKEN)).toBe(false);
  });

  it("rejects an empty string", () => {
    // What an unset cookie or an empty keychain entry reads back as.
    expect(isCartId("")).toBe(false);
  });

  it("rejects a gid for a different resource", () => {
    expect(isCartId(`gid://shopify/Order/1001?key=${KEY}`)).toBe(false);
  });

  it("rejects a cart id carrying some other query parameter", () => {
    expect(isCartId(`gid://shopify/Cart/${TOKEN}?foo=bar`)).toBe(false);
  });
});

describe("create — buyerIdentity.email", () => {
  /**
   * ⚠️ These pin an *attribution* property, not a functional one. A cart
   * created without an email works perfectly: same lines, same totals, same
   * checkout. What it cannot do is let Shopify record an abandoned checkout
   * anyone can be emailed about — so a regression here would be invisible
   * everywhere except a lifecycle flow quietly reaching nobody.
   */
  const request = (data: unknown) =>
    vi.fn(() => Promise.resolve({ ok: true as const, data }));

  const payload = {
    cartCreate: { cart: { id: "gid://shopify/Cart/x?key=y" }, userErrors: [] },
  };

  it("sends the email when one is known", async () => {
    const req = request(payload);
    await createCartClient({ request: req } as never).create({
      lines: [],
      email: "ben@example-domain.co.uk",
    });

    const [, vars] = req.mock.calls[0] as unknown as [
      unknown,
      { input: { buyerIdentity: Record<string, unknown> } },
    ];
    expect(vars.input.buyerIdentity.email).toBe("ben@example-domain.co.uk");
  });

  it("omits the field entirely when the shopper is anonymous", async () => {
    // Not `email: ""` — Shopify rejects an empty string as an address, which
    // would fail cart creation for every shopper who has not signed up.
    const req = request(payload);
    await createCartClient({ request: req } as never).create({ lines: [] });

    const [, vars] = req.mock.calls[0] as unknown as [
      unknown,
      { input: { buyerIdentity: Record<string, unknown> } },
    ];
    expect(vars.input.buyerIdentity).not.toHaveProperty("email");
  });

  it("still sets the country code, which is not optional in practice", async () => {
    // Regression guard: adding email must not displace the country, or checkout
    // silently defaults to the United States on a GBP store.
    const req = request(payload);
    await createCartClient({ request: req } as never).create({ email: "a@b.co" });

    const [, vars] = req.mock.calls[0] as unknown as [
      unknown,
      { input: { buyerIdentity: Record<string, unknown> } },
    ];
    expect(vars.input.buyerIdentity.countryCode).toBe("GB");
  });

  it("attaches a signed-in buyer's access token, and omits it otherwise", async () => {
    // addLinesOrCreate reads the new cart's lines back.
    const payload = {
      cartCreate: {
        cart: { id: "gid://shopify/Cart/x?key=y", lines: { nodes: [] } },
        userErrors: [],
      },
    };
    const signedIn = request(payload);
    await createCartClient({ request: signedIn } as never).addLinesOrCreate({
      cartId: null,
      lines: [],
      customerAccessToken: () => Promise.resolve("shcat_test"),
    });
    const anonymous = request(payload);
    await createCartClient({ request: anonymous } as never).addLinesOrCreate({
      cartId: null,
      lines: [],
      customerAccessToken: () => Promise.resolve(null),
    });

    const identity = (req: ReturnType<typeof request>) =>
      (
        req.mock.calls[0] as unknown as [
          unknown,
          { input: { buyerIdentity: Record<string, unknown> } },
        ]
      )[1].input.buyerIdentity;
    expect(identity(signedIn).customerAccessToken).toBe("shcat_test");
    expect(identity(anonymous)).not.toHaveProperty("customerAccessToken");
  });
});

/**
 * Payloads captured from the live store on 2026-09-26, not written from the
 * docs. A made-up id, a stripped key, a wrong key and a cart completed at
 * checkout (test order #KVEHUQPIJ) all answered `cartLinesAdd` identically.
 */
const CART_GONE: StorefrontError = {
  kind: "userError",
  errors: [
    { code: "INVALID", field: ["cartId"], message: "The specified cart does not exist." },
  ],
};

/** Same code, different field: the line is bad, the cart is fine. */
const BAD_MERCHANDISE: StorefrontError = {
  kind: "userError",
  errors: [
    {
      code: "INVALID",
      field: ["lines", "0", "merchandiseId"],
      message: "The merchandise with id gid://shopify/ProductVariant/1 does not exist.",
    },
  ],
};

describe("isCartGone", () => {
  it("recognises the cart-does-not-exist error Shopify returns", () => {
    expect(isCartGone(CART_GONE)).toBe(true);
  });

  it("does not mistake a bad line for a dead cart", () => {
    // Both use code INVALID. Matching on the code alone would throw away a
    // healthy cart whenever one product in it was unavailable.
    expect(isCartGone(BAD_MERCHANDISE)).toBe(false);
  });

  it.each<StorefrontError>([
    { kind: "network", message: "fetch failed", cause: new Error("ECONNRESET") },
    { kind: "http", status: 503, message: "Service Unavailable" },
    { kind: "graphql", errors: [{ message: "Throttled" }] },
    { kind: "config", message: "Missing Storefront credentials." },
  ])("treats a $kind failure as transient, not as a dead cart", (error) => {
    expect(isCartGone(error)).toBe(false);
  });
});

describe("addLinesOrCreate", () => {
  const STORED = `gid://shopify/Cart/${TOKEN}?key=${KEY}`;
  const FRESH = "gid://shopify/Cart/fresh?key=new";
  const LINES = [{ merchandiseId: "gid://shopify/ProductVariant/42", quantity: 1 }];

  const ok = (data: unknown) => Promise.resolve({ ok: true as const, data });
  const added = ok({
    cartLinesAdd: {
      cart: { id: STORED, attributes: [], lines: { nodes: [] } },
      userErrors: [],
    },
  });
  const created = ok({
    cartCreate: { cart: { id: FRESH, lines: { nodes: [] } }, userErrors: [] },
  });
  const addFails = (error: StorefrontError) =>
    error.kind === "userError"
      ? ok({
          cartLinesAdd: {
            cart: { id: STORED, lines: { nodes: [] } },
            userErrors: error.errors,
          },
        })
      : Promise.resolve({ ok: false as const, error });

  /** Routes by document, so each test states what add and create answer. */
  const client = (
    onAdd: () => Promise<unknown>,
    onCreate: () => Promise<unknown> = () => created,
  ) => {
    const request = vi.fn((document: unknown, vars?: { attributes?: unknown }) =>
      document === CartLinesAddMutation
        ? onAdd()
        : document === CartCreateMutation
          ? onCreate()
          : document === CartAttributesUpdateMutation
            ? ok({
                cartAttributesUpdate: {
                  cart: {
                    id: STORED,
                    attributes: vars?.attributes,
                    lines: { nodes: [] },
                  },
                  userErrors: [],
                },
              })
            : Promise.reject(new Error("unexpected document")),
    );
    return { request, cart: createCartClient({ request } as never) };
  };

  const calls = (request: ReturnType<typeof vi.fn>) =>
    request.mock.calls.map(([document]) =>
      document === CartLinesAddMutation
        ? "add"
        : document === CartAttributesUpdateMutation
          ? "attributes"
          : "create",
    );

  it("adds to the stored cart and leaves it in place", async () => {
    const { request, cart } = client(() => added);
    const email = vi.fn(() => Promise.resolve("buyer@example-domain.co.uk"));

    const outcome = await cart.addLinesOrCreate({ cartId: STORED, lines: LINES, email });

    expect(outcome.result).toMatchObject({ ok: true, data: { id: STORED } });
    expect(outcome.storedCartGone).toBe(false);
    expect(calls(request)).toEqual(["add"]);
    // Only a new cart needs the address; mobile resolves it through the SDK.
    expect(email).not.toHaveBeenCalled();
  });

  it("puts attributes on a new cart", async () => {
    // How a purchase is credited to the visit that led to it: checkout reads
    // the attributes.
    const attributes = [{ key: "_surface", value: "app" }];
    const fresh = client(() => added);
    await fresh.cart.addLinesOrCreate({ cartId: null, lines: LINES, attributes });
    const [, vars] = fresh.request.mock.calls[0] as unknown as [
      unknown,
      { input: { attributes?: unknown } },
    ];
    expect(vars.input.attributes).toEqual(attributes);
  });

  it("adds missing attributes to an existing cart, keeping its others", async () => {
    // A cart made before consent has no analytics id; the order must still
    // carry one once the shopper consents.
    const existing = client(() =>
      ok({
        cartLinesAdd: {
          cart: {
            id: STORED,
            attributes: [{ key: "_surface", value: "web" }],
            lines: { nodes: [] },
          },
          userErrors: [],
        },
      }),
    );
    const outcome = await existing.cart.addLinesOrCreate({
      cartId: STORED,
      lines: LINES,
      attributes: [{ key: "_posthog_id", value: "visitor-1" }],
    });
    expect(calls(existing.request)).toEqual(["add", "attributes"]);
    expect(outcome.result).toMatchObject({
      ok: true,
      data: {
        attributes: [
          { key: "_surface", value: "web" },
          { key: "_posthog_id", value: "visitor-1" },
        ],
      },
    });
  });

  it("leaves an existing cart's attributes alone when they already match", async () => {
    const existing = client(() =>
      ok({
        cartLinesAdd: {
          cart: {
            id: STORED,
            attributes: [{ key: "_surface", value: "app" }],
            lines: { nodes: [] },
          },
          userErrors: [],
        },
      }),
    );
    await existing.cart.addLinesOrCreate({
      cartId: STORED,
      lines: LINES,
      attributes: [{ key: "_surface", value: "app" }],
    });
    expect(calls(existing.request)).toEqual(["add"]);
  });

  it("takes the analytics id off an existing cart without consent, keeping its others", async () => {
    // A refusal after consenting: the order webhook would otherwise still send
    // the purchase (SHO-88).
    const existing = client(() =>
      ok({
        cartLinesAdd: {
          cart: {
            id: STORED,
            attributes: [
              { key: "_posthog_id", value: "visitor-1" },
              { key: "_surface", value: "web" },
              { key: "gift_note", value: "Happy birthday" },
            ],
            lines: { nodes: [] },
          },
          userErrors: [],
        },
      }),
    );
    const outcome = await existing.cart.addLinesOrCreate({
      cartId: STORED,
      lines: LINES,
      removeAttributes: ["_posthog_id", "_surface"],
    });
    expect(calls(existing.request)).toEqual(["add", "attributes"]);
    expect(outcome.result).toMatchObject({
      ok: true,
      data: { attributes: [{ key: "gift_note", value: "Happy birthday" }] },
    });
  });

  it("keeps the add but reports it when the analytics id can't come off", async () => {
    const request = vi.fn((document: unknown) =>
      document === CartLinesAddMutation
        ? ok({
            cartLinesAdd: {
              cart: {
                id: STORED,
                attributes: [{ key: "_posthog_id", value: "visitor-1" }],
                lines: { nodes: [] },
              },
              userErrors: [],
            },
          })
        : Promise.resolve({
            ok: false as const,
            error: { kind: "network", message: "fetch failed", cause: null },
          }),
    );
    const cart = createCartClient({ request } as never);
    const outcome = await cart.addLinesOrCreate({
      cartId: STORED,
      lines: LINES,
      removeAttributes: ["_posthog_id", "_surface"],
    });
    expect(outcome.result).toMatchObject({ ok: true, data: { id: STORED } });
    expect(outcome.attributesFailed).toBe(true);
  });

  it("makes no extra request when there's nothing to remove", async () => {
    const existing = client(() => added);
    await existing.cart.addLinesOrCreate({
      cartId: STORED,
      lines: LINES,
      removeAttributes: ["_posthog_id", "_surface"],
    });
    expect(calls(existing.request)).toEqual(["add"]);
  });

  it("removeAttributes updates a cart only when a key is present", async () => {
    const withId = {
      id: STORED,
      attributes: [{ key: "_posthog_id", value: "visitor-1" }],
      lines: { nodes: [] },
    };
    const first = client(() => added);
    const stripped = await first.cart.removeAttributes(withId as never, ["_posthog_id"]);
    expect(calls(first.request)).toEqual(["attributes"]);
    expect(stripped).toMatchObject({ ok: true, data: { attributes: [] } });

    const second = client(() => added);
    const unchanged = await second.cart.removeAttributes(
      { ...withId, attributes: [] } as never,
      ["_posthog_id"],
    );
    expect(second.request).not.toHaveBeenCalled();
    expect(unchanged).toMatchObject({ ok: true, data: { id: STORED } });
  });

  it("keeps the stored cart when the network fails", async () => {
    // The bug: this used to clear the id, orphaning everything in the cart.
    const { request, cart } = client(() =>
      addFails({ kind: "network", message: "fetch failed", cause: null }),
    );

    const outcome = await cart.addLinesOrCreate({ cartId: STORED, lines: LINES });

    expect(outcome.result.ok).toBe(false);
    expect(outcome.storedCartGone).toBe(false);
    expect(calls(request)).toEqual(["add"]);
  });

  it("keeps the stored cart when Shopify rejects the line", async () => {
    const { request, cart } = client(() => addFails(BAD_MERCHANDISE));

    const outcome = await cart.addLinesOrCreate({ cartId: STORED, lines: LINES });

    expect(outcome.result).toMatchObject({ ok: false, error: { kind: "userError" } });
    expect(outcome.storedCartGone).toBe(false);
    expect(calls(request)).toEqual(["add"]);
  });

  it("recovers a dead cart into a new one within the same add", async () => {
    // Silent recovery: the shopper's first attempt succeeds, not their second.
    const { request, cart } = client(() => addFails(CART_GONE));
    const email = vi.fn(() => Promise.resolve("buyer@example-domain.co.uk"));

    const outcome = await cart.addLinesOrCreate({ cartId: STORED, lines: LINES, email });

    expect(outcome.result).toMatchObject({ ok: true, data: { id: FRESH } });
    expect(outcome.storedCartGone).toBe(true);
    expect(calls(request)).toEqual(["add", "create"]);

    const [, vars] = request.mock.calls[1] as unknown as [
      unknown,
      { input: { lines: unknown; buyerIdentity: Record<string, unknown> } },
    ];
    expect(vars.input.lines).toEqual(LINES);
    expect(vars.input.buyerIdentity.email).toBe("buyer@example-domain.co.uk");
  });

  it("reports the dead cart even when the replacement cannot be created", async () => {
    // The stored id is useless either way, so the caller must still clear it.
    const { cart } = client(
      () => addFails(CART_GONE),
      () =>
        Promise.resolve({
          ok: false as const,
          error: { kind: "network", message: "fetch failed", cause: null },
        }),
    );

    const outcome = await cart.addLinesOrCreate({ cartId: STORED, lines: LINES });

    expect(outcome.result.ok).toBe(false);
    expect(outcome.storedCartGone).toBe(true);
  });

  it("creates a cart when there is none yet", async () => {
    const { request, cart } = client(() => added);

    const outcome = await cart.addLinesOrCreate({ cartId: null, lines: LINES });

    expect(outcome.result).toMatchObject({ ok: true, data: { id: FRESH } });
    expect(outcome.storedCartGone).toBe(false);
    expect(calls(request)).toEqual(["create"]);
  });
});

/**
 * Stock outcomes, from payloads captured on the live store on 2026-09-26
 * (SHO-131) once real stock levels were set.
 *
 * A sold-out or short add is NOT a userError. It "succeeds" with a warning
 * whose `target` is the affected cart line — and warnings describe the whole
 * cart, so a sold-out line added earlier keeps reporting on every later add.
 */
describe("addLinesOrCreate — stock warnings", () => {
  const CART = "gid://shopify/Cart/c1?key=k1";
  const WHEY = "gid://shopify/ProductVariant/52871813366072";
  const MAGNESIUM = "gid://shopify/ProductVariant/52871790756152";
  const MULTI = "gid://shopify/ProductVariant/52871791378744";
  const lineId = (n: string) => `gid://shopify/CartLine/${n}?cart=c1`;

  const cartLine = (id: string, merchandise: string, quantity: number) => ({
    id: lineId(id),
    quantity,
    merchandise: { id: merchandise },
    sellingPlanAllocation: null,
  });

  const payload = (lines: unknown[], warnings: unknown[]) => ({
    cartLinesAdd: {
      cart: { id: CART, lines: { nodes: lines } },
      userErrors: [],
      warnings,
    },
  });

  const soldOutWarning = (id: string) => ({
    code: "MERCHANDISE_OUT_OF_STOCK",
    message: "The product 'Magnesium Glycinate - 200 mg' is already sold out.",
    target: lineId(id),
  });

  const client = (addPayload: unknown) => {
    const request = vi.fn((document: unknown) => {
      if (document === CartLinesAddMutation)
        return Promise.resolve({ ok: true as const, data: addPayload });
      if (document === CartLinesRemoveMutation) {
        return Promise.resolve({
          ok: true as const,
          data: {
            cartLinesRemove: { cart: { id: CART, lines: { nodes: [] } }, userErrors: [] },
          },
        });
      }
      return Promise.reject(new Error("unexpected document"));
    });
    return { request, cart: createCartClient({ request } as never) };
  };

  const removed = (request: ReturnType<typeof vi.fn>) =>
    request.mock.calls
      .filter(([document]) => document === CartLinesRemoveMutation)
      .map(([, vars]) => (vars as { lineIds: string[] }).lineIds);

  it("fails a sold-out add with Shopify's message, and removes the empty line it left", async () => {
    const { request, cart } = client(
      payload(
        [cartLine("mag", MAGNESIUM, 0), cartLine("multi", MULTI, 1)],
        [soldOutWarning("mag")],
      ),
    );

    const outcome = await cart.addLinesOrCreate({
      cartId: CART,
      lines: [{ merchandiseId: MAGNESIUM, quantity: 1 }],
    });

    expect(outcome.result).toMatchObject({
      ok: false,
      error: { kind: "userError", errors: [{ code: "MERCHANDISE_OUT_OF_STOCK" }] },
    });
    expect(outcome.result.ok || describeForShopper(outcome.result.error)).toBe(
      "The product 'Magnesium Glycinate - 200 mg' is already sold out.",
    );
    // Otherwise a "Magnesium Glycinate × 0" line sits in the cart for good,
    // and its warning comes back on every later add.
    expect(removed(request)).toEqual([[lineId("mag")]]);
    expect(outcome.storedCartGone).toBe(false);
  });

  it("succeeds on a short add and says how many are really in the cart", async () => {
    const { request, cart } = client(
      payload(
        [cartLine("whey", WHEY, 3)],
        [
          {
            code: "MERCHANDISE_NOT_ENOUGH_STOCK",
            message: "Only 3 items were added to your cart due to availability.",
            target: lineId("whey"),
          },
        ],
      ),
    );

    const outcome = await cart.addLinesOrCreate({
      cartId: CART,
      lines: [{ merchandiseId: WHEY, quantity: 5 }],
    });

    expect(outcome.result.ok).toBe(true);
    // Not Shopify's wording: asking for one more when all 3 are already in the
    // cart adds nothing, yet Shopify still says "Only 3 items were added".
    expect(outcome.notice).toBe("Only 3 are available, and all 3 are in your cart.");
    expect(removed(request)).toEqual([]);
  });

  it("counts every line for the variant, one-time and subscription, in the notice", async () => {
    // 3 in stock: 2 already in the cart one-time, then 5 asked for on a
    // subscription gets 1. All 3 are in the cart, across two lines.
    const subscriptionLine = {
      ...cartLine("whey-sub", WHEY, 1),
      sellingPlanAllocation: { sellingPlan: { id: "gid://shopify/SellingPlan/1" } },
    };
    const { cart } = client(
      payload(
        [cartLine("whey", WHEY, 2), subscriptionLine],
        [
          {
            code: "MERCHANDISE_NOT_ENOUGH_STOCK",
            message: "Only 1 items were added to your cart due to availability.",
            target: lineId("whey-sub"),
          },
        ],
      ),
    );

    const outcome = await cart.addLinesOrCreate({
      cartId: CART,
      lines: [
        {
          merchandiseId: WHEY,
          quantity: 5,
          sellingPlanId: "gid://shopify/SellingPlan/1",
        },
      ],
    });

    expect(outcome.notice).toBe("Only 3 are available, and all 3 are in your cart.");
  });

  it("says it in the singular when only one is available", () => {
    expect(stockNotice(1)).toBe("Only 1 is available, and it's in your cart.");
    expect(stockNotice(2)).toBe("Only 2 are available, and all 2 are in your cart.");
  });

  it("ignores a warning about a different line left over from an earlier add", async () => {
    const { request, cart } = client(
      payload(
        [cartLine("mag", MAGNESIUM, 0), cartLine("multi", MULTI, 2)],
        [soldOutWarning("mag")],
      ),
    );

    const outcome = await cart.addLinesOrCreate({
      cartId: CART,
      lines: [{ merchandiseId: MULTI, quantity: 1 }],
    });

    expect(outcome.result.ok).toBe(true);
    expect(outcome.notice).toBeUndefined();
    expect(removed(request)).toEqual([]);
  });
});

describe("describeForShopper", () => {
  it("passes a shopper-readable Shopify message through", () => {
    expect(
      describeForShopper({
        kind: "userError",
        errors: [
          {
            code: "MERCHANDISE_OUT_OF_STOCK",
            message: "The product 'X' is already sold out.",
          },
        ],
      }),
    ).toBe("The product 'X' is already sold out.");
  });

  it("never shows a shopper a raw id", () => {
    const message = describeForShopper({
      kind: "userError",
      errors: [
        {
          code: "INVALID",
          message:
            "The merchandise with id gid://shopify/ProductVariant/1 does not exist.",
        },
      ],
    });
    expect(message).not.toContain("gid://");
    expect(message).toBe("That item can't be added to your cart right now.");
  });

  it("tells a shopper to retry on a network failure", () => {
    expect(
      describeForShopper({ kind: "network", message: "fetch failed", cause: null }),
    ).toBe("We couldn't reach the shop. Check your connection and try again.");
  });

  it.each<StorefrontError>([
    { kind: "http", status: 503, message: "Service Unavailable" },
    { kind: "graphql", errors: [{ message: "Field 'x' doesn't exist" }] },
    { kind: "config", message: "Missing Storefront credentials." },
  ])("keeps $kind internals out of shopper-facing text", (error) => {
    expect(describeForShopper(error)).toBe(
      "Something went wrong at our end. Please try again.",
    );
  });
});

describe("visitor consent on every cart request", () => {
  /*
   * A cart request that states no consent gets Shopify's regional default for
   * the server's location, which allows tracking: the checkout URL gains
   * visitor ids even for a shopper who declined. So every request must state
   * the shopper's answer, and an unanswered banner counts as refused.
   */
  const ok = (data: unknown) => vi.fn(() => Promise.resolve({ ok: true as const, data }));
  const consentOf = (req: ReturnType<typeof ok>, call = 0) =>
    (req.mock.calls[call] as unknown as [unknown, { visitorConsent: unknown }])[1]
      .visitorConsent;

  const refused = {
    analytics: false,
    marketing: false,
    preferences: false,
    saleOfData: false,
  };
  const allowed = {
    analytics: true,
    marketing: true,
    preferences: true,
    saleOfData: true,
  };

  it("states refusal when the surface gives no choice", async () => {
    const req = ok({ cart: null });
    await createCartClient({ request: req } as never).get("gid://shopify/Cart/x?key=y");
    expect(consentOf(req)).toEqual(refused);
  });

  it("treats an unanswered banner as refusal", async () => {
    const req = ok({ cart: null });
    await createCartClient({ request: req } as never, {
      trackingChoice: () => "unset",
    }).get("gid://shopify/Cart/x?key=y");
    expect(consentOf(req)).toEqual(refused);
  });

  it("passes an acceptance on, including to the cart query that rebuilds checkoutUrl", async () => {
    const req = ok({ cart: null });
    await createCartClient({ request: req } as never, {
      trackingChoice: async () => "granted" as const,
    }).get("gid://shopify/Cart/x?key=y");
    expect(consentOf(req)).toEqual(allowed);
  });

  it("reads the choice per request, so a change mid-visit applies at once", async () => {
    let choice: "granted" | "denied" = "denied";
    const req = ok({
      cartLinesAdd: {
        cart: { id: "gid://shopify/Cart/x?key=y" },
        userErrors: [],
        warnings: [],
      },
    });
    const client = createCartClient({ request: req } as never, {
      trackingChoice: () => choice,
    });
    await client.addLines("gid://shopify/Cart/x?key=y", []);
    choice = "granted";
    await client.addLines("gid://shopify/Cart/x?key=y", []);
    expect(consentOf(req, 0)).toEqual(refused);
    expect(consentOf(req, 1)).toEqual(allowed);
  });

  it.each([
    [
      "create",
      (c: ReturnType<typeof createCartClient>) => c.create({ lines: [] }),
      "cartCreate",
    ],
    [
      "updateLines",
      (c: ReturnType<typeof createCartClient>) =>
        c.updateLines("gid://shopify/Cart/x?key=y", []),
      "cartLinesUpdate",
    ],
    [
      "removeLines",
      (c: ReturnType<typeof createCartClient>) =>
        c.removeLines("gid://shopify/Cart/x?key=y", []),
      "cartLinesRemove",
    ],
    [
      "setBuyerIdentity",
      (c: ReturnType<typeof createCartClient>) =>
        c.setBuyerIdentity("gid://shopify/Cart/x?key=y", { countryCode: "GB" } as never),
      "cartBuyerIdentityUpdate",
    ],
  ] as const)("states refusal on %s too", async (_name, call, field) => {
    const req = ok({ [field]: { cart: null, userErrors: [] } });
    await call(createCartClient({ request: req } as never));
    expect(consentOf(req)).toEqual(refused);
  });

  it("treats a choice that can't be read as refusal, and still sends the request", async () => {
    const req = ok({ cart: null });
    const result = await createCartClient({ request: req } as never, {
      trackingChoice: () => Promise.reject(new Error("cookies() unavailable")),
    }).get("gid://shopify/Cart/x?key=y");
    expect(result.ok).toBe(true);
    expect(consentOf(req)).toEqual(refused);
  });
});

describe("withAttribute", () => {
  it("sets one attribute and keeps the rest", () => {
    expect(
      withAttribute(
        [
          { key: "_surface", value: "web" },
          { key: "_campaign", value: "summer" },
          { key: "note", value: null },
        ],
        "_campaign",
        "black-friday-2026",
      ),
    ).toEqual([
      { key: "_surface", value: "web" },
      { key: "note", value: "" },
      { key: "_campaign", value: "black-friday-2026" },
    ]);
  });
});

describe("discount codes and the campaign tag", () => {
  const cart = (extra: Record<string, unknown> = {}) => ({
    id: COMPLETE,
    discountCodes: [{ code: "OLD", applicable: true }],
    attributes: [{ key: "_surface", value: "web" }],
    ...extra,
  });
  const mutation = (name: string) => ({ [name]: { cart: cart(), userErrors: [] } });

  it("adds a code to an existing cart's codes, once", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { cart: cart() } })
      .mockResolvedValueOnce({ ok: true, data: mutation("cartDiscountCodesUpdate") });
    await createCartClient({ request } as never).applyDiscountCode(COMPLETE, "BF25");
    const [, vars] = request.mock.calls[1] as unknown as [
      unknown,
      { discountCodes: string[] },
    ];
    expect(vars.discountCodes).toEqual(["OLD", "BF25"]);

    request
      .mockResolvedValueOnce({ ok: true, data: { cart: cart() } })
      .mockResolvedValueOnce({ ok: true, data: mutation("cartDiscountCodesUpdate") });
    await createCartClient({ request } as never).applyDiscountCode(COMPLETE, "OLD");
    const [, again] = request.mock.calls[3] as unknown as [
      unknown,
      { discountCodes: string[] },
    ];
    expect(again.discountCodes).toEqual(["OLD"]);
  });

  it("makes a cart with the code when there's none", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, data: mutation("cartCreate") });
    await createCartClient({ request } as never).applyDiscountCode(null, "BF25");
    expect(request.mock.calls[0]?.[0]).toBe(CartCreateMutation);
  });

  it("tags a cart with the campaign, keeping its other attributes, and only once", async () => {
    const request = vi
      .fn()
      .mockResolvedValue({ ok: true, data: mutation("cartAttributesUpdate") });
    const client = createCartClient({ request } as never);
    await client.tagCampaign(cart() as never, "black-friday-2026");
    const [, vars] = request.mock.calls[0] as unknown as [
      unknown,
      { attributes: { key: string; value: string }[] },
    ];
    expect(vars.attributes).toEqual(
      expect.arrayContaining([
        { key: "_surface", value: "web" },
        expect.objectContaining({ value: "black-friday-2026" }),
      ]),
    );
    const tagged = cart({
      attributes: [{ key: "_campaign", value: "black-friday-2026" }],
    });
    expect(await client.tagCampaign(tagged as never, "black-friday-2026")).toBeNull();
  });
});

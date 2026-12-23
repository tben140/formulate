import { CART_ATTRIBUTE_KEYS } from "@formulate/analytics";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Shopify from "@formulate/shopify";

import { mixedCartFixture as CART } from "@/test/fixtures/cart";
import { createCookieJar, type CookieJar } from "@/test/cookie-jar";

/**
 * The cart Server Actions, against the real cookie code in lib/cart,
 * lib/consent and lib/customer-account. Only the Storefront clients and
 * Next's revalidation are mocked.
 */

afterEach(() => {
  vi.unstubAllEnvs();
});

const mocks = vi.hoisted(() => ({
  jar: null as unknown as CookieJar,
  request: vi.fn(),
  revalidatePath: vi.fn(),
  client: {
    get: vi.fn(),
    addLines: vi.fn(),
    addLinesOrCreate: vi.fn(),
    updateLines: vi.fn(),
    removeLines: vi.fn(),
    removeAttributes: vi.fn(),
    setBuyerIdentity: vi.fn(),
  },
}));

vi.mock("@/lib/storefront", () => ({ storefront: { request: mocks.request } }));
vi.mock("next/headers", () => ({ cookies: async () => mocks.jar }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@formulate/shopify", async (original) => ({
  ...(await original<typeof Shopify>()),
  createCartClient: () => mocks.client,
}));

const { addToCart, forgetCartAnalytics, identifyBuyer, removeCartLine, updateCartLine } =
  await import("./cart");

const CART_ID = CART.id;
const SUBSCRIPTION_VARIANT = "gid://shopify/ProductVariant/1";
const ONE_TIME_VARIANT = "gid://shopify/ProductVariant/2";
const PLAN = "gid://shopify/SellingPlan/1001";
const ANALYTICS_ID = "0b8e6f2c-6a5e-4f7e-9d2b-1c3a4b5c6d7e";
const OFFLINE = { kind: "network", message: "offline", cause: null } as const;
const IDLE = { status: "idle" } as const;

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

/** The options addToCart passed to addLinesOrCreate. */
const addOptions = () => mocks.client.addLinesOrCreate.mock.calls[0]?.[0];

const added = (overrides: Record<string, unknown> = {}) => ({
  result: { ok: true, data: CART },
  storedCartGone: false,
  attributesFailed: false,
  ...overrides,
});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED", "true");
  vi.clearAllMocks();
  mocks.client.addLines.mockReset();
  mocks.request.mockResolvedValue({ ok: true, data: { nodes: [] } });
  mocks.jar = createCookieJar();
  mocks.client.get.mockResolvedValue({ ok: true, data: CART });
  mocks.client.addLinesOrCreate.mockResolvedValue(added());
  mocks.client.removeAttributes.mockResolvedValue({ ok: true, data: CART });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("addToCart", () => {
  it("warns without repeating the primary add when the gift lookup fails", async () => {
    mocks.request.mockResolvedValueOnce({ ok: false, error: OFFLINE });
    const result = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(result.status).toBe("success");
    expect(result.message).toContain("couldn't confirm the gift");
    expect(mocks.client.addLinesOrCreate).toHaveBeenCalledTimes(1);
    expect(mocks.client.addLines).not.toHaveBeenCalled();
  });

  it("ignores a submitted gift until checkout protection is verified", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED", undefined);
    const result = await addToCart(
      IDLE,
      form({ merchandiseId: ONE_TIME_VARIANT, giftId: "gift" }),
    );
    expect(result.status).toBe("success");
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.client.addLines).not.toHaveBeenCalled();
  });
  it.each(["eligible", "charged", "sold out", "mismatch", "offline"])(
    "handles a gift when the offer is %s",
    async (scenario) => {
      const gift = {
        id: "gid://shopify/ProductVariant/3",
        availableForSale: scenario !== "sold out",
        product: { title: "Shaker" },
      };
      const node = { id: ONE_TIME_VARIANT, product: { freeGift: { reference: gift } } };
      mocks.request.mockResolvedValueOnce(
        scenario === "offline"
          ? { ok: false, error: OFFLINE }
          : { ok: true, data: { nodes: [node] } },
      );
      const charged = {
        id: "gift",
        parentRelationship: { parent: { id: "parent" } },
        cost: { totalAmount: { amount: "5.00" } },
      };
      const free = {
        id: "gift",
        quantity: 1,
        merchandise: { id: gift.id },
        parentRelationship: { parent: { id: "gid://shopify/CartLine/2" } },
        cost: { totalAmount: { amount: "0.00" } },
      };
      mocks.client.addLines.mockResolvedValueOnce({
        ok: true,
        data:
          scenario === "charged"
            ? { ...CART, lines: { nodes: [...CART.lines.nodes, charged] } }
            : { ...CART, lines: { nodes: [...CART.lines.nodes, free] } },
      });
      mocks.client.removeLines.mockResolvedValue({ ok: true, data: CART });
      const data = form({ merchandiseId: ONE_TIME_VARIANT });
      if (scenario === "mismatch") data.set("giftId", SUBSCRIPTION_VARIANT);
      const result = await addToCart(IDLE, data);
      expect(result.status).toBe("success");
      if (scenario === "charged") {
        expect(mocks.client.removeLines).toHaveBeenCalledWith(CART_ID, ["gift"]);
        expect(result.cart).toEqual(CART);
        expect(result.message).toContain("couldn't add your free gift");
      } else if (scenario === "eligible") {
        expect(result.message).toBeUndefined();
        expect(result.giftMissing).toBeUndefined();
        expect(mocks.client.addLines).toHaveBeenCalledWith(CART_ID, [
          {
            merchandiseId: gift.id,
            quantity: 1,
            parent: { lineId: "gid://shopify/CartLine/2" },
          },
        ]);
      } else expect(mocks.client.addLines).not.toHaveBeenCalled();
    },
  );

  it("checks the saved cart after a gift timeout without repeating the add", async () => {
    const gift = { id: "gift", availableForSale: true, product: { title: "Shaker" } };
    mocks.request.mockResolvedValueOnce({
      ok: true,
      data: {
        nodes: [{ id: ONE_TIME_VARIANT, product: { freeGift: { reference: gift } } }],
      },
    });
    mocks.client.addLines.mockResolvedValueOnce({ ok: false, error: OFFLINE });
    mocks.client.get.mockResolvedValue({
      ok: true,
      data: {
        ...CART,
        lines: {
          nodes: [
            ...CART.lines.nodes,
            {
              id: "gift-line",
              parentRelationship: { parent: { id: "parent" } },
              cost: { totalAmount: { amount: "5.00" } },
            },
          ],
        },
      },
    });
    mocks.client.removeLines.mockResolvedValueOnce({ ok: true, data: CART });
    const result = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(mocks.client.addLines).toHaveBeenCalledTimes(1);
    expect(mocks.client.removeLines).toHaveBeenCalledWith(CART_ID, ["gift-line"]);
    expect(result.cart).toEqual(CART);
  });

  it.each([
    [true, false],
    [false, false],
    [true, true],
  ])(
    "keeps gift uncertainty visible (readable %s, stock warning %s)",
    async (readable, short) => {
      if (short)
        mocks.client.addLinesOrCreate.mockResolvedValueOnce(
          added({ notice: "Stock limited." }),
        );
      const gift = { id: "gift", availableForSale: true, product: { title: "Shaker" } };
      mocks.request.mockResolvedValueOnce({
        ok: true,
        data: {
          nodes: [{ id: ONE_TIME_VARIANT, product: { freeGift: { reference: gift } } }],
        },
      });
      mocks.client.addLines.mockResolvedValueOnce({ ok: false, error: OFFLINE });
      mocks.client.get.mockResolvedValue(
        readable ? { ok: true, data: CART } : { ok: false, error: OFFLINE },
      );
      const result = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
      expect(result.status).toBe("success");
      expect(result.message).toContain(short ? "Stock limited." : "Product added");
      expect(result.message).toContain("couldn't confirm the gift");
      expect(result.cart).toEqual(readable ? CART : undefined);
      expect(result.addedQuantity).toBe(short ? 0 : 1);
    },
  );

  it("says so when Shopify refuses the gift, and keeps the add", async () => {
    const gift = { id: "gift", availableForSale: true, product: { title: "Shaker" } };
    mocks.request.mockResolvedValueOnce({
      ok: true,
      data: {
        nodes: [{ id: ONE_TIME_VARIANT, product: { freeGift: { reference: gift } } }],
      },
    });
    mocks.client.addLines.mockResolvedValueOnce({
      ok: false,
      error: { kind: "userError", errors: [] },
    });
    const result = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(result).toMatchObject({
      status: "success",
      cart: CART,
      giftMissing: true,
      message: "Product added. We couldn't add your free gift.",
    });
  });

  it("warns when a charged gift can't be taken back out", async () => {
    const gift = { id: "gift", availableForSale: true, product: { title: "Shaker" } };
    const charged = {
      id: "gift-line",
      quantity: 1,
      merchandise: { id: "gift" },
      parentRelationship: { parent: { id: "gid://shopify/CartLine/2" } },
      cost: { totalAmount: { amount: "5.00" } },
    };
    const withCharge = { ...CART, lines: { nodes: [...CART.lines.nodes, charged] } };
    mocks.request.mockResolvedValueOnce({
      ok: true,
      data: {
        nodes: [{ id: ONE_TIME_VARIANT, product: { freeGift: { reference: gift } } }],
      },
    });
    mocks.client.addLines.mockResolvedValueOnce({ ok: true, data: withCharge });
    mocks.client.get.mockResolvedValue({ ok: true, data: withCharge });
    mocks.client.removeLines.mockResolvedValue({ ok: false, error: OFFLINE });
    const result = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(result).toMatchObject({ status: "success", giftMissing: true });
    expect(result.message).toContain("couldn't confirm the gift");
  });

  it("⚠️ doesn't call a gift refused when the product is past the cart's first 100 lines", async () => {
    const gift = { id: "gift", availableForSale: true, product: { title: "Shaker" } };
    const other = { ...CART.lines.nodes[0]!, merchandise: { id: "other" } };
    mocks.client.addLinesOrCreate.mockResolvedValueOnce(
      added({
        result: {
          ok: true,
          data: { ...CART, lines: { nodes: Array.from({ length: 100 }, () => other) } },
        },
      }),
    );
    mocks.request.mockResolvedValueOnce({
      ok: true,
      data: {
        nodes: [{ id: ONE_TIME_VARIANT, product: { freeGift: { reference: gift } } }],
      },
    });
    mocks.client.get.mockResolvedValue({ ok: true, data: CART });
    const result = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(result.message).toContain("couldn't confirm the gift");
    expect(mocks.client.addLines).not.toHaveBeenCalled();
  });

  it("asks for an option when no variant was sent", async () => {
    expect(await addToCart(IDLE, form({}))).toEqual({
      status: "error",
      message: "Choose an option before adding to the cart.",
    });
    expect(mocks.client.addLinesOrCreate).not.toHaveBeenCalled();
  });

  it("creates the cart on first use, keeps its id and names the line it added", async () => {
    const state = await addToCart(
      IDLE,
      form({ merchandiseId: SUBSCRIPTION_VARIANT, sellingPlanId: PLAN, quantity: "1" }),
    );

    expect(addOptions()).toMatchObject({
      cartId: null,
      lines: [{ merchandiseId: SUBSCRIPTION_VARIANT, quantity: 1, sellingPlanId: PLAN }],
    });
    expect(mocks.jar.values.get("formulate_cart")).toBe(CART_ID);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(state).toMatchObject({
      status: "success",
      cart: CART,
      addedLineId: "gid://shopify/CartLine/1",
      addedQuantity: 1,
    });
    expect(state.message).toBeUndefined();
  });

  it("adds a one-time line without a plan, and a nonsense quantity as 1", async () => {
    const state = await addToCart(
      IDLE,
      form({ merchandiseId: ONE_TIME_VARIANT, sellingPlanId: "", quantity: "-3" }),
    );

    expect(addOptions().lines).toEqual([
      { merchandiseId: ONE_TIME_VARIANT, quantity: 1 },
    ]);
    expect(state.addedLineId).toBe("gid://shopify/CartLine/2");
  });

  it("adds to the stored cart", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });

    await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));

    expect(mocks.client.get).toHaveBeenCalledWith(CART_ID);
    expect(addOptions().cartId).toBe(CART_ID);
  });

  it("stops, keeping the cart, when the stored cart can't be read", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.get.mockResolvedValue({ ok: false, error: OFFLINE });

    const state = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));

    expect(state).toEqual({
      status: "error",
      message: "We couldn't reach the shop. Check your connection and try again.",
    });
    expect(mocks.client.addLinesOrCreate).not.toHaveBeenCalled();
    expect(mocks.jar.values.get("formulate_cart")).toBe(CART_ID);
  });

  it("tags a new cart for analytics only with consent and a real id", async () => {
    mocks.jar = createCookieJar({ formulate_tracking_consent: "granted" });
    await addToCart(
      IDLE,
      form({ merchandiseId: ONE_TIME_VARIANT, analyticsId: ANALYTICS_ID }),
    );
    expect(addOptions().attributes).toEqual([
      { key: expect.any(String), value: ANALYTICS_ID },
      { key: expect.any(String), value: "web" },
    ]);
    expect(addOptions().removeAttributes).toBeUndefined();

    for (const [consent, analyticsId] of [
      ["denied", ANALYTICS_ID],
      ["granted", "not-a-uuid"],
    ] as const) {
      vi.clearAllMocks();
      mocks.client.addLines.mockReset();
      mocks.request.mockResolvedValue({ ok: true, data: { nodes: [] } });
      mocks.jar = createCookieJar({ formulate_tracking_consent: consent });
      await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT, analyticsId }));
      expect(addOptions().attributes).toBeUndefined();
      expect(addOptions().removeAttributes).toEqual(CART_ATTRIBUTE_KEYS);
    }
  });

  it("tries once more to take the analytics id off when the add couldn't", async () => {
    mocks.client.addLinesOrCreate.mockResolvedValue(added({ attributesFailed: true }));

    const state = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));

    expect(state.status).toBe("success");
    expect(mocks.client.removeAttributes).toHaveBeenCalledWith(CART, CART_ATTRIBUTE_KEYS);
  });

  it("attaches a new cart to a signed-in buyer, unless the token is about to expire", async () => {
    const tokens = (expiresAt: number) =>
      JSON.stringify({
        accessToken: "access",
        refreshToken: "r",
        idToken: "i",
        expiresAt,
      });

    mocks.jar = createCookieJar({ formulate_customer: tokens(Date.now() + 3_600_000) });
    await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(await addOptions().customerAccessToken()).toBe("access");

    vi.clearAllMocks();
    mocks.client.addLines.mockReset();
    mocks.request.mockResolvedValue({ ok: true, data: { nodes: [] } });
    mocks.jar = createCookieJar({ formulate_customer: tokens(Date.now()) });
    await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(await addOptions().customerAccessToken()).toBeNull();
  });

  it("passes on stock's notice, and reports nothing added", async () => {
    mocks.client.addLinesOrCreate.mockResolvedValue(
      added({ notice: "Only 2 were left, so we added those." }),
    );

    const state = await addToCart(
      IDLE,
      form({ merchandiseId: ONE_TIME_VARIANT, quantity: "5" }),
    );

    expect(state).toMatchObject({
      status: "success",
      message: "Only 2 were left, so we added those.",
      addedQuantity: 0,
    });
  });

  it("⚠️ forgets the cart only when Shopify says it's gone", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.addLinesOrCreate.mockResolvedValue(
      added({ result: { ok: false, error: OFFLINE } }),
    );
    const kept = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(kept.status).toBe("error");
    expect(mocks.jar.values.get("formulate_cart")).toBe(CART_ID);

    mocks.client.addLinesOrCreate.mockResolvedValue(
      added({ result: { ok: false, error: OFFLINE }, storedCartGone: true }),
    );
    await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(mocks.jar.values.has("formulate_cart")).toBe(false);
  });

  it("shows a shopper's message, never the log detail", async () => {
    mocks.client.addLinesOrCreate.mockResolvedValue(
      added({
        result: {
          ok: false,
          error: {
            kind: "userError",
            errors: [
              { message: "Merchandise gid://shopify/ProductVariant/2 is sold out" },
            ],
          },
        },
      }),
    );

    const state = await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));

    expect(state.message).toBe("That item can't be added to your cart right now.");
  });
});

describe("updateCartLine and removeCartLine", () => {
  const LINE = "gid://shopify/CartLine/2";

  it("say the cart is missing without a cart or a line", async () => {
    const missing = { message: "Your cart couldn't be found. Please refresh." };
    expect(await updateCartLine(form({ lineId: LINE, quantity: "2" }))).toEqual(missing);
    expect(await removeCartLine(form({ lineId: LINE }))).toEqual(missing);

    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    expect(await updateCartLine(form({ quantity: "2" }))).toEqual(missing);
    expect(await removeCartLine(form({}))).toEqual(missing);
    expect(mocks.client.updateLines).not.toHaveBeenCalled();
    expect(mocks.client.removeLines).not.toHaveBeenCalled();
  });

  it("change the line and refresh the layout", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.updateLines.mockResolvedValue({ ok: true, data: CART });
    mocks.client.removeLines.mockResolvedValue({ ok: true, data: CART });

    expect(await updateCartLine(form({ lineId: LINE, quantity: "0" }))).toEqual({});
    expect(mocks.client.updateLines).toHaveBeenCalledWith(CART_ID, [
      { id: LINE, quantity: 0 },
    ]);
    expect(await removeCartLine(form({ lineId: LINE }))).toEqual({});
    expect(mocks.client.removeLines).toHaveBeenCalledWith(CART_ID, [LINE]);
    expect(mocks.revalidatePath).toHaveBeenCalledTimes(2);
  });

  it("explain a failure, so the drawer can undo", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.updateLines.mockResolvedValue({ ok: false, error: OFFLINE });
    mocks.client.removeLines.mockResolvedValue({ ok: false, error: OFFLINE });
    const message = "We couldn't reach the shop. Check your connection and try again.";

    expect(await updateCartLine(form({ lineId: LINE, quantity: "2" }))).toEqual({
      message,
    });
    expect(await removeCartLine(form({ lineId: LINE }))).toEqual({ message });
    // Refreshed anyway: the drawer shows whatever the cart now really holds.
    expect(mocks.revalidatePath).toHaveBeenCalledTimes(2);
  });
});

describe("forgetCartAnalytics", () => {
  it("leaves the cart alone once the shopper has accepted again", async () => {
    mocks.jar = createCookieJar({
      formulate_tracking_consent: "granted",
      formulate_cart: CART_ID,
    });

    expect(await forgetCartAnalytics()).toBe(true);
    expect(mocks.client.get).not.toHaveBeenCalled();
  });

  it("is done when there's no cart, or Shopify no longer has it", async () => {
    expect(await forgetCartAnalytics()).toBe(true);

    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.get.mockResolvedValue({ ok: true, data: null });
    expect(await forgetCartAnalytics()).toBe(true);
    expect(mocks.client.removeAttributes).not.toHaveBeenCalled();
  });

  it("takes the attributes off, and says when it couldn't", async () => {
    mocks.jar = createCookieJar({
      formulate_tracking_consent: "denied",
      formulate_cart: CART_ID,
    });
    expect(await forgetCartAnalytics()).toBe(true);
    expect(mocks.client.removeAttributes).toHaveBeenCalledWith(CART, CART_ATTRIBUTE_KEYS);

    mocks.client.removeAttributes.mockResolvedValue({ ok: false, error: OFFLINE });
    expect(await forgetCartAnalytics()).toBe(false);

    mocks.client.get.mockResolvedValue({ ok: false, error: OFFLINE });
    expect(await forgetCartAnalytics()).toBe(false);
  });
});

describe("identifyBuyer", () => {
  it("ignores a blank address", async () => {
    await identifyBuyer("   ");
    expect(mocks.jar.values.has("formulate_buyer_email")).toBe(false);
  });

  it("remembers the address for a later cart", async () => {
    await identifyBuyer(" buyer@example.com ");
    expect(mocks.jar.values.get("formulate_buyer_email")).toBe("buyer@example.com");
    expect(mocks.client.setBuyerIdentity).not.toHaveBeenCalled();
  });

  it("puts it on the cart that already exists", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.setBuyerIdentity.mockResolvedValue({ ok: true, data: CART });

    await identifyBuyer("buyer@example.com");

    expect(mocks.client.setBuyerIdentity).toHaveBeenCalledWith(CART_ID, {
      email: "buyer@example.com",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
});

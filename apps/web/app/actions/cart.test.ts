import { CART_ATTRIBUTE_KEYS } from "@formulate/analytics";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Shopify from "@formulate/shopify";

import { mixedCartFixture as CART } from "@/test/fixtures/cart";
import { createCookieJar, type CookieJar } from "@/test/cookie-jar";
import { toClientCart } from "@/lib/client-cart";

/**
 * The cart Server Actions, against the real cookie code in lib/cart,
 * lib/consent and lib/customer-account. Only the Storefront cart client and
 * Next's revalidation are mocked.
 */

const mocks = vi.hoisted(() => ({
  jar: null as unknown as CookieJar,
  revalidatePath: vi.fn(),
  client: {
    get: vi.fn(),
    addLinesOrCreate: vi.fn(),
    updateLines: vi.fn(),
    removeLines: vi.fn(),
    removeAttributes: vi.fn(),
    setBuyerIdentity: vi.fn(),
  },
}));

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
  vi.clearAllMocks();
  mocks.jar = createCookieJar();
  mocks.client.get.mockResolvedValue({ ok: true, data: CART });
  mocks.client.addLinesOrCreate.mockResolvedValue(added());
  mocks.client.removeAttributes.mockResolvedValue({ ok: true, data: CART });
  mocks.client.setBuyerIdentity.mockResolvedValue({ ok: true, data: CART });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("addToCart", () => {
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
      cart: toClientCart(CART),
      addedLineId: "gid://shopify/CartLine/1",
      addedQuantity: 1,
    });
    // Matching the fields above would pass with the id still among them.
    expect(state.cart).not.toHaveProperty("id");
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

    mocks.jar = createCookieJar({
      formulate_customer: tokens(Date.now() + 3_600_000),
      formulate_customer_id: "gid://shopify/Customer/1",
    });
    await addToCart(IDLE, form({ merchandiseId: ONE_TIME_VARIANT }));
    expect(await addOptions().customerAccessToken()).toBe("access");
    // The cart came back with no owner, as after a failed attach at sign-in.
    expect(mocks.client.setBuyerIdentity).toHaveBeenCalledWith(CART_ID, {
      customerAccessToken: "access",
    });

    vi.clearAllMocks();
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

  it("⚠️ never touch a previous customer's cart from a page left open", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.get.mockResolvedValue({
      ok: true,
      data: {
        ...CART,
        buyerIdentity: {
          ...CART.buyerIdentity,
          customer: { id: "gid://shopify/Customer/9" },
        },
      },
    });
    const missing = { message: "Your cart couldn't be found. Please refresh." };
    expect(await updateCartLine(form({ lineId: "l1", quantity: "2" }))).toEqual(missing);
    expect(await removeCartLine(form({ lineId: "l1" }))).toEqual(missing);
    expect(mocks.client.updateLines).not.toHaveBeenCalled();
    expect(mocks.client.removeLines).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("change nothing when the cart's owner can't be checked", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    mocks.client.get.mockResolvedValue({ ok: false, error: OFFLINE });
    const { message } = await removeCartLine(form({ lineId: "l1" }));
    expect(message).toBeTruthy();
    expect(mocks.client.removeLines).not.toHaveBeenCalled();
    expect(mocks.jar.values.get("formulate_cart")).toBe(CART_ID);
  });

  it("say why when stock cut the update short", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    // The fixture's line holds 2, whatever was asked for.
    mocks.client.updateLines.mockResolvedValue({ ok: true, data: CART });

    expect(await updateCartLine(form({ lineId: LINE, quantity: "5" }))).toEqual({
      message: "Only 2 are available, and all 2 are in your cart.",
    });
    expect(await updateCartLine(form({ lineId: LINE, quantity: "2" }))).toEqual({});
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
    mocks.client.get.mockResolvedValue({ ok: true, data: CART });
    mocks.client.setBuyerIdentity.mockResolvedValue({ ok: true, data: CART });

    await identifyBuyer("buyer@example.com");

    expect(mocks.client.setBuyerIdentity).toHaveBeenCalledWith(CART_ID, {
      email: "buyer@example.com",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("⚠️ never puts it on a previous customer's cart", async () => {
    mocks.jar = createCookieJar({ formulate_cart: CART_ID });
    const owned = {
      ...CART,
      buyerIdentity: {
        ...CART.buyerIdentity,
        customer: { id: "gid://shopify/Customer/previous" },
      },
    };
    mocks.client.get.mockResolvedValue({ ok: true, data: owned });

    await identifyBuyer("buyer@example.com");

    expect(mocks.client.setBuyerIdentity).not.toHaveBeenCalled();
    expect(mocks.jar.values.get("formulate_buyer_email")).toBe("buyer@example.com");
  });
});

import type { Cart } from "@formulate/shopify";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Shopify from "@formulate/shopify";

import { createCookieJar, type CookieJar } from "@/test/cookie-jar";

const mocks = vi.hoisted(() => ({
  jar: null as unknown as CookieJar,
  get: vi.fn(),
  setBuyerIdentity: vi.fn(),
  readCustomerTokens: vi.fn(),
  readCustomerId: vi.fn(),
  rememberCustomerId: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => mocks.jar }));
vi.mock("@formulate/shopify", async (original) => ({
  ...(await original<typeof Shopify>()),
  createCartClient: () => ({ get: mocks.get, setBuyerIdentity: mocks.setBuyerIdentity }),
}));
vi.mock("./customer-account", () => ({
  readCustomerTokens: mocks.readCustomerTokens,
  readCustomerId: mocks.readCustomerId,
  rememberCustomerId: mocks.rememberCustomerId,
}));

const {
  attachIfUnowned,
  cartIdForAdd,
  getCart,
  readCartId,
  writeCartId,
  writeBuyerEmail,
} = await import("./cart");

const CART_ID =
  "gid://shopify/Cart/hWNFJdtNYMY5SR85qnjLSobr?key=15dc779d89b2b104786f1e37e5046250";
const TOKENS = { accessToken: "a", refreshToken: "r", idToken: "i", expiresAt: 0 };
const cart = (customerId?: string) => ({
  id: CART_ID,
  buyerIdentity: { customer: customerId ? { id: customerId } : null },
});

beforeEach(() => {
  mocks.jar = createCookieJar({ formulate_cart: CART_ID });
  mocks.get.mockReset();
  mocks.setBuyerIdentity.mockReset().mockResolvedValue({ ok: true, data: null });
  mocks.readCustomerTokens.mockResolvedValue(null);
  mocks.readCustomerId.mockResolvedValue(null);
  mocks.rememberCustomerId.mockResolvedValue(null);
});

describe("cart cookie", () => {
  it("ignores a stored id that isn't a complete cart id", async () => {
    mocks.jar = createCookieJar({ formulate_cart: "gid://shopify/Cart/truncated" });
    expect(await readCartId()).toBeNull();
  });

  it("is httpOnly and SameSite=Lax, like the buyer's email", async () => {
    await writeCartId(CART_ID);
    await writeBuyerEmail("sam@example.co.uk");
    for (const name of ["formulate_cart", "formulate_buyer_email"]) {
      expect(mocks.jar.options.get(name)).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
      });
    }
  });
});

describe("getCart", () => {
  it("is null with no cart cookie, without asking Shopify", async () => {
    mocks.jar = createCookieJar();
    expect(await getCart()).toBeNull();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("collapses a Storefront failure to no cart rather than an error page", async () => {
    mocks.get.mockResolvedValue({ ok: false, error: { kind: "network" } });
    expect(await getCart()).toBeNull();
  });

  it("returns an anonymous cart", async () => {
    mocks.get.mockResolvedValue({ ok: true, data: cart() });
    expect(await getCart()).toEqual(cart());
  });

  it("⚠️ hides another customer's cart when signed out", async () => {
    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    expect(await getCart()).toBeNull();
  });

  it("⚠️ hides another customer's cart when signed in as someone else", async () => {
    mocks.readCustomerTokens.mockResolvedValue(TOKENS);
    mocks.readCustomerId.mockResolvedValue("gid://shopify/Customer/2");
    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    expect(await getCart()).toBeNull();
  });

  it("shows the signed-in customer their own cart", async () => {
    mocks.readCustomerTokens.mockResolvedValue(TOKENS);
    mocks.readCustomerId.mockResolvedValue("gid://shopify/Customer/1");
    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    expect(await getCart()).toEqual(cart("gid://shopify/Customer/1"));
  });
});

describe("cartIdForAdd", () => {
  it("keeps the cart on a Storefront blip instead of starting a new one (SHO-122)", async () => {
    const failure = { ok: false, error: { kind: "network" } };
    mocks.get.mockResolvedValue(failure);
    expect(await cartIdForAdd()).toBe(failure);
    expect(mocks.jar.values.get("formulate_cart")).toBe(CART_ID);
  });

  it("starts a new cart instead of adding to another buyer's", async () => {
    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    expect(await cartIdForAdd()).toEqual({ ok: true, data: null });
  });

  it("⚠️ forgets the remembered email with another buyer's cart, but not with a guest's", async () => {
    await writeBuyerEmail("previous@example.com");
    mocks.get.mockResolvedValue({ ok: true, data: cart() });
    await cartIdForAdd();
    expect(mocks.jar.values.get("formulate_buyer_email")).toBe("previous@example.com");

    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    await cartIdForAdd();
    expect(mocks.jar.values.has("formulate_buyer_email")).toBe(false);
  });

  it("looks the customer id up again before deciding, and stops if it can't", async () => {
    mocks.readCustomerTokens.mockResolvedValue(TOKENS);
    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    const result = await cartIdForAdd();
    expect(mocks.rememberCustomerId).toHaveBeenCalledWith("a");
    expect(result.ok).toBe(false);
  });

  it("uses the stored cart once the lookup proves it's this customer's", async () => {
    mocks.readCustomerTokens.mockResolvedValue(TOKENS);
    mocks.rememberCustomerId.mockImplementation(async () => {
      mocks.readCustomerId.mockResolvedValue("gid://shopify/Customer/1");
      return "gid://shopify/Customer/1";
    });
    mocks.get.mockResolvedValue({ ok: true, data: cart("gid://shopify/Customer/1") });
    expect(await cartIdForAdd()).toEqual({ ok: true, data: CART_ID });
  });
});

describe("attachIfUnowned", () => {
  const LIVE = { ...TOKENS, expiresAt: Date.now() + 3_600_000 };
  const unowned = cart() as unknown as Cart;

  it("⚠️ attaches a cart the sign-in couldn't", async () => {
    mocks.readCustomerTokens.mockResolvedValue(LIVE);
    mocks.readCustomerId.mockResolvedValue("gid://shopify/Customer/1");
    await attachIfUnowned(unowned);
    expect(mocks.setBuyerIdentity).toHaveBeenCalledWith(CART_ID, {
      customerAccessToken: "a",
    });
  });

  it("looks the customer up first when their id isn't known yet", async () => {
    mocks.readCustomerTokens.mockResolvedValue(LIVE);
    // Still unknown: attaching now would hide the cart from its own shopper.
    await attachIfUnowned(unowned);
    expect(mocks.setBuyerIdentity).not.toHaveBeenCalled();

    mocks.rememberCustomerId.mockResolvedValue("gid://shopify/Customer/1");
    await attachIfUnowned(unowned);
    expect(mocks.setBuyerIdentity).toHaveBeenCalledTimes(1);
  });

  it("leaves an owned cart, a signed-out shopper and an expiring session alone", async () => {
    await attachIfUnowned(unowned);
    mocks.readCustomerId.mockResolvedValue("gid://shopify/Customer/1");
    mocks.readCustomerTokens.mockResolvedValue(TOKENS);
    await attachIfUnowned(unowned);
    mocks.readCustomerTokens.mockResolvedValue(LIVE);
    await attachIfUnowned(cart("gid://shopify/Customer/1") as unknown as Cart);
    expect(mocks.setBuyerIdentity).not.toHaveBeenCalled();
  });
});

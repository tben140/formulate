import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Shopify from "@formulate/shopify";

import { createCookieJar, type CookieJar } from "@/test/cookie-jar";

/**
 * The sign-in routes (SHO-70), against the real cookie code in
 * lib/customer-account and lib/cart. Only Shopify is mocked: its OAuth calls,
 * the customer id lookup and the cart client.
 */

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

const mocks = vi.hoisted(() => ({
  jar: null as unknown as CookieJar,
  createAuthorizationRequest: vi.fn(),
  exchangeCode: vi.fn(),
  refreshTokens: vi.fn(),
  customerAccountRequest: vi.fn(),
  getCart: vi.fn(),
  setBuyerIdentity: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => mocks.jar }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("@formulate/shopify", async (original) => ({
  ...(await original<typeof Shopify>()),
  createAuthorizationRequest: mocks.createAuthorizationRequest,
  exchangeCode: mocks.exchangeCode,
  refreshTokens: mocks.refreshTokens,
  customerAccountRequest: mocks.customerAccountRequest,
  createCartClient: () => ({
    get: mocks.getCart,
    setBuyerIdentity: mocks.setBuyerIdentity,
  }),
}));

// Read once, at import: a deployment with these set has sign-in.
vi.stubEnv("SHOPIFY_SHOP_ID", "12345");
vi.stubEnv("SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID", "client");

const { GET: login } = await import("./login/route");
const { GET: authorize } = await import("./authorize/route");
const { GET: refresh } = await import("./refresh/route");
const { POST: logout } = await import("./logout/route");

const ORIGIN = "https://www.example.co.uk";
const CART_ID =
  "gid://shopify/Cart/hWNFJdtNYMY5SR85qnjLSobr?key=15dc779d89b2b104786f1e37e5046250";
const TOKENS = {
  accessToken: "access",
  refreshToken: "refresh",
  idToken: "id",
  expiresAt: 0,
};
const NEW_TOKENS = { ...TOKENS, accessToken: "access-2", expiresAt: 1 };
const PENDING = {
  state: "state-1",
  nonce: "nonce-1",
  codeVerifier: "verifier-1",
  returnTo: "/account/orders",
};
const CUSTOMER_ID = "gid://shopify/Customer/1";
const SOMEONE_ELSE = "gid://shopify/Customer/2";

/** What Shopify answers for the stored cart: nobody's yet, or `owner`'s. */
const cartOwnedBy = (owner: string | null) => ({
  ok: true,
  data: { id: CART_ID, buyerIdentity: { customer: owner ? { id: owner } : null } },
});

const request = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(new URL(path, ORIGIN), init);

/** Where the route redirected to, through `redirect()` or a 30x response. */
const destination = async (result: Promise<Response | undefined>): Promise<string> => {
  try {
    const response = await result;
    const location = response?.headers.get("location");
    if (location) return location;
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
  throw new Error("the route didn't redirect");
};

const cookie = (name: string) => mocks.jar.values.get(name);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.jar = createCookieJar();
  mocks.customerAccountRequest.mockResolvedValue({
    ok: true,
    data: { customer: { id: CUSTOMER_ID } },
  });
  mocks.getCart.mockResolvedValue(cartOwnedBy(null));
  mocks.setBuyerIdentity.mockResolvedValue({ ok: true, data: {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/account/login", () => {
  it("remembers the attempt, then sends the buyer to Shopify", async () => {
    mocks.createAuthorizationRequest.mockResolvedValue({
      ok: true,
      data: {
        url: "https://shopify.com/authentication/12345/oauth/authorize?x=1",
        ...PENDING,
      },
    });

    const to = await destination(
      login(request("/account/login?return_to=/account/orders")),
    );

    expect(to).toBe("https://shopify.com/authentication/12345/oauth/authorize?x=1");
    expect(mocks.createAuthorizationRequest.mock.calls[0]?.[1]).toEqual({
      redirectUri: `${ORIGIN}/account/authorize`,
      locale: "en",
    });
    expect(JSON.parse(cookie("formulate_customer_auth") ?? "")).toEqual(PENDING);
  });

  it("⚠️ never remembers a return address off this site", async () => {
    mocks.createAuthorizationRequest.mockResolvedValue({
      ok: true,
      data: { url: "https://shopify.com/x", ...PENDING },
    });

    await destination(login(request("/account/login?return_to=//evil.example")));

    expect(JSON.parse(cookie("formulate_customer_auth") ?? "").returnTo).toBe("/account");
  });

  it("explains a failure on the account page", async () => {
    mocks.createAuthorizationRequest.mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "offline", cause: null },
    });

    expect(await destination(login(request("/account/login")))).toBe(
      "/account?error=sign-in",
    );
    expect(cookie("formulate_customer_auth")).toBeUndefined();
  });
});

describe("/account/authorize", () => {
  const callback = (query: string) => request(`/account/authorize?${query}`);

  beforeEach(() => {
    mocks.jar = createCookieJar({ formulate_customer_auth: JSON.stringify(PENDING) });
    mocks.exchangeCode.mockResolvedValue({ ok: true, data: TOKENS });
  });

  it("signs the buyer in, attaches their cart and goes back where they were", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);

    const to = await destination(authorize(callback("code=abc&state=state-1")));

    expect(to).toBe("/account/orders");
    expect(mocks.exchangeCode.mock.calls[0]?.[1]).toEqual({
      code: "abc",
      codeVerifier: "verifier-1",
      redirectUri: `${ORIGIN}/account/authorize`,
      nonce: "nonce-1",
      origin: ORIGIN,
    });
    expect(JSON.parse(cookie("formulate_customer") ?? "")).toEqual(TOKENS);
    expect(cookie("formulate_customer_id")).toBe(CUSTOMER_ID);
    expect(cookie("formulate_customer_auth")).toBeUndefined();
    expect(mocks.setBuyerIdentity).toHaveBeenCalledWith(CART_ID, {
      customerAccessToken: "access",
    });
  });

  it("⚠️ refuses a callback whose state isn't ours, and keeps the attempt", async () => {
    const to = await destination(authorize(callback("code=abc&state=forged")));

    expect(to).toBe("/account?error=sign-in");
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
    expect(cookie("formulate_customer_auth")).toBe(JSON.stringify(PENDING));
  });

  it("stops when the buyer cancelled, or the attempt is missing", async () => {
    expect(
      await destination(authorize(callback("error=access_denied&state=state-1"))),
    ).toBe("/account?error=sign-in");

    mocks.jar = createCookieJar();
    expect(await destination(authorize(callback("code=abc&state=state-1")))).toBe(
      "/account?error=sign-in",
    );
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
  });

  it("spends the attempt even when the exchange fails, so it can't be replayed", async () => {
    mocks.exchangeCode.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 400, message: "invalid_grant" },
    });

    expect(await destination(authorize(callback("code=abc&state=state-1")))).toBe(
      "/account?error=sign-in",
    );
    expect(cookie("formulate_customer_auth")).toBeUndefined();
    expect(cookie("formulate_customer")).toBeUndefined();
  });

  it("still signs in when the cart can't be attached", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);
    mocks.setBuyerIdentity.mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "offline", cause: null },
    });

    expect(await destination(authorize(callback("code=abc&state=state-1")))).toBe(
      "/account/orders",
    );
    expect(cookie("formulate_customer")).toBeDefined();
    expect(console.error).toHaveBeenCalled();
  });

  it("⚠️ forgets a previous customer's email, and never attaches their cart", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);
    mocks.jar.values.set("formulate_buyer_email", "previous@example.com");
    mocks.getCart.mockResolvedValue(cartOwnedBy(SOMEONE_ELSE));

    expect(await destination(authorize(callback("code=abc&state=state-1")))).toBe(
      "/account/orders",
    );
    expect(mocks.setBuyerIdentity).not.toHaveBeenCalled();
    // Kept: another tab may have replaced it since. It's hidden everywhere.
    expect(cookie("formulate_cart")).toBe(CART_ID);
    expect(cookie("formulate_buyer_email")).toBeUndefined();
    expect(cookie("formulate_customer")).toBeDefined();
  });

  it("attaches the customer's own cart again", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);
    mocks.getCart.mockResolvedValue(cartOwnedBy(CUSTOMER_ID));

    await destination(authorize(callback("code=abc&state=state-1")));

    expect(mocks.setBuyerIdentity).toHaveBeenCalledTimes(1);
    expect(cookie("formulate_cart")).toBe(CART_ID);
  });

  it("⚠️ doesn't attach a cart whose owner can't be checked, and keeps it", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);
    mocks.getCart.mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "offline", cause: null },
    });

    expect(await destination(authorize(callback("code=abc&state=state-1")))).toBe(
      "/account/orders",
    );
    expect(mocks.setBuyerIdentity).not.toHaveBeenCalled();
    expect(cookie("formulate_cart")).toBe(CART_ID);
  });

  it("⚠️ doesn't attach an owned cart when the customer's id is unknown", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);
    mocks.getCart.mockResolvedValue(cartOwnedBy(SOMEONE_ELSE));
    mocks.customerAccountRequest.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 503, message: "unavailable" },
    });

    await destination(authorize(callback("code=abc&state=state-1")));

    expect(mocks.setBuyerIdentity).not.toHaveBeenCalled();
    expect(cookie("formulate_cart")).toBe(CART_ID);
  });
});

describe("/account/refresh", () => {
  beforeEach(() => {
    mocks.jar = createCookieJar({ formulate_customer: JSON.stringify(TOKENS) });
    mocks.refreshTokens.mockResolvedValue({ ok: true, data: NEW_TOKENS });
  });

  it("renews the tokens, keeps the cart on them and goes back", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);

    const to = await destination(refresh(request("/account/refresh?return_to=/account")));

    expect(to).toBe("/account");
    expect(JSON.parse(cookie("formulate_customer") ?? "")).toEqual(NEW_TOKENS);
    expect(cookie("formulate_customer_id")).toBe(CUSTOMER_ID);
    expect(cookie("formulate_customer_refreshed")).toBeUndefined();
    expect(mocks.setBuyerIdentity).toHaveBeenCalledWith(CART_ID, {
      customerAccessToken: "access-2",
    });
  });

  it("⚠️ never attaches another customer's cart, and leaves the cart cookie alone", async () => {
    mocks.jar.values.set("formulate_cart", CART_ID);
    mocks.getCart.mockResolvedValue(cartOwnedBy(SOMEONE_ELSE));

    expect(await destination(refresh(request("/account/refresh")))).toBe("/account");
    expect(mocks.setBuyerIdentity).not.toHaveBeenCalled();
    expect(cookie("formulate_cart")).toBe(CART_ID);
  });

  it("asks for a sign-in when there's no session", async () => {
    mocks.jar = createCookieJar();

    expect(
      await destination(refresh(request("/account/refresh?return_to=/account/orders"))),
    ).toBe("/account/login?return_to=%2Faccount%2Forders");
    expect(mocks.refreshTokens).not.toHaveBeenCalled();
  });

  it("refreshes once after a 401, and signs out on a second", async () => {
    const after401 = () => request("/account/refresh?after=401&return_to=/account");
    mocks.jar.values.set("formulate_buyer_email", "buyer@example.com");

    expect(await destination(refresh(after401()))).toBe("/account");
    expect(cookie("formulate_customer_refreshed")).toBe("1");
    expect(cookie("formulate_buyer_email")).toBe("buyer@example.com");

    expect(await destination(refresh(after401()))).toBe(
      "/account/login?return_to=%2Faccount",
    );
    expect(mocks.refreshTokens).toHaveBeenCalledTimes(1);
    expect(cookie("formulate_customer")).toBeUndefined();
    expect(cookie("formulate_customer_refreshed")).toBeUndefined();
    expect(cookie("formulate_buyer_email")).toBeUndefined();
  });

  it("⚠️ signs out, email included, when Shopify refuses the refresh token", async () => {
    mocks.jar.values.set("formulate_buyer_email", "buyer@example.com");
    mocks.refreshTokens.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 400, message: "invalid_grant" },
    });

    expect(await destination(refresh(request("/account/refresh")))).toBe(
      "/account/login?return_to=%2Faccount",
    );
    expect(cookie("formulate_customer")).toBeUndefined();
    expect(cookie("formulate_buyer_email")).toBeUndefined();
  });

  it("keeps the session and offers a retry when Shopify can't be reached", async () => {
    mocks.refreshTokens.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 503, message: "unavailable" },
    });

    const response = await refresh(
      request('/account/refresh?return_to=/account&x="><script>'),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    const html = await response.text();
    expect(html).toContain("Try again");
    // The retry link repeats the URL, escaped.
    expect(html).not.toContain("<script>");
    expect(JSON.parse(cookie("formulate_customer") ?? "")).toEqual(TOKENS);
  });
});

describe("/account/logout", () => {
  const post = (headers: Record<string, string> = {}) =>
    request("/account/logout", { method: "POST", headers });

  beforeEach(() => {
    mocks.jar = createCookieJar({
      formulate_customer: JSON.stringify(TOKENS),
      formulate_customer_id: CUSTOMER_ID,
      formulate_cart: CART_ID,
      formulate_buyer_email: "buyer@example.com",
    });
  });

  it("⚠️ clears the session, the cart and the email, then signs out at Shopify", async () => {
    const response = await logout(post({ origin: ORIGIN }));

    expect(response.status).toBe(303);
    const to = new URL(response.headers.get("location") ?? "");
    expect(to.searchParams.get("id_token_hint")).toBe("id");
    expect(to.searchParams.get("post_logout_redirect_uri")).toBe(`${ORIGIN}/`);
    expect([...mocks.jar.values.keys()]).toEqual([]);
  });

  it("goes home when there was no session", async () => {
    mocks.jar = createCookieJar();

    const response = await logout(post());

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/`);
  });

  it("⚠️ refuses a post from another site", async () => {
    const response = await logout(post({ origin: "https://evil.example" }));

    expect(response.status).toBe(403);
    expect(cookie("formulate_customer")).toBeDefined();
    expect(cookie("formulate_cart")).toBe(CART_ID);
  });
});

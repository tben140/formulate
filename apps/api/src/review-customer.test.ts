import { afterEach, describe, expect, it, vi } from "vitest";

import { checkReviewer, customerToken } from "./review-customer";

const env = { SHOPIFY_SHOP_ID: "100581966136", SHOPIFY_API_VERSION: "2026-04" };
const PRODUCT = "10846338875704";

const customer = (
  productIds: (string | null)[],
  email: string | null = "sam@example.com",
) => ({
  data: {
    customer: {
      id: "gid://shopify/Customer/42",
      emailAddress: email ? { emailAddress: email } : null,
      orders: {
        nodes: [{ lineItems: { nodes: productIds.map((productId) => ({ productId })) } }],
      },
    },
  },
});

const shopify = (body: unknown, status = 200) => {
  const mock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", mock);
  return mock;
};

afterEach(() => vi.unstubAllGlobals());

describe("checkReviewer", () => {
  it("says unavailable, not signed out, when Shopify rate-limits the customer", async () => {
    shopify({}, 429);
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "unavailable",
    });
  });

  it("says unavailable when Shopify answers 200 with a body that isn't JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>oops</html>")),
    );
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "unavailable",
    });
  });

  it("reads past the first page of a long order's lines", async () => {
    const wanted = `gid://shopify/Product/${PRODUCT}`;
    const mock = vi.fn(async (_url: string, init: RequestInit) => {
      const { query } = JSON.parse(String(init.body)) as { query: string };
      return Response.json(
        query.includes("OrderLines")
          ? {
              data: {
                order: {
                  lineItems: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [{ productId: wanted }],
                  },
                },
              },
            }
          : {
              data: {
                customer: {
                  id: "gid://shopify/Customer/42",
                  emailAddress: { emailAddress: "sam@example.com" },
                  orders: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: [
                      {
                        id: "gid://shopify/Order/1",
                        lineItems: {
                          pageInfo: { hasNextPage: true, endCursor: "lines-2" },
                          nodes: [{ productId: "gid://shopify/Product/1" }],
                        },
                      },
                    ],
                  },
                },
              },
            },
      );
    });
    vi.stubGlobal("fetch", mock);
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toMatchObject({
      kind: "ok",
    });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("asks Shopify with the caller's token, and takes the email from its answer", async () => {
    const mock = shopify(customer([`gid://shopify/Product/${PRODUCT}`]));
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "ok",
      customerId: "42",
      email: "sam@example.com",
    });
    const [url, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://shopify.com/100581966136/account/customer/api/2026-04/graphql",
    );
    expect(init.headers).toMatchObject({ Authorization: "shcat_token" });
  });

  it("refuses a product that isn't in the customer's orders", async () => {
    shopify(customer(["gid://shopify/Product/1", null]));
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "not-purchased",
    });
  });

  it("needs an email for Judge.me to verify the review", async () => {
    shopify(customer([`gid://shopify/Product/${PRODUCT}`], null));
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "no-email",
    });
  });

  it("treats a refused token as signed out, and a Shopify failure as unavailable", async () => {
    shopify({ errors: [] }, 401);
    expect(await checkReviewer(env, "expired", PRODUCT)).toEqual({ kind: "signed-out" });
    shopify({ errors: [] }, 403);
    expect(await checkReviewer(env, "refused", PRODUCT)).toEqual({ kind: "signed-out" });
    // 402 and 423: the shop is frozen or locked, which signing in can't fix.
    for (const status of [402, 423, 503]) {
      shopify({}, status);
      expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
        kind: "unavailable",
      });
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("offline"))),
    );
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "unavailable",
    });
    shopify({ data: { customer: null } });
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "signed-out",
    });
  });

  it("treats a throttled or failing Shopify (200 with errors) as unavailable", async () => {
    shopify({ data: null, errors: [{ extensions: { code: "THROTTLED" } }] });
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "unavailable",
    });
  });

  /** Answers each call in turn, recording what was asked. */
  const pages = (...bodies: unknown[]) => {
    const mock = vi.fn(async () => new Response(JSON.stringify(bodies.shift())));
    vi.stubGlobal("fetch", mock);
    return mock;
  };
  const variables = (mock: ReturnType<typeof pages>, call: number) =>
    JSON.parse(
      String((mock.mock.calls[call] as unknown as [string, RequestInit])[1].body),
    ).variables as Record<string, unknown>;

  it("follows the order pages to find an older purchase", async () => {
    const first = customer(["gid://shopify/Product/1"]);
    const mock = pages(
      {
        data: {
          customer: {
            ...first.data.customer,
            orders: {
              ...first.data.customer.orders,
              pageInfo: { hasNextPage: true, endCursor: "page-2" },
            },
          },
        },
      },
      customer([`gid://shopify/Product/${PRODUCT}`]),
    );
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toMatchObject({
      kind: "ok",
    });
    expect(mock).toHaveBeenCalledTimes(2);
    expect(variables(mock, 1)).toEqual({ after: "page-2" });
  });

  it("follows an order's line pages to find the product further down", async () => {
    const mock = pages(
      {
        data: {
          customer: {
            id: "gid://shopify/Customer/42",
            emailAddress: { emailAddress: "sam@example.com" },
            orders: {
              nodes: [
                {
                  id: "gid://shopify/Order/7",
                  lineItems: {
                    pageInfo: { hasNextPage: true, endCursor: "lines-2" },
                    nodes: [{ productId: "gid://shopify/Product/1" }],
                  },
                },
              ],
            },
          },
        },
      },
      {
        data: {
          order: {
            lineItems: { nodes: [{ productId: `gid://shopify/Product/${PRODUCT}` }] },
          },
        },
      },
    );
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toMatchObject({
      kind: "ok",
    });
    expect(variables(mock, 1)).toEqual({ id: "gid://shopify/Order/7", after: "lines-2" });
  });

  it("reports an incomplete search when the request cap cuts off orders", async () => {
    const endless = customer(["gid://shopify/Product/1"]);
    const page = {
      data: {
        customer: {
          ...endless.data.customer,
          orders: {
            ...endless.data.customer.orders,
            pageInfo: { hasNextPage: true, endCursor: "next" },
          },
        },
      },
    };
    let n = 0;
    const mock = vi.fn(async () => {
      n += 1;
      const advancing = structuredClone(page);
      advancing.data.customer.orders.pageInfo.endCursor = `page-${n}`;
      return new Response(JSON.stringify(advancing));
    });
    vi.stubGlobal("fetch", mock);
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "unavailable",
    });
    expect(mock).toHaveBeenCalledTimes(20);
  });

  it('calls a page that doesn\'t advance Shopify failing, not "not bought"', async () => {
    const stuck = customer(["gid://shopify/Product/1"]);
    const page = {
      data: {
        customer: {
          ...stuck.data.customer,
          orders: {
            ...stuck.data.customer.orders,
            pageInfo: { hasNextPage: true, endCursor: "same" },
          },
        },
      },
    };
    const mock = vi.fn(async () => new Response(JSON.stringify(page)));
    vi.stubGlobal("fetch", mock);
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
      kind: "unavailable",
    });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('calls a further page with no cursor Shopify failing, not "not bought"', async () => {
    const more = { hasNextPage: true, endCursor: null };
    const page = (productId: string, orders: object, lineItems: object) => ({
      data: {
        customer: {
          ...customer([]).data.customer,
          orders: {
            ...orders,
            nodes: [
              {
                id: "gid://shopify/Order/1",
                lineItems: { ...lineItems, nodes: [{ productId }] },
              },
            ],
          },
        },
      },
    });
    const other = "gid://shopify/Product/1";
    for (const body of [
      page(other, { pageInfo: more }, {}),
      page(other, {}, { pageInfo: more }),
    ]) {
      const mock = shopify(body);
      expect(await checkReviewer(env, "shcat_token", PRODUCT)).toEqual({
        kind: "unavailable",
      });
      expect(mock).toHaveBeenCalledOnce();
    }
    // Already found: the unread page doesn't matter.
    shopify(page(`gid://shopify/Product/${PRODUCT}`, { pageInfo: more }, {}));
    expect(await checkReviewer(env, "shcat_token", PRODUCT)).toMatchObject({
      kind: "ok",
    });
  });

  it.each([
    ["the order", { order: null }],
    ["its lines", { order: {} }],
  ])('calls a further page missing %s unavailable, not "not bought"', async (_, data) => {
    pages(
      {
        data: {
          customer: {
            id: "gid://shopify/Customer/7",
            emailAddress: { emailAddress: "sam@example.com" },
            orders: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  id: "gid://shopify/Order/1",
                  lineItems: {
                    pageInfo: { hasNextPage: true, endCursor: "lines-2" },
                    nodes: [{ productId: "gid://shopify/Product/1" }],
                  },
                },
              ],
            },
          },
        },
      },
      { data },
    );
    expect(await checkReviewer(env, "token", "42")).toEqual({ kind: "unavailable" });
  });

  it("doesn't wait past the deadline for the customer's allowance", async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    shopify(customer([`gid://shopify/Product/${PRODUCT}`]));
    const check = checkReviewer(env, "shcat_token", PRODUCT, () => {
      queueMicrotask(() => deadline.abort());
      return new Promise<never>(() => {});
    });
    // They bought it, but nothing says they're within their limit.
    expect(await check).toEqual({ kind: "unavailable" });
    vi.restoreAllMocks();
  });

  it("gives every request one deadline", async () => {
    const mock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(JSON.stringify(customer([`gid://shopify/Product/${PRODUCT}`])));
    });
    vi.stubGlobal("fetch", mock);
    await checkReviewer(env, "shcat_token", PRODUCT);
    expect(mock).toHaveBeenCalled();
  });

  it("asks the limit once Shopify names the customer, before reading more orders", async () => {
    const mock = vi.fn(async () => new Response(JSON.stringify(customer([]))));
    vi.stubGlobal("fetch", mock);
    const allow = vi.fn(async () => false);
    expect(await checkReviewer(env, "shcat_token", PRODUCT, allow)).toEqual({
      kind: "rate-limited",
    });
    expect(allow).toHaveBeenCalledWith("42");
    expect(mock).toHaveBeenCalledTimes(1);
  });
});

describe("customerToken", () => {
  it("takes the bare token, with or without Bearer", () => {
    const request = (value?: string) =>
      new Request("https://api.example/reviews/new", {
        headers: value ? { Authorization: value } : {},
      });
    expect(customerToken(request("shcat_a"))).toBe("shcat_a");
    expect(customerToken(request("Bearer shcat_b"))).toBe("shcat_b");
    expect(customerToken(request())).toBeNull();
  });
});

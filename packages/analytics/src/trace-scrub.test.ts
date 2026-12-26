import { describe, expect, it } from "vitest";

import {
  scrubBreadcrumb,
  scrubFrames,
  scrubTransaction,
  scrubUrl,
  type TransactionLike,
} from "./trace-scrub";

const event = (): TransactionLike => ({
  transaction: "GET /search?q=melatonin",
  request: { url: "https://api.example/?a=1", data: '{"email":"a@b.co"}' },
  user: { ip_address: "203.0.113.7" },
  contexts: {
    trace: {
      data: {
        "http.request.method": "POST",
        "url.full": "https://api.example/subscribe?token=secret#frag",
        "url.query": "token=secret",
        "http.request.header.cf_connecting_ip": "203.0.113.7",
        "http.request.header.x_forwarded_for": "203.0.113.7",
        "user_agent.original": "Mozilla/5.0",
        "client.address": "203.0.113.7",
        "http.response.status_code": 202,
      },
    },
  },
  spans: [
    {
      description: "POST https://shop.example/account/callback?code=abc&state=xyz",
      data: {
        url: "https://shop.example/account/callback?code=abc&state=xyz",
        "http.query": "?code=abc&state=xyz",
        "http.method": "POST",
        "server.address": "shop.example",
      },
    },
    { description: "Navigation dispatch to screen products/[handle] mounted" },
  ],
});

describe("scrubTransaction", () => {
  it("drops the request and the user", () => {
    const out = scrubTransaction(event());
    expect(out.request).toBeUndefined();
    expect(out.user).toBeUndefined();
  });

  it("strips the query from the transaction name and span names", () => {
    const out = scrubTransaction(event());
    expect(out.transaction).toBe("GET /search");
    expect(out.spans?.[0]?.description).toBe(
      "POST https://shop.example/account/callback",
    );
    expect(out.spans?.[1]?.description).toBe(
      "Navigation dispatch to screen products/[handle] mounted",
    );
  });

  it("keeps URLs, without their query or fragment", () => {
    const out = scrubTransaction(event());
    expect(out.contexts?.trace?.data?.["url.full"]).toBe("https://api.example/subscribe");
    expect(out.spans?.[0]?.data?.url).toBe("https://shop.example/account/callback");
  });

  it("drops headers, the IP, the user agent and query attributes", () => {
    const out = scrubTransaction(event());
    expect(out.contexts?.trace?.data).toEqual({
      "http.request.method": "POST",
      "url.full": "https://api.example/subscribe",
      "http.response.status_code": 202,
    });
    expect(out.spans?.[0]?.data).toEqual({
      url: "https://shop.example/account/callback",
      "http.method": "POST",
      "server.address": "shop.example",
    });
  });

  it("copes with an event that has no spans, trace data or name", () => {
    expect(scrubTransaction({ user: { id: "1" } })).toEqual({ transaction: undefined });
  });

  it("nothing personal survives anywhere in the event", () => {
    const text = JSON.stringify(scrubTransaction(event()));
    for (const secret of [
      "203.0.113.7",
      "a@b.co",
      "secret",
      "code=abc",
      "melatonin",
      "Mozilla",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

it("⚠️ cleans the copy of a fetch's address that Next.js keeps in the span name", () => {
  const out = scrubTransaction({
    spans: [
      {
        data: {
          "next.span_name": "fetch GET https://shop.test/account/orders/650?email=a@b.co",
        },
      },
    ],
  });
  expect(out.spans?.[0]?.data).toEqual({
    "next.span_name": "fetch GET https://shop.test/account/orders/[id]",
  });
});

it("⚠️ keeps a breadcrumb's address, without its query or ids", () => {
  expect(
    scrubBreadcrumb({
      category: "http",
      data: {
        url: "https://shop.test/checkouts/cn/tok_1?key=k",
        "http.query": "key=k",
        "http.fragment": "f",
        to: "/search?q=melatonin",
        status_code: 200,
      },
    }),
  ).toEqual({
    category: "http",
    data: {
      url: "https://shop.test/checkouts/cn/[id]",
      to: "/search",
      status_code: 200,
    },
  });
  expect(
    scrubBreadcrumb({ message: "no data" } as { data?: Record<string, unknown> }),
  ).toEqual({
    message: "no data",
  });
});

it("drops search and sign-in parameters from every exception frame", () => {
  const frame = { filename: "/search?q=private", abs_path: "/auth#code", lineno: 4 };
  scrubFrames({ exception: { values: [{}, { stacktrace: { frames: [{}, frame] } }] } });
  expect(frame).toEqual({ filename: "/search", abs_path: "/auth", lineno: 4 });
});

it("masks whatever opens one shopper's order, checkout or cart", () => {
  for (const [url, sent] of [
    [
      "https://shop.test/account/orders/6500000000001?key=a",
      "https://shop.test/account/orders/[id]",
    ],
    ["/account/orders", "/account/orders"],
    [
      "https://shop.test/100/orders/abc123/authenticate",
      "https://shop.test/100/orders/[id]/authenticate",
    ],
    [
      "https://shop.test/checkouts/cn/tok_1/information",
      "https://shop.test/checkouts/cn/[id]/information",
    ],
    ["https://shop.test/checkouts/tok_1", "https://shop.test/checkouts/[id]"],
    ["https://shop.test/cart/c/tok_1?key=k", "https://shop.test/cart/c/[id]"],
    ["https://api.test/orders/counted", "https://api.test/orders/counted"],
    ["/products/order-kit", "/products/order-kit"],
  ] as const)
    expect(scrubUrl(url)).toBe(sent);

  const out = scrubTransaction({
    transaction: "GET /account/orders/6500000000001",
    spans: [
      {
        description: "GET /account/orders/6500000000001?x=1",
        data: { "http.target": "/account/orders/6500000000001" },
      },
    ],
  });
  expect(JSON.stringify(out)).not.toContain("6500000000001");
});

it("cleans a transaction's breadcrumbs, and drops the console's", () => {
  const out = scrubTransaction({
    breadcrumbs: [
      { category: "console", data: { arguments: ["sam@example.co.uk"] } },
      { category: "xhr", data: { url: "https://shop.example/search?q=melatonin" } },
      { category: "navigation", data: { to: "/account/orders/123?key=abc" } },
    ],
  });
  expect(out.breadcrumbs).toEqual([
    { category: "xhr", data: { url: "https://shop.example/search" } },
    { category: "navigation", data: { to: "/account/orders/[id]" } },
  ]);
});

import { afterEach, describe, expect, it, vi } from "vitest";

import worker from "./index";

/**
 * These tests exist to pin the **security invariants**, not the happy path.
 *
 * Each one corresponds to a way this endpoint could be turned against the
 * Klaviyo account it holds a key for. A regression in any of them would still
 * subscribe people correctly, which is exactly why they need tests rather than
 * a manual check.
 */

const PRIVATE_KEY = "pk_not_a_real_key";
const LIST_ID = "XPJ8ic";

/**
 * The Durable Object is stubbed here. Its *rule* is tested exhaustively in
 * rate-limit-policy.test.ts, and the wiring between them is verified against
 * the deployed Worker — see vitest.config.ts for why not in-process.
 */
const testEnv = (allowed = true) => ({
  KLAVIYO_PRIVATE_KEY: PRIVATE_KEY,
  KLAVIYO_LIST_ID: LIST_ID,
  RATE_LIMITER: {
    idFromName: (name: string) => name,
    get: () => ({ limit: () => Promise.resolve({ success: allowed }) }),
  },
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://api.example/", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const stubKlaviyo = (response: Partial<Response>) => {
  const mock = vi.fn(() => Promise.resolve(response as Response));
  vi.stubGlobal("fetch", mock);
  return mock;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Env is supplied by the pool
const run = (request: Request, e: unknown = testEnv()) => worker.fetch(request, e as any);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("request shape", () => {
  it("rejects anything but POST", async () => {
    const res = await run(new Request("https://api.example/"));
    expect(res.status).toBe(405);
  });

  it("rejects a wrong content type before reading the body", async () => {
    const res = await run(post({ email: "a@b.co" }, { "content-type": "text/plain" }));
    expect(res.status).toBe(415);
  });

  it("rejects an oversized body", async () => {
    const res = await run(post(`{"email":"${"a".repeat(2000)}@b.co"}`));
    expect(res.status).toBe(413);
  });

  it("stops reading a chunked body past the limit instead of buffering it", async () => {
    // A stream with no end in sight: only a reader that gives up past the
    // limit can answer at all, so a 413 here proves the body was cut off. It
    // errors after sixteen chunks (four times the limit), so a reader that
    // waited for the end would fail the test rather than hang it.
    const chunk = new TextEncoder().encode("a".repeat(256));
    let pulls = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (++pulls > 16) throw new Error("read past the limit without giving up");
        controller.enqueue(chunk);
      },
    });
    const res = await run(
      new Request("https://api.example/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: endless,
        // Required by the fetch spec for a streaming body; not in the type yet.
        ...({ duplex: "half" } as object),
      }),
    );
    expect(res.status).toBe(413);
  });

  it("rejects malformed JSON without throwing", async () => {
    const res = await run(post("{not json"));
    expect(res.status).toBe(400);
  });
});

describe("validation", () => {
  it("rejects a bad address without contacting Klaviyo", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    const res = await run(post({ email: "ben@" }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid-email" });
    expect(klaviyo).not.toHaveBeenCalled();
  });

  it("rejects a non-string email", async () => {
    // Otherwise an object or array reaches the payload builder.
    const res = await run(post({ email: { toString: "gotcha" } }));
    expect(res.status).toBe(400);
  });
});

describe("rate limiting", () => {
  it("returns 429 without contacting Klaviyo", async () => {
    // The rule itself is covered in rate-limit-policy.test.ts; this only
    // checks the handler short-circuits before any upstream call.
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    const res = await run(post({ email: "ben@example-domain.co.uk" }), testEnv(false));

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ ok: false, reason: "rate-limited" });
    expect(klaviyo).not.toHaveBeenCalled();
  });
});

describe("rate limits per kind of request", () => {
  it("keeps review lookups and sign-ups in separate buckets", async () => {
    // The web app asks for reviews from its server, so its shoppers share an
    // address; their lookups mustn't use up anyone's sign-up allowance.
    const names: string[] = [];
    const e = {
      ...testEnv(),
      SHOPIFY_STORE_DOMAIN: "shop.example",
      JUDGEME_PRIVATE_TOKEN: "jm_private_not_real",
      RATE_LIMITER: {
        idFromName: (name: string) => name,
        get: (name: string) => ({
          limit: () => {
            names.push(name);
            return Promise.resolve({ success: true });
          },
        }),
      },
    };
    stubKlaviyo({ ok: true, status: 202 });
    const ip = { "CF-Connecting-IP": "203.0.113.7" };
    await run(
      new Request("https://api.example/reviews", {
        method: "POST",
        headers: { "content-type": "application/json", ...ip },
        body: JSON.stringify({ handle: "x" }),
      }),
      e,
    );
    await run(post({ email: "ben@example-domain.co.uk" }, ip), e);
    expect(names).toEqual(["reviews:203.0.113.7", "203.0.113.7"]);
  });
});

describe("⚠️ injection resistance", () => {
  it("ignores every field except email", async () => {
    /*
     * The single most important test here. A proxy that merged the request
     * body into the upstream payload would let any caller pick the destination
     * list, set arbitrary profile properties, or forge custom_source.
     */
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });

    await run(
      post({
        email: "ben@example-domain.co.uk",
        listId: "ATTACKER",
        data: { type: "evil" },
        custom_source: "spoofed",
        properties: { admin: true },
      }),
    );

    const [, init] = klaviyo.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(String(init.body)) as Record<string, never>;

    expect(JSON.stringify(sent)).not.toContain("ATTACKER");
    expect(JSON.stringify(sent)).not.toContain("spoofed");
    expect(JSON.stringify(sent)).not.toContain("admin");
  });

  it("always sends the list id from config", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    await run(post({ email: "ben@example-domain.co.uk", listId: "ATTACKER" }));

    const [, init] = klaviyo.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(String(init.body)) as {
      data: { relationships: { list: { data: { id: string } } } };
    };
    expect(sent.data.relationships.list.data.id).toBe(LIST_ID);
  });
});

describe("⚠️ information disclosure", () => {
  it("never returns Klaviyo's error body", async () => {
    // "List not found" is true information about our configuration. Handing it
    // to an anonymous caller turns this into a disclosure endpoint.
    const upstream = '{"errors":[{"detail":"List not found"}]}';
    stubKlaviyo({ ok: false, status: 400, text: () => Promise.resolve(upstream) });

    const res = await run(post({ email: "ben@example-domain.co.uk" }));
    const body = await res.text();

    expect(res.status).toBe(502);
    expect(body).not.toContain("List not found");
    expect(JSON.parse(body)).toEqual({ ok: false, reason: "rejected" });
  });

  it("never echoes the private key", async () => {
    stubKlaviyo({ ok: false, status: 401, text: () => Promise.resolve("bad key") });
    const res = await run(post({ email: "ben@example-domain.co.uk" }));
    expect(await res.text()).not.toContain(PRIVATE_KEY);
  });
});

describe("upstream call", () => {
  it("authenticates with the private key and pinned revision", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    await run(post({ email: "ben@example-domain.co.uk" }));

    const [url, init] = klaviyo.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;

    expect(url).toContain("/api/profile-subscription-bulk-create-jobs");
    expect(headers["Authorization"]).toBe(`Klaviyo-API-Key ${PRIVATE_KEY}`);
    expect(headers["content-type"]).toBe("application/vnd.api+json");
  });

  it("returns 202 on success", async () => {
    stubKlaviyo({ ok: true, status: 202 });
    const res = await run(post({ email: "ben@example-domain.co.uk" }));

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("⚠️ CORS", () => {
  it("sets no CORS headers, so browsers cannot use it cross-origin", async () => {
    // Deliberate. A native caller needs none, and their absence means an
    // application/json POST fails its preflight from any other origin.
    stubKlaviyo({ ok: true, status: 202 });
    const res = await run(post({ email: "ben@example-domain.co.uk" }));

    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("⚠️ writing a review: the reviewer is Shopify's answer, never the request", () => {
  const reviewEnv = (names: string[] = []) => ({
    ...testEnv(),
    SHOPIFY_STORE_DOMAIN: "shop.example",
    JUDGEME_PRIVATE_TOKEN: "jm_private_not_real",
    SHOPIFY_SHOP_ID: "100581966136",
    SHOPIFY_API_VERSION: "2026-04",
    RATE_LIMITER: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        limit: () => {
          names.push(name);
          return Promise.resolve({ success: true });
        },
      }),
    },
  });
  const write = (headers: Record<string, string> = {}) =>
    new Request("https://api.example/reviews/new", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        productId: "gid://shopify/Product/7",
        rating: 5,
        name: "Sam Taylor",
        email: "someone-else@example.com",
        body: "Good.",
      }),
    });

  it("refuses without a sign-in, before asking anyone", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const res = await run(write(), reviewEnv());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, reason: "signed-out" });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("sends Shopify's email, and limits per customer", async () => {
    const names: string[] = [];
    const upstream = vi.fn(async (url: string | URL) =>
      String(url).startsWith("https://shopify.com/")
        ? new Response(
            JSON.stringify({
              data: {
                customer: {
                  id: "gid://shopify/Customer/42",
                  emailAddress: { emailAddress: "sam@example.com" },
                  orders: {
                    nodes: [
                      {
                        lineItems: { nodes: [{ productId: "gid://shopify/Product/7" }] },
                      },
                    ],
                  },
                },
              },
            }),
          )
        : new Response("{}"),
    );
    vi.stubGlobal("fetch", upstream);
    const res = await run(
      write({ Authorization: "shcat_token", "CF-Connecting-IP": "203.0.113.7" }),
      reviewEnv(names),
    );
    expect(res.status).toBe(202);
    const [, init] = upstream.mock.calls[1] as unknown as [URL, RequestInit];
    expect(JSON.parse(String(init.body)).email).toBe("sam@example.com");
    expect(names).toEqual(["review-writer:42"]);
  });
});

describe("POST /back-in-stock (SHO-118)", () => {
  const BIS_KEY = "pk_back_in_stock_not_real";
  const bisEnv = { ...testEnv(), KLAVIYO_BACK_IN_STOCK_KEY: BIS_KEY };
  const postBis = (body: unknown) =>
    new Request("https://api.example/back-in-stock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const VARIANT = "gid://shopify/ProductVariant/52871790756152";

  it("subscribes the address to the variant with its own key, never the newsletter's", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    const response = await run(postBis({ email: "a@b.co", variant: VARIANT }), bisEnv);
    expect(response.status).toBe(202);

    const [url, init] = klaviyo.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://a.klaviyo.com/api/back-in-stock-subscriptions");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Klaviyo-API-Key ${BIS_KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.data.relationships.variant.data.id).toBe(
      "$shopify:::$default:::52871790756152",
    );
    expect(body.data.attributes.profile.data.attributes.email).toBe("a@b.co");
  });

  it.each(["Application/JSON", "application/json; charset=utf-8"])(
    "accepts a JSON content type written as %s",
    async (contentType) => {
      stubKlaviyo({ ok: true, status: 202 });
      const request = new Request("https://api.example/back-in-stock", {
        method: "POST",
        headers: { "content-type": contentType },
        body: JSON.stringify({ email: "a@b.co", variant: VARIANT }),
      });
      expect((await run(request, bisEnv)).status).toBe(202);
    },
  );

  it("refuses a media type that only contains application/json", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    const request = new Request("https://api.example/back-in-stock", {
      method: "POST",
      headers: { "content-type": "text/x-application/json" },
      body: JSON.stringify({ email: "a@b.co", variant: VARIANT }),
    });
    expect((await run(request, bisEnv)).status).toBe(415);
    expect(klaviyo).not.toHaveBeenCalled();
  });

  it.each([null, [], 7, "text"])(
    "rejects a JSON body that isn't an object (%j)",
    async (body) => {
      const klaviyo = stubKlaviyo({ ok: true, status: 202 });
      const response = await run(postBis(body), bisEnv);
      expect(response.status).toBe(400);
      expect(klaviyo).not.toHaveBeenCalled();
    },
  );

  it("reads only email and variant: no list, no consent, nothing else forwarded", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    await run(
      postBis({
        email: "a@b.co",
        variant: VARIANT,
        list: "X",
        channels: ["SMS"],
        admin: true,
      }),
      bisEnv,
    );
    const body = JSON.parse(
      (klaviyo.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.data.attributes.channels).toEqual(["EMAIL"]);
    expect(JSON.stringify(body)).not.toContain('"X"');
    expect(JSON.stringify(body)).not.toContain("admin");
  });

  it("rejects a bad address or variant without contacting Klaviyo", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    expect((await run(postBis({ email: "nope", variant: VARIANT }), bisEnv)).status).toBe(
      400,
    );
    expect(
      (await run(postBis({ email: "a@b.co", variant: "not-a-variant" }), bisEnv)).status,
    ).toBe(400);
    expect((await run(postBis({ email: "a@b.co" }), bisEnv)).status).toBe(400);
    expect(klaviyo).not.toHaveBeenCalled();
  });

  it("answers 503 until its key is set, and the newsletter route still works", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    expect((await run(postBis({ email: "a@b.co", variant: VARIANT }))).status).toBe(503);
    expect(klaviyo).not.toHaveBeenCalled();
    expect((await run(post({ email: "a@b.co" }))).status).toBe(202);
  });

  it("is rate limited like the newsletter route", async () => {
    const klaviyo = stubKlaviyo({ ok: true, status: 202 });
    const limited = { ...testEnv(false), KLAVIYO_BACK_IN_STOCK_KEY: BIS_KEY };
    expect(
      (await run(postBis({ email: "a@b.co", variant: VARIANT }), limited)).status,
    ).toBe(429);
    expect(klaviyo).not.toHaveBeenCalled();
  });

  it("never returns Klaviyo's error body or the key", async () => {
    stubKlaviyo({
      ok: false,
      status: 400,
      text: () => Promise.resolve("Variant not found in catalog"),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await run(postBis({ email: "a@b.co", variant: VARIANT }), bisEnv);
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain("Variant not found");
    expect(text).not.toContain(BIS_KEY);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { cachedReviews, listReviews, toPublicReview, type ReviewsEnv } from "./reviews";

const env: ReviewsEnv = {
  SHOPIFY_STORE_DOMAIN: "shop.example",
  JUDGEME_PRIVATE_TOKEN: "jm_private_not_real",
};

/** A Judge.me review as the API returns it, private fields included. */
const judgemeReview = (overrides: Record<string, unknown> = {}) => ({
  id: 101,
  title: "Easy to take",
  body: "Small capsules, no aftertaste.",
  rating: 5,
  product_external_id: "10940384149816",
  source: "web",
  curated: "ok",
  published: true,
  hidden: false,
  verified: "buyer",
  reviewer_name_format: "last_initial",
  created_at: "2026-10-01T09:00:00Z",
  pictures: [
    {
      hidden: false,
      urls: {
        small: "https://pub-images.judge.me/judgeme/s.jpg",
        huge: "https://pub-images.judge.me/judgeme/h.jpg",
      },
    },
  ],
  reviewer: {
    id: 9,
    external_id: "8812345678",
    email: "sam@formulate.example",
    name: "Sam Taylor",
    phone: "+447700900123",
    accepts_marketing: true,
    tags: "",
  },
  ...overrides,
});

const stub = (
  opts: { product?: [number, unknown]; reviews?: [number, unknown] } = {},
) => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: URL | string) => {
      const url = String(input);
      calls.push(url);
      const [status, body] = url.includes("/products/-1")
        ? (opts.product ?? [200, { product: { id: 555, handle: "magnesium-glycinate" } }])
        : (opts.reviews ?? [
            200,
            { current_page: 1, per_page: 10, reviews: [judgemeReview()] },
          ]);
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    }),
  );
  return calls;
};

const body = (data: unknown) => JSON.stringify(data);

afterEach(() => vi.unstubAllGlobals());

describe("⚠️ what leaves the Worker", () => {
  it("copies out only the public fields: no email, phone, marketing status or full name", async () => {
    stub();
    const result = await listReviews(env, body({ handle: "magnesium-glycinate" }));
    expect(result.body).toEqual({
      ok: true,
      page: 1,
      hasMore: false,
      reviews: [
        {
          id: 101,
          rating: 5,
          title: "Easy to take",
          body: "Small capsules, no aftertaste.",
          author: "Sam T.",
          createdAt: "2026-10-01T09:00:00Z",
          verifiedBuyer: true,
          pictures: ["https://pub-images.judge.me/judgeme/h.jpg"],
          sample: false,
        },
      ],
    });
    const text = JSON.stringify(result.body);
    for (const leak of [
      "sam@formulate.example",
      "+447700900123",
      "Taylor",
      "accepts_marketing",
      "8812345678",
    ]) {
      expect(text, leak).not.toContain(leak);
    }
  });

  it("never sends the private token anywhere but Judge.me", async () => {
    const calls = stub();
    await listReviews(env, body({ handle: "magnesium-glycinate" }));
    for (const url of calls) expect(new URL(url).host).toBe("judge.me");
  });

  it("drops unpublished, hidden and spam reviews, and invalid ratings", () => {
    expect(toPublicReview(judgemeReview({ published: false }))).toBeNull();
    expect(toPublicReview(judgemeReview({ hidden: true }))).toBeNull();
    expect(toPublicReview(judgemeReview({ curated: "spam" }))).toBeNull();
    expect(toPublicReview(judgemeReview({ rating: 7 }))).toBeNull();
  });

  it("marks samples by an example.com/.org/.net email too, which no real customer has", () => {
    for (const email of ["demo@example.com", "a@EXAMPLE.org ", "x@example.net"]) {
      expect(
        toPublicReview(judgemeReview({ reviewer: { name: "Demo", email } }))?.sample,
        email,
      ).toBe(true);
    }
    expect(
      toPublicReview(
        judgemeReview({ reviewer: { name: "Sam", email: "sam@examples.com" } }),
      )?.sample,
    ).toBe(false);
  });

  it("marks reviews tagged as samples, so every surface labels them", () => {
    expect(
      toPublicReview(
        judgemeReview({ reviewer: { name: "Demo Reviewer", tags: "sample, demo" } }),
      )?.sample,
    ).toBe(true);
  });

  it("shows a picture only when Judge.me says it isn't hidden", () => {
    const urls = { huge: "https://pub-images.judge.me/judgeme/h.jpg" };
    const shown = (hidden: unknown) =>
      toPublicReview(judgemeReview({ pictures: [{ hidden, urls }] }))?.pictures;
    expect(shown(false)).toEqual([urls.huge]);
    for (const hidden of [true, undefined, null, "false", 0]) {
      expect(shown(hidden), String(hidden)).toEqual([]);
    }
  });

  it("only passes on https picture URLs", () => {
    expect(
      toPublicReview(
        judgemeReview({
          pictures: [{ hidden: false, urls: { huge: "javascript:alert(1)" } }],
        }),
      )?.pictures,
    ).toEqual([]);
  });
});

describe("verified buyers", () => {
  it("counts the statuses that mean a purchase, and nothing else", () => {
    for (const verified of ["buyer", "verified-purchase", "confirmed-buyer"]) {
      expect(toPublicReview(judgemeReview({ verified }))?.verifiedBuyer).toBe(true);
    }
    // Signed in isn't the same as bought it.
    for (const verified of ["customer-account", "email", "nothing", "not-yet", "nope"]) {
      expect(toPublicReview(judgemeReview({ verified }))?.verifiedBuyer).toBe(false);
    }
  });

  it("rejects a page that isn't a number, rather than throwing", async () => {
    expect(
      await listReviews(env, JSON.stringify({ handle: "x", page: { toString: null } })),
    ).toEqual({
      status: 400,
      body: { ok: false, reason: "rejected" },
    });
  });
});

describe("⚠️ a reviewer's name", () => {
  const author = (overrides: Record<string, unknown>) =>
    toPublicReview(judgemeReview(overrides))?.author;

  it("is shown as they asked", () => {
    for (const [format, shown] of [
      ["", "Sam T."],
      ["last_initial", "Sam T."],
      ["all_initials", "S.T."],
      ["anonymous", "Anonymous"],
    ] as const) {
      expect(author({ reviewer_name_format: format })).toBe(shown);
    }
  });

  it("isn't shown when Judge.me doesn't say what they asked for", () => {
    for (const format of [undefined, null, "something_new", "constructor", 1]) {
      expect(author({ reviewer_name_format: format })).toBe("Anonymous");
    }
  });

  it("is shown on our own samples, whose writers are made up", () => {
    const reviewer = { name: "Priya Shah", email: "priya@example.com" };
    expect(author({ reviewer_name_format: undefined, reviewer })).toBe("Priya S.");
  });
});

describe("odd shapes from Judge.me", () => {
  it("copes with missing names, pictures, body and dates", () => {
    const shown = toPublicReview({
      rating: 4,
      curated: "ok",
      body: 42,
      created_at: null,
      verified: "nope",
      pictures: "not a list",
      reviewer: { name: "   " },
    });
    expect(shown).toMatchObject({
      rating: 4,
      body: "",
      createdAt: "",
      verifiedBuyer: false,
      pictures: [],
      author: "Anonymous",
    });
  });

  it("shortens a one-word name as is, and takes any picture size there is", () => {
    const shown = toPublicReview(
      judgemeReview({
        reviewer: { name: "Sam" },
        verified: "verified-purchase",
        pictures: [
          {
            hidden: false,
            urls: { original: "https://pub-images.judge.me/judgeme/o.jpg" },
          },
          { urls: {} },
          null,
        ],
      }),
    );
    expect(shown?.author).toBe("Sam");
    expect(shown?.verifiedBuyer).toBe(true);
    expect(shown?.pictures).toEqual(["https://pub-images.judge.me/judgeme/o.jpg"]);
  });
});

describe("requests", () => {
  it("resolves the handle, then lists that product's reviews, ten a page", async () => {
    const calls = stub();
    await listReviews(env, body({ handle: "magnesium-glycinate", page: 2 }));
    const lookup = new URL(calls[0] ?? "");
    expect(lookup.pathname).toBe("/api/v1/products/-1");
    expect(lookup.searchParams.get("handle")).toBe("magnesium-glycinate");
    const list = new URL(calls[1] ?? "");
    expect(Object.fromEntries(list.searchParams)).toMatchObject({
      shop_domain: "shop.example",
      product_id: "555",
      page: "2",
      per_page: "10",
    });
  });

  it("rejects handles and pages that aren't plainly valid, without calling Judge.me", async () => {
    const calls = stub();
    for (const bad of [
      { handle: "../admin" },
      { handle: "x?api_token=steal" },
      { handle: "" },
      { handle: "ok", page: 0 },
      { handle: "ok", page: "2; drop" },
    ]) {
      expect((await listReviews(env, body(bad))).status).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it("answers an empty list for a product Judge.me hasn't seen", async () => {
    stub({ product: [404, {}] });
    expect((await listReviews(env, body({ handle: "new-product" }))).body).toEqual({
      ok: true,
      reviews: [],
      page: 1,
      hasMore: false,
    });
  });

  it("says when there may be more", async () => {
    stub({
      reviews: [
        200,
        { reviews: Array.from({ length: 10 }, (_, i) => judgemeReview({ id: i })) },
      ],
    });
    // The last page a caller can ask for isn't always the end of the list.
    for (const page of [1, 100]) {
      expect((await listReviews(env, body({ handle: "x", page }))).body).toMatchObject({
        page,
        hasMore: true,
      });
    }
  });

  it("answers 503 without the token, and 502 (no Judge.me body) when it fails", async () => {
    const calls = stub({ reviews: [500, { error: "internal detail" }] });
    expect(
      await listReviews(
        { ...env, JUDGEME_PRIVATE_TOKEN: undefined },
        body({ handle: "x" }),
      ),
    ).toEqual({ status: 503, body: { ok: false, reason: "not-configured" } });
    expect(calls).toEqual([]);
    const failed = await listReviews(env, body({ handle: "x" }));
    expect(failed).toEqual({ status: 502, body: { ok: false, reason: "unavailable" } });
  });
});

describe("when Judge.me fails", () => {
  it("answers a generic 502 when the request itself fails, without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("network down"))),
    );
    expect(await listReviews(env, body({ handle: "x" }))).toEqual({
      status: 502,
      body: { ok: false, reason: "unavailable" },
    });
  });

  it("gives up on a slow Judge.me with a timeout signal", async () => {
    const fetch = vi.fn((_input: URL | string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return Promise.reject(new DOMException("timed out", "TimeoutError"));
    });
    vi.stubGlobal("fetch", fetch);
    expect((await listReviews(env, body({ handle: "x" }))).status).toBe(502);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("treats a body that isn't JSON (a proxy's error page) as a failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>Bad gateway</html>", { status: 200 })),
    );
    expect((await listReviews(env, body({ handle: "x" }))).status).toBe(502);
  });
});

describe("⚠️ what the store withholds", () => {
  it("shows only approved reviews, unless the store auto-publishes", () => {
    const awaiting = judgemeReview({ curated: "not-yet", published: undefined });
    expect(toPublicReview(awaiting)).toBeNull();
    expect(toPublicReview(awaiting, { autoPublish: true })).not.toBeNull();
    expect(
      toPublicReview(judgemeReview({ curated: "spam" }), { autoPublish: true }),
    ).toBeNull();
    expect(toPublicReview(judgemeReview({ curated: undefined }))).toBeNull();
  });

  it("never passes on a picture the merchant hid", () => {
    const shown = toPublicReview(
      judgemeReview({
        pictures: [
          {
            hidden: true,
            urls: { huge: "https://pub-images.judge.me/judgeme/hidden.jpg" },
          },
          {
            hidden: false,
            urls: { huge: "https://pub-images.judge.me/judgeme/shown.jpg" },
          },
        ],
      }),
    );
    expect(shown?.pictures).toEqual(["https://pub-images.judge.me/judgeme/shown.jpg"]);
  });

  it("reads sample tags as Judge.me's array, or an older comma list", () => {
    const tagged = (tags: unknown) =>
      toPublicReview(
        judgemeReview({ reviewer: { name: "Sam", email: "sam@shop.test", tags } }),
      )?.sample;
    expect(tagged(["Sample"])).toBe(true);
    expect(tagged("vip, sample")).toBe(true);
    expect(tagged(["vip", 3])).toBe(false);
  });

  it("counts semi-verified and admin reviews as verified", () => {
    for (const verified of ["semi-verified-purchase", "admin"]) {
      expect(toPublicReview(judgemeReview({ verified }))?.verifiedBuyer).toBe(true);
    }
  });
});

describe("cachedReviews and the rate limit", () => {
  it("rejects a bad lookup before the cache or the limit", async () => {
    const allow = vi.fn(() => Promise.resolve(true));
    for (const lookup of [
      { handle: "x", page: true },
      { handle: "Not A Handle!" },
      "nope",
    ]) {
      expect((await cachedReviews(env, body(lookup), allow)).status).toBe(400);
    }
    expect(allow).not.toHaveBeenCalled();
  });

  /** A Cache stub holding whatever was put, keyed by URL. */
  const stubCache = () => {
    const entries = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        match: (key: Request) => Promise.resolve(entries.get(key.url)?.clone()),
        put: (key: Request, value: Response) => {
          entries.set(key.url, value);
          return Promise.resolve();
        },
      },
    });
  };

  it("asks the limiter only on a miss, and answers 429 without calling Judge.me", async () => {
    stubCache();
    const calls = stub();
    const allow = vi.fn(() => Promise.resolve(false));
    expect(await cachedReviews(env, body({ handle: "x" }), allow)).toEqual({
      status: 429,
      body: { ok: false, reason: "rate-limited" },
    });
    expect(allow).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });

  it("⚠️ doesn't reuse an answer cached under another publishing setting", async () => {
    stubCache();
    stub();
    await cachedReviews({ ...env, JUDGEME_AUTO_PUBLISH: "true" }, body({ handle: "x" }));
    const calls = stub();
    await cachedReviews(env, body({ handle: "x" }));
    expect(calls.length).toBeGreaterThan(0);
  });

  it("still answers when the cache refuses the copy", async () => {
    const put = vi.fn(() => Promise.reject(new Error("cache is full")));
    vi.stubGlobal("caches", {
      default: { match: () => Promise.resolve(undefined), put },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    stub();
    const answer = await cachedReviews(env, body({ handle: "x" }));
    expect(put).toHaveBeenCalledOnce();
    expect(answer.status).toBe(200);
    expect(answer.body.ok).toBe(true);
  });

  it("serves a cached answer without charging the limit", async () => {
    stubCache();
    stub();
    await cachedReviews(env, body({ handle: "x" }));
    const allow = vi.fn(() => Promise.resolve(false));
    const again = await cachedReviews(env, body({ handle: "x" }), allow);
    expect(again.status).toBe(200);
    expect(allow).not.toHaveBeenCalled();
  });
});

/**
 * Product reviews from Judge.me (v1, chosen 2026-10-09), for web and the app.
 *
 *   POST /reviews  { "handle": "magnesium-glycinate", "page": 1 }
 *
 * Public and read-only: anyone may read a product's published reviews, the
 * same as on Judge.me's own widget. The Worker exists so the **private** token
 * never reaches a browser or an app bundle (Judge.me can't regenerate it if it
 * leaks; only their support can), and so the response can be cut down.
 *
 * ⚠️ Judge.me's review objects carry the reviewer's email, phone and marketing
 * status. Only the fields in `PublicReview` (packages/shopify reviews.ts) are
 * copied out, by name, and the name itself is shortened to "Sam T.". Never
 * return a Judge.me object as it arrived.
 */

export interface ReviewsEnv {
  /** Plain var: the store's *.myshopify.com domain, Judge.me's shop key. */
  readonly SHOPIFY_STORE_DOMAIN: string;
  /** Secret. Judge.me → Settings → Integrations → View API tokens → private. */
  readonly JUDGEME_PRIVATE_TOKEN?: string;
  /** Test overrides only. */
  readonly JUDGEME_API_URL?: string;
  /**
   * Plain var: "true" when the store auto-publishes reviews in Judge.me, so a
   * review not yet moderated (`curated: "not-yet"`) is already public. Unset,
   * only approved reviews are shown.
   */
  readonly JUDGEME_AUTO_PUBLISH?: string;
}

const JUDGEME_API = "https://judge.me/api/v1";
const PER_PAGE = 10;
/** Reviews change rarely; ten minutes keeps Judge.me calls low and pages fast. */
const CACHE_SECONDS = 600;

/** Product handles: what Shopify allows, nothing that could reshape a URL. */
const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;

/** Matches PublicReview in packages/shopify/src/reviews.ts. */
interface PublicReview {
  readonly id: number;
  readonly rating: number;
  readonly title: string | null;
  readonly body: string;
  readonly author: string;
  readonly createdAt: string;
  readonly verifiedBuyer: boolean;
  readonly pictures: readonly string[];
  readonly sample: boolean;
}

type ReviewsResult =
  | {
      readonly status: number;
      readonly body: {
        readonly ok: true;
        readonly reviews: readonly PublicReview[];
        readonly page: number;
        readonly hasMore: boolean;
      };
    }
  | {
      readonly status: number;
      readonly body: {
        readonly ok: false;
        readonly reason: "rejected" | "not-configured" | "unavailable" | "rate-limited";
      };
    };

const fail = (
  status: number,
  reason: "rejected" | "not-configured" | "unavailable" | "rate-limited",
): ReviewsResult => ({ status, body: { ok: false, reason } });

/** How a name is shown for each format a reviewer can ask for (Judge.me v1). */
const NAME_FORMATS: Record<string, (first: string, last: string) => string> = {
  // Judge.me's default is the full name; "Sam T." is as much as this shop shows.
  "": (first, last) => (last ? `${first} ${last}.` : first),
  last_initial: (first, last) => (last ? `${first} ${last}.` : first),
  all_initials: (first, last) => `${first[0]?.toUpperCase()}.${last ? `${last}.` : ""}`,
};

/**
 * "Sam Taylor" → "Sam T.", "S.T." or "Anonymous", as the reviewer asked.
 *
 * ⚠️ Judge.me lets a reviewer hide their name, but its schema documents that
 * choice only for creating a review, not for reading one. So when a review
 * doesn't say how its writer wants to be named, they aren't. A sample's writer
 * is made up, so it needs no such care.
 */
const displayName = (name: unknown, format: unknown): string => {
  const parts = (typeof name === "string" ? name : "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const show =
    typeof format === "string" && Object.hasOwn(NAME_FORMATS, format)
      ? NAME_FORMATS[format]
      : undefined;
  const [first, ...rest] = parts;
  return first && show ? show(first, rest.at(-1)?.[0]?.toUpperCase() ?? "") : "Anonymous";
};

/**
 * Sample reviews written for the demo store are shown as samples everywhere
 * (the DMCC Act 2024 makes presenting invented reviews as genuine unlawful).
 *
 * Two signals, either enough: the reviewer is tagged `sample` in Judge.me, or
 * their email is at one of the reserved example domains (RFC 2606), which no
 * real customer can have. The second matters because Judge.me's create-review
 * API can't set tags, so samples created through it carry an example address.
 */
const SAMPLE_EMAIL = /@example\.(com|org|net)$/i;

/** Judge.me's v1 reviewer tags are an array; older payloads used a comma list. */
const tagsOf = (tags: unknown): string[] =>
  (Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(",") : [])
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) => tag.trim().toLowerCase());

const isSample = (reviewer: Record<string, unknown> | undefined): boolean =>
  tagsOf(reviewer?.tags).includes("sample") ||
  (typeof reviewer?.email === "string" && SAMPLE_EMAIL.test(reviewer.email.trim()));

const pictureUrls = (pictures: unknown): string[] =>
  (Array.isArray(pictures) ? pictures : []).flatMap((picture) => {
    // ⚠️ A picture the merchant hid is withheld from the store, though its
    // review is shown. Judge.me always says which, so anything unclear is
    // treated as hidden.
    if ((picture as { hidden?: unknown } | null)?.hidden !== false) return [];
    const urls = (picture as { urls?: Record<string, unknown> })?.urls ?? {};
    const url = urls.huge ?? urls.original ?? urls.compact ?? Object.values(urls)[0];
    return typeof url === "string" && url.startsWith("https://") ? [url] : [];
  });

/**
 * Judge.me's statuses that count as a verified buyer (v1 `verified`).
 *
 * `customer-account` is left out on purpose, though Judge.me calls it verified:
 * it means only that the reviewer was signed in to a Shopify customer account,
 * not that they bought the product, and the badge says "Verified buyer".
 * https://judge.me/help/en/articles/8403775-verified-status-of-judge-me-reviews
 */
const VERIFIED = new Set([
  "buyer",
  "verified-purchase",
  "confirmed-buyer",
  "semi-verified-purchase",
  "admin",
]);

/**
 * ⚠️ Whether the store shows this review: what Judge.me's own widget shows.
 * Not hidden or spam, and approved (`curated: "ok"`); a review awaiting
 * moderation (`"not-yet"`) only when the store auto-publishes. `published`
 * isn't in Judge.me's v1 schema, so it's only ever a further "no".
 */
const isPublic = (review: Record<string, unknown>, autoPublish: boolean): boolean =>
  review.hidden !== true &&
  review.published !== false &&
  (review.curated === "ok" || (autoPublish && review.curated === "not-yet"));

/** The fields a page may show, and only those. Exported for tests. */
export const toPublicReview = (
  review: Record<string, unknown>,
  { autoPublish = false }: { readonly autoPublish?: boolean } = {},
): PublicReview | null => {
  const rating = Number(review.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  if (!isPublic(review, autoPublish)) return null;
  const reviewer = review.reviewer as Record<string, unknown> | undefined;
  const sample = isSample(reviewer);
  return {
    id: Number(review.id),
    rating,
    title:
      typeof review.title === "string" && review.title.trim()
        ? review.title.trim()
        : null,
    body: typeof review.body === "string" ? review.body.trim() : "",
    author: displayName(
      reviewer?.name,
      review.reviewer_name_format ??
        reviewer?.reviewer_name_format ??
        (sample ? "" : null),
    ),
    createdAt: typeof review.created_at === "string" ? review.created_at : "",
    verifiedBuyer: VERIFIED.has(String(review.verified)),
    pictures: pictureUrls(review.pictures),
    sample,
  };
};

/** How long one Judge.me call may take before the Worker gives up. */
const JUDGEME_TIMEOUT_MS = 5000;

const judgeme = async (env: ReviewsEnv, path: string, params: Record<string, string>) => {
  const url = new URL(`${env.JUDGEME_API_URL ?? JUDGEME_API}${path}`);
  url.search = new URLSearchParams({
    shop_domain: env.SHOPIFY_STORE_DOMAIN,
    api_token: env.JUDGEME_PRIVATE_TOKEN ?? "",
    ...params,
  }).toString();
  // A network failure or a slow Judge.me becomes a status the callers already
  // map to a generic 502, never an exception (an unstructured 500) or a
  // request held open. 504 is never a real Judge.me status they act on.
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(JUDGEME_TIMEOUT_MS),
    });
    return {
      status: response.status,
      body: (await response.json().catch(() => null)) as Record<string, unknown> | null,
    };
  } catch (error) {
    console.error("reviews: Judge.me request failed", (error as Error).name);
    return { status: 504, body: null };
  }
};

/** The last page a caller may ask for; storefronts stop here too. */
const MAX_PAGE = 100;

/**
 * A lookup: a handle and a page from 1 to MAX_PAGE, or null. Checked once,
 * before the cache and before the rate limit is charged.
 */
const parseLookup = (raw: string): { handle: string; page: number } | null => {
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!input || typeof input !== "object") return null;
  const { handle, page } = input as { handle?: unknown; page?: unknown };
  if (typeof handle !== "string" || !HANDLE.test(handle)) return null;
  // Only a number or numeric text: Number() on an object can throw, and on
  // `true` gives 1.
  const pageNumber =
    page === undefined
      ? 1
      : typeof page === "number" || typeof page === "string"
        ? Number(page)
        : NaN;
  return Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= MAX_PAGE
    ? { handle, page: pageNumber }
    : null;
};

export const listReviews = async (
  env: ReviewsEnv,
  raw: string,
): Promise<ReviewsResult> => {
  const lookup = parseLookup(raw);
  if (!lookup) return fail(400, "rejected");
  const { handle, page: pageNumber } = lookup;
  if (!env.JUDGEME_PRIVATE_TOKEN) {
    console.error("reviews: JUDGEME_PRIVATE_TOKEN is not set");
    return fail(503, "not-configured");
  }

  // Judge.me keys reviews by its own product id, so the handle is resolved
  // first. A product it hasn't seen yet has no reviews: not an error.
  const product = await judgeme(env, "/products/-1", { handle });
  if (product.status === 404) {
    return {
      status: 200,
      body: { ok: true, reviews: [], page: pageNumber, hasMore: false },
    };
  }
  const productId = (product.body?.product as { id?: unknown } | undefined)?.id;
  if (product.status !== 200 || typeof productId !== "number") {
    console.error("judge.me product lookup failed", { status: product.status });
    return fail(502, "unavailable");
  }

  const list = await judgeme(env, "/reviews", {
    product_id: String(productId),
    page: String(pageNumber),
    per_page: String(PER_PAGE),
  });
  const reviews = list.body?.reviews;
  if (list.status !== 200 || !Array.isArray(reviews)) {
    console.error("judge.me reviews failed", { status: list.status });
    return fail(502, "unavailable");
  }

  return {
    status: 200,
    body: {
      ok: true,
      reviews: reviews.flatMap((review) => {
        const shown = toPublicReview(review as Record<string, unknown>, {
          autoPublish: env.JUDGEME_AUTO_PUBLISH === "true",
        });
        return shown ? [shown] : [];
      }),
      page: pageNumber,
      // A full page means there may be another; Judge.me doesn't say. True at
      // MAX_PAGE too, where a caller can't ask for more but shouldn't take
      // what it has for the whole list.
      hasMore: reviews.length === PER_PAGE,
    },
  };
};

/**
 * `listReviews` behind Cloudflare's cache, keyed by handle and page, so a
 * popular product page doesn't call Judge.me on every view. Errors aren't
 * cached. `caches` doesn't exist outside Workers (tests), so it's optional.
 */
/**
 * `allowUpstream` is asked only on a cache miss, just before Judge.me would be
 * called: a cached answer costs nothing, so it isn't rate limited.
 */
export const cachedReviews = async (
  env: ReviewsEnv,
  raw: string,
  allowUpstream: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<ReviewsResult> => {
  // Rejected before the cache or the limit: a bad lookup costs nothing and
  // can't spend the allowance.
  const lookup = parseLookup(raw);
  if (!lookup) return fail(400, "rejected");
  const store = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  // The publishing setting too: turning it off mustn't leave reviews that were
  // still awaiting moderation in the cache.
  const policy = env.JUDGEME_AUTO_PUBLISH === "true" ? "auto" : "approved";
  const key = new Request(
    `https://reviews.cache/${lookup.handle}?page=${lookup.page}&policy=${policy}`,
  );

  if (store) {
    const hit = await store.match(key);
    if (hit)
      return {
        status: 200,
        body: (await hit.json()) as ReviewsResult["body"],
      } as ReviewsResult;
  }
  if (!(await allowUpstream())) return fail(429, "rate-limited");
  const result = await listReviews(env, raw);
  if (store && result.body.ok) {
    // The reviews are already in hand: failing to keep a copy isn't a failure.
    try {
      await store.put(
        key,
        new Response(JSON.stringify(result.body), {
          headers: { "cache-control": `max-age=${CACHE_SECONDS}` },
        }),
      );
    } catch (error) {
      console.error("reviews: cache write failed", (error as Error).name);
    }
  }
  return result;
};

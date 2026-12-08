import { ACCOUNT_IP_LIMIT, LIMIT } from "./rate-limit-policy";
import type { RateLimiter } from "./rate-limiter";

export { RateLimiter } from "./rate-limiter";

import { deleteAccount, previewDeletion, type DeletionEnv } from "./account-deletion";
import { handleProxyDeletion, type AppProxyEnv } from "./app-proxy";
import { actOnSubscription } from "./subscription-actions";
import { listSubscriptions } from "./subscriptions";

import {
  KLAVIYO_REVISION,
  SERVER_BACK_IN_STOCK_URL,
  SERVER_SUBSCRIBE_URL,
  backInStockPayload,
  catalogVariantId,
  isPlausibleEmail,
  serverSubscriptionPayload,
} from "@formulate/analytics";

/**
 * Klaviyo consent proxy.
 *
 * The mobile app cannot record marketing consent itself. Klaviyo's React
 * Native SDK has no consent API — `Profile` carries no subscriptions field and
 * there is no subscribe method — and the client-side `/client/subscriptions/`
 * endpoint is unreachable from a native app, where Cloudflare answers with a
 * 403 HTML interstitial rather than a Klaviyo response. Klaviyo's own in-app
 * forms cannot collect consent yet either.
 *
 * That leaves a server call with a private key, which is also what Klaviyo's
 * documentation prescribes. See docs/adr/0007.
 *
 * ⚠️ This service is a **public, unauthenticated endpoint holding a
 * credential**. Everything below follows from that. The threat is not someone
 * stealing the key — it is someone borrowing this worker's authority without
 * ever needing it.
 */

interface Env extends AppProxyEnv {
  /** Set with `wrangler secret put`. Never in `vars`, never in the repo. */
  readonly KLAVIYO_PRIVATE_KEY: string;
  readonly KLAVIYO_LIST_ID: string;
  /**
   * For `POST /back-in-stock` (SHO-118): a separate key with catalogs:write
   * and profiles:write, so each key can do only its own job. Optional: until
   * it's set, that route answers 503 and the newsletter is unaffected.
   */
  readonly KLAVIYO_BACK_IN_STOCK_KEY?: string;
  /**
   * One Durable Object per IP. Not Cloudflare's `ratelimits` binding — see
   * src/rate-limiter.ts for why that one was removed.
   */
  readonly RATE_LIMITER: DurableObjectNamespace<RateLimiter>;
}

/**
 * Generous for a form submission, tight for anything constructing a payload.
 * Read before parsing, so a large body is rejected rather than buffered.
 */
const MAX_BODY_BYTES = 1024;

/**
 * The signed-in routes, exactly. Only these get the looser per-IP backstop
 * (they're called from web's server, one IP for every customer) and then a
 * per-customer limit. Any other /account/ path is a 404.
 */
const ACCOUNT_ROUTES = new Set([
  "/account/subscriptions",
  "/account/subscriptions/action",
  "/account/deletion/preview",
  "/account/deletion",
]);

/**
 * The only outcomes a caller ever sees.
 *
 * ⚠️ Klaviyo's error bodies describe the account — a wrong list id says "List
 * not found", which tells a prober something true about our configuration.
 * Forwarding upstream errors would turn this into an information-disclosure
 * endpoint.
 *
 * Note this is the exact opposite of what the client surfaces do, where
 * surfacing Klaviyo's error body was the right call and saved hours of
 * debugging. The code would be identical; the recipient is not. Error
 * verbosity should scale with the trust of whoever receives it.
 */
type Outcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "invalid-email" | "rate-limited" | "rejected";
    };

const json = (body: Outcome, status: number): Response => respond(body, status);

/** Any JSON body, with the same headers (and the same reasons for them). */
const respond = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      /*
       * ⚠️ No CORS headers, deliberately. Do not add them.
       *
       * A native app is not subject to CORS, so this endpoint's only intended
       * caller needs none. Their absence means a browser cannot use this
       * endpoint from another origin: an `application/json` POST requires a
       * preflight, and the preflight fails without `Access-Control-Allow-Origin`.
       *
       * That is a free control. Adding permissive CORS to "fix" a problem
       * nobody has would hand every website on the internet a working
       * subscribe endpoint pointed at our list.
       */
      "cache-control": "no-store",
    },
  });

/**
 * `POST /back-in-stock`: Klaviyo emails `email` once when `variant` (a
 * Storefront gid or numeric id) is back in stock. Not a marketing
 * subscription: no list, no consent. The same rules as the newsletter route:
 * two fields read, the payload built here, Klaviyo's errors never returned.
 */
const backInStock = async (raw: string, env: Env): Promise<Response> => {
  let body: { email?: unknown; variant?: unknown };
  try {
    const parsed: unknown = JSON.parse(raw);
    // `null`, an array or a number parses fine but can't be destructured.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ ok: false, reason: "rejected" }, 400);
    }
    body = parsed as typeof body;
  } catch {
    return json({ ok: false, reason: "rejected" }, 400);
  }

  const { email, variant } = body;
  if (typeof email !== "string" || !isPlausibleEmail(email)) {
    return json({ ok: false, reason: "invalid-email" }, 400);
  }
  const variantId =
    typeof variant === "string" || typeof variant === "number"
      ? catalogVariantId(variant)
      : null;
  if (!variantId) return json({ ok: false, reason: "rejected" }, 400);

  if (!env.KLAVIYO_BACK_IN_STOCK_KEY) {
    console.error("back-in-stock: KLAVIYO_BACK_IN_STOCK_KEY is not set");
    return json({ ok: false, reason: "rejected" }, 503);
  }

  const response = await fetch(SERVER_BACK_IN_STOCK_URL, {
    method: "POST",
    headers: {
      Authorization: `Klaviyo-API-Key ${env.KLAVIYO_BACK_IN_STOCK_KEY}`,
      "content-type": "application/vnd.api+json",
      revision: KLAVIYO_REVISION,
    },
    body: JSON.stringify(backInStockPayload({ email, variantId })),
  });

  if (!response.ok) {
    console.error("klaviyo back-in-stock failed", {
      status: response.status,
      detail: (await response.text()).slice(0, 500),
    });
    return json({ ok: false, reason: "rejected" }, 502);
  }
  return json({ ok: true }, 202);
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") {
      return json({ ok: false, reason: "rejected" }, 405);
    }

    // Rejected before the body is read. An attacker should not be able to make
    // us buffer or parse anything by being wrong about the content type.
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return json({ ok: false, reason: "rejected" }, 415);
    }

    // The theme's account deletion, through Shopify's app proxy
    // (src/app-proxy.ts). Before the IP limit: every proxied request comes
    // from Shopify's servers, so it's limited per customer instead.
    const url = new URL(request.url);
    if (url.pathname.startsWith("/proxy/")) {
      if (
        url.pathname !== "/proxy/account/deletion/preview" &&
        url.pathname !== "/proxy/account/deletion"
      ) {
        return json({ ok: false, reason: "rejected" }, 404);
      }
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) {
        return json({ ok: false, reason: "rejected" }, 413);
      }
      const { status, body } = await handleProxyDeletion(
        env,
        url,
        raw,
        async (customerId) =>
          (
            await env.RATE_LIMITER.get(
              env.RATE_LIMITER.idFromName(`customer:${customerId}`),
            ).limit()
          ).success,
      );
      return respond(body, status);
    }

    /*
     * Rate limit keyed on the connecting IP.
     *
     * `CF-Connecting-IP` is set by Cloudflare's edge and cannot be spoofed by
     * the client — unlike `X-Forwarded-For`, which is caller-supplied and
     * would make this control trivially bypassable.
     */
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    // Signed-in routes come from web's server, one IP for every customer:
    // a looser backstop here, and a per-customer limit once Shopify has said
    // who's calling (see withinCustomerLimit in src/shopify-customer.ts).
    const isAccount = ACCOUNT_ROUTES.has(new URL(request.url).pathname);
    const { success } = await env.RATE_LIMITER.get(
      env.RATE_LIMITER.idFromName(isAccount ? `account:${ip}` : ip),
    ).limit(isAccount ? ACCOUNT_IP_LIMIT : LIMIT);
    if (!success) {
      return json({ ok: false, reason: "rate-limited" }, 429);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return json({ ok: false, reason: "rejected" }, 413);
    }

    const { pathname } = url;

    // Restock alerts (SHO-118) share every check above, then take one more
    // field: the variant.
    if (pathname === "/back-in-stock") {
      return backInStock(raw, env);
    }

    // Account deletion (SHO-90): see src/account-deletion.ts. Same checks,
    // plus the caller's Customer Account token, verified with Shopify.
    if (pathname === "/account/deletion/preview") {
      const { status, body } = await previewDeletion(env, request);
      return respond(body, status);
    }
    // The subscription portal (SHO-72): the same token check, read-only.
    if (pathname === "/account/subscriptions") {
      const { status, body } = await listSubscriptions(env, request);
      return respond(body, status);
    }
    // Portal changes (SHO-73, SHO-74): the same token check, and the
    // subscription named must be the caller's. See src/subscription-actions.ts.
    if (pathname === "/account/subscriptions/action") {
      const { status, body } = await actOnSubscription(env, request, raw);
      return respond(body, status);
    }
    if (pathname === "/account/deletion") {
      const { status, body } = await deleteAccount(env, request, raw);
      return respond(body, status);
    }
    // Never let an unknown /account/ path fall through to the newsletter
    // route below: it would be under the looser account limit (#136 review).
    if (pathname.startsWith("/account/")) {
      return json({ ok: false, reason: "rejected" }, 404);
    }

    let email: unknown;
    try {
      /*
       * ⚠️ Exactly one field is read, and nothing is forwarded.
       *
       * The Klaviyo payload is constructed below from this address and the
       * worker's own list id. Merging a caller-supplied object into it would
       * let anyone choose the destination list, set arbitrary profile
       * properties, or forge `custom_source` — and validating such a body
       * safely is harder than never accepting one.
       */
      email = (JSON.parse(raw) as { email?: unknown }).email;
    } catch {
      return json({ ok: false, reason: "rejected" }, 400);
    }

    if (typeof email !== "string" || !isPlausibleEmail(email)) {
      return json({ ok: false, reason: "invalid-email" }, 400);
    }

    const response = await fetch(SERVER_SUBSCRIBE_URL, {
      method: "POST",
      headers: {
        Authorization: `Klaviyo-API-Key ${env.KLAVIYO_PRIVATE_KEY}`,
        "content-type": "application/vnd.api+json",
        revision: KLAVIYO_REVISION,
      },
      body: JSON.stringify(
        serverSubscriptionPayload({
          email,
          listId: env.KLAVIYO_LIST_ID,
          source: "Double Helix mobile",
        }),
      ),
    });

    if (!response.ok) {
      /*
       * Logged, never returned. Cloudflare's observability captures this, so
       * the address is deliberately absent — an email is personal data, and
       * the status plus Klaviyo's own message is enough to diagnose with.
       */
      console.error("klaviyo subscribe failed", {
        status: response.status,
        detail: (await response.text()).slice(0, 500),
      });
      return json({ ok: false, reason: "rejected" }, 502);
    }

    /*
     * 202 from Klaviyo means queued, not recorded — and with a double opt-in
     * list nobody joins until they click a confirmation link. So `ok` here
     * means "accepted for processing", which is exactly what the mobile copy
     * is worded to claim and no more.
     */
    return json({ ok: true }, 202);
  },
} satisfies ExportedHandler<Env>;

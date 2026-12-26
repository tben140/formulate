import { deleteAccount, previewDeletion, type DeletionEnv } from "../account-deletion";
import { readBounded } from "../body";
import { json, respond } from "../http";
import { ACCOUNT_IP_LIMIT } from "../rate-limit-policy";
import type { RateLimiter } from "../rate-limiter";
import { actOnSubscription, type ActionsEnv } from "../subscription-actions";
import { listSubscriptions, type SubscriptionsEnv } from "../subscriptions";

/**
 * The signed-in routes: the subscription portal (SHO-72), its changes
 * (SHO-73, SHO-74) and account deletion (SHO-90). Each authenticates with the
 * caller's Customer Account token, verified with Shopify, and limits per
 * customer once Shopify has said who's calling (src/shopify-customer.ts).
 */

export type AccountEnv = DeletionEnv &
  SubscriptionsEnv &
  ActionsEnv & {
    readonly RATE_LIMITER: DurableObjectNamespace<RateLimiter>;
  };

/** Generous for these requests, tight for anything constructing a payload. */
const MAX_BODY_BYTES = 1024;

type Handle = (
  env: AccountEnv,
  request: Request,
  raw: string,
) => Promise<{ readonly status: number; readonly body: unknown }>;

/**
 * The checks every signed-in route shares, in this order: a JSON POST, a
 * per-IP backstop, a bounded body. The backstop is looser than the public
 * routes': these are called from web's server, one IP for every customer.
 */
const accountRoute =
  (handle: Handle) =>
  async (request: Request, env: AccountEnv): Promise<Response> => {
    if (request.method !== "POST") {
      return json({ ok: false, reason: "rejected" }, 405);
    }
    // Rejected before the body is read: being wrong about the content type
    // shouldn't make the Worker buffer or parse anything.
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return json({ ok: false, reason: "rejected" }, 415);
    }
    // `CF-Connecting-IP` is set by Cloudflare's edge; see routes/subscribe.ts.
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.RATE_LIMITER.get(
      env.RATE_LIMITER.idFromName(`account:${ip}`),
    ).limit(ACCOUNT_IP_LIMIT);
    if (!success) {
      return json({ ok: false, reason: "rate-limited" }, 429);
    }
    const raw = await readBounded(request, MAX_BODY_BYTES);
    if (raw === null) {
      return json({ ok: false, reason: "rejected" }, 413);
    }
    const { status, body } = await handle(env, request, raw);
    return respond(body, status);
  };

/** `POST /account/subscriptions`: the portal, read-only. */
export const handleSubscriptions = accountRoute((env, request) =>
  listSubscriptions(env, request),
);

/**
 * `POST /account/subscriptions/action`: skip, pause, reschedule, cancel; the
 * subscription named must be the caller's (src/subscription-actions.ts).
 */
export const handleSubscriptionAction = accountRoute((env, request, raw) =>
  actOnSubscription(env, request, raw),
);

/** `POST /account/deletion/preview`: what deleting would cancel. */
export const handleDeletionPreview = accountRoute((env, request) =>
  previewDeletion(env, request),
);

/** `POST /account/deletion`: see src/account-deletion.ts. */
export const handleDeletion = accountRoute((env, request, raw) =>
  deleteAccount(env, request, raw),
);

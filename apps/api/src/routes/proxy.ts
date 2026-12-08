import { handleProxyDeletion, type AppProxyEnv } from "../app-proxy";
import { readBounded } from "../body";
import { json, respond } from "../http";
import type { RateLimiter } from "../rate-limiter";

/**
 * The theme's account deletion, through Shopify's app proxy
 * (src/app-proxy.ts): `/proxy/account/deletion/preview` and
 * `/proxy/account/deletion`. No per-IP limit: every proxied request comes
 * from Shopify's servers, so it's limited per customer instead, once the
 * signature says who.
 */

export interface ProxyEnv extends AppProxyEnv {
  readonly RATE_LIMITER: DurableObjectNamespace<RateLimiter>;
}

const MAX_BODY_BYTES = 1024;

export const handleProxy = async (request: Request, env: ProxyEnv): Promise<Response> => {
  if (request.method !== "POST") {
    return json({ ok: false, reason: "rejected" }, 405);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return json({ ok: false, reason: "rejected" }, 415);
  }
  const raw = await readBounded(request, MAX_BODY_BYTES);
  if (raw === null) {
    return json({ ok: false, reason: "rejected" }, 413);
  }
  const { status, body } = await handleProxyDeletion(
    env,
    new URL(request.url),
    raw,
    async (customerId) =>
      (
        await env.RATE_LIMITER.get(
          env.RATE_LIMITER.idFromName(`customer:${customerId}`),
        ).limit()
      ).success,
  );
  return respond(body, status);
};

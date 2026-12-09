import { describe, expect, it } from "vitest";

import {
  handleDeletion,
  handleDeletionPreview,
  handleSubscriptionAction,
  handleSubscriptions,
  type AccountEnv,
} from "./account";
import { handleProxy, type ProxyEnv } from "./proxy";

/**
 * The checks the signed-in and app-proxy routes run before any work. What
 * each route then does is tested beside it (account-deletion.test.ts,
 * subscriptions.test.ts, app-proxy.test.ts) and through the Worker in
 * index.test.ts.
 */

const limiter = (success = true) =>
  ({
    idFromName: (name: string) => name,
    get: () => ({ limit: () => Promise.resolve({ success }) }),
  }) as unknown as AccountEnv["RATE_LIMITER"];

const env = (success = true) =>
  ({ RATE_LIMITER: limiter(success) }) as unknown as AccountEnv & ProxyEnv;

const request = (
  path: string,
  { method = "POST", type = "application/json", body = "{}" } = {},
) =>
  new Request(`https://api.example${path}`, {
    method,
    headers: { "content-type": type },
    ...(method === "GET" ? {} : { body }),
  });

describe.each([
  ["/account/subscriptions", handleSubscriptions],
  ["/account/deletion", handleDeletion],
  ["/proxy/account/deletion", handleProxy],
] as const)("%s", (path, handle) => {
  it("takes only a POST", async () => {
    expect((await handle(request(path, { method: "GET" }), env())).status).toBe(405);
  });

  it("takes only JSON, before reading the body", async () => {
    expect((await handle(request(path, { type: "text/plain" }), env())).status).toBe(415);
  });

  it("refuses an oversized body", async () => {
    const res = await handle(
      request(path, { body: JSON.stringify({ x: "y".repeat(2048) }) }),
      env(),
    );
    expect(res.status).toBe(413);
  });
});

describe("the signed-in routes' per-IP backstop", () => {
  it("answers 429 once it's spent", async () => {
    const res = await handleSubscriptions(request("/account/subscriptions"), env(false));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ ok: false, reason: "rate-limited" });
  });
});

describe("each signed-in route reaches its work once the checks pass", () => {
  // Deletion wants its explicit confirmation before anything else.
  it.each([
    ["/account/subscriptions", handleSubscriptions, 401],
    ["/account/subscriptions/action", handleSubscriptionAction, 401],
    ["/account/deletion/preview", handleDeletionPreview, 401],
    ["/account/deletion", handleDeletion, 400],
  ] as const)("%s refuses a request without a sign-in", async (path, handle, status) => {
    const res = await handle(request(path), {
      ...env(),
      RECHARGE_ADMIN_TOKEN: "rc_not_real",
    } as AccountEnv);
    expect(res.status).toBe(status);
  });
});

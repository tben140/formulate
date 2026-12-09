import { describe, expect, it } from "vitest";

import { RateLimiter } from "./rate-limiter";

/**
 * The wiring between the Durable Object and rate-limit-policy.ts (whose rule
 * has its own tests), against an in-memory storage. vitest.config.ts stubs
 * `cloudflare:workers`, so this runs in Node.
 */
const storage = () => {
  const values = new Map<string, unknown>();
  return {
    values,
    get: async <T>(key: string) => values.get(key) as T | undefined,
    put: async (key: string, value: unknown) => {
      values.set(key, value);
    },
  };
};

const limiter = (store = storage()) =>
  new RateLimiter({ storage: store } as unknown as DurableObjectState, {});

describe("RateLimiter", () => {
  it("allows the first request and keeps the window in storage", async () => {
    const store = storage();
    expect(await limiter(store).limit()).toEqual({ success: true });
    expect(store.values.has("window")).toBe(true);
  });

  it("eventually refuses one caller hammering it, and remembers across instances", async () => {
    const store = storage();
    let refused = false;
    for (let i = 0; i < 200 && !refused; i++) {
      // A new instance each time, as after an eviction: only storage carries over.
      refused = !(await limiter(store).limit()).success;
    }
    expect(refused).toBe(true);
  });
});

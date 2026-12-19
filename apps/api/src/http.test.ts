import { describe, expect, it } from "vitest";

import { json } from "./http";

describe("json", () => {
  it("sends the outcome as uncacheable JSON with its status", async () => {
    const response = json({ ok: false, reason: "rate-limited" }, 429);
    expect(response.status).toBe(429);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false, reason: "rate-limited" });
  });
});

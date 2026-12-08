import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠️ The Klaviyo consent gate (ADR 0008). Granted sends, denied drops, and
 * before a choice events wait only for US visitors. The public key is read when
 * the module loads, so each test imports a fresh copy.
 */

const region = (country: string | null) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ country }), { status: 200 })),
  );

const load = async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_KLAVIYO_PUBLIC_KEY", "Pk_Test");
  return {
    ...(await import("./consent")),
    ...(await import("./klaviyo")),
  };
};

// Before klaviyo.js loads, the queue is the plain array lib/klaviyo.ts made.
const queued = () => [...((window._learnq as unknown as unknown[] | undefined) ?? [])];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  delete window._learnq;
  document.cookie = "formulate_tracking_consent=; Path=/; Max-Age=0";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("track", () => {
  it("queues straight away once the shopper has accepted", async () => {
    const { track, writeConsent } = await load();
    writeConsent("granted");
    track("Viewed Product", { ProductName: "Creatine" });
    expect(queued()).toEqual([["track", "Viewed Product", { ProductName: "Creatine" }]]);
  });

  it("drops everything after the shopper declines", async () => {
    const { track, writeConsent } = await load();
    writeConsent("denied");
    track("Viewed Product", {});
    await settle();
    expect(queued()).toEqual([]);
  });

  it("drops events before a choice in the UK", async () => {
    region("GB");
    const { track } = await load();
    track("Viewed Product", {});
    await settle();
    expect(queued()).toEqual([]);
  });

  it("drops events before a choice when the region lookup fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("offline"))),
    );
    const { track } = await load();
    track("Viewed Product", {});
    await settle();
    expect(queued()).toEqual([]);
  });

  it("holds events before a choice only for US visitors", async () => {
    region("US");
    const { track } = await load();
    track("Viewed Product", {});
    await settle();
    expect(queued()).toHaveLength(1);
  });

  it("drops a held event if the shopper declines while the region answer is on its way", async () => {
    region("US");
    const { discardQueuedEvents, track, writeConsent } = await load();
    track("Viewed Product", {});
    writeConsent("denied");
    discardQueuedEvents();
    await settle();
    expect(queued()).toEqual([]);
  });

  it("does nothing at all without a public key (local dev, CI)", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_KLAVIYO_PUBLIC_KEY", "");
    const { writeConsent } = await import("./consent");
    const { track } = await import("./klaviyo");
    writeConsent("granted");
    track("Viewed Product", {});
    expect(window._learnq).toBeUndefined();
  });
});

describe("identify", () => {
  it("is gated like track, and ignores an empty address", async () => {
    const { identify, writeConsent } = await load();
    writeConsent("granted");
    identify("");
    identify("sam@example.co.uk");
    expect(queued()).toEqual([["identify", { $email: "sam@example.co.uk" }]]);
  });
});

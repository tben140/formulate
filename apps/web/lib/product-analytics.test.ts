import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠️ The consent gate (ADR 0008): no client, no stored ids, nothing sent until
 * the shopper accepts. POSTHOG_KEY is read when the module loads, so each test
 * imports a fresh copy.
 */
const load = async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
  const consent = await import("./consent");
  const analytics = await import("./product-analytics");
  return { ...consent, ...analytics };
};

const clearCookies = () => {
  for (const pair of document.cookie.split("; ")) {
    const name = pair.split("=")[0];
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
};

beforeEach(() => {
  clearCookies();
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllEnvs());

describe("analytics()", () => {
  it("is null before the shopper chooses", async () => {
    const { analytics } = await load();
    expect(analytics()).toBeNull();
  });

  it("is null after the shopper declines", async () => {
    const { analytics, writeConsent } = await load();
    writeConsent("denied");
    expect(analytics()).toBeNull();
  });

  it("exists once the shopper accepts", async () => {
    const { analytics, writeConsent } = await load();
    writeConsent("granted");
    expect(analytics()).not.toBeNull();
  });

  it("is null without a PostHog key, whatever the consent", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    const { writeConsent } = await import("./consent");
    const { analytics } = await import("./product-analytics");
    writeConsent("granted");
    expect(analytics()).toBeNull();
  });
});

describe("storedDistinctId", () => {
  it("isn't readable without consent, even if an id was kept from before", async () => {
    const { storedDistinctId } = await load();
    window.localStorage.setItem(
      "formulate_analytics",
      JSON.stringify({ distinctId: "kept", sessionId: "s", lastActive: Date.now() }),
    );
    expect(storedDistinctId()).toBeNull();
  });
});

describe("forgetProductAnalytics", () => {
  it("removes the stored ids and tells listeners", async () => {
    const { forgetProductAnalytics, subscribeToStoredDistinctId } = await load();
    window.localStorage.setItem("formulate_analytics", "{}");
    document.cookie =
      "formulate_analytics_id=0192f0c4-7d3a-7b8e-9a1c-2f4e6d8b0a13; Path=/";
    const listener = vi.fn();
    const unsubscribe = subscribeToStoredDistinctId(listener);
    forgetProductAnalytics();
    unsubscribe();
    expect(window.localStorage.getItem("formulate_analytics")).toBeNull();
    expect(document.cookie).not.toContain("formulate_analytics_id=0192");
    expect(listener).toHaveBeenCalledOnce();
  });
});

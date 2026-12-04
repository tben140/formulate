/**
 * ⚠️ The app's consent gate (ADR 0008). The keys are read when the module
 * loads, so each test loads a fresh copy.
 */
// `require`, not `import()`: Jest runs CommonJS here, and only `require`
// loads a fresh copy after resetModules.
/* eslint-disable @typescript-eslint/no-require-imports */
const load = async (env: Record<string, string>) => {
  jest.resetModules();
  // Whatever the shell has set, each scenario starts from its own keys only.
  delete process.env.EXPO_PUBLIC_POSTHOG_KEY;
  delete process.env.EXPO_PUBLIC_KLAVIYO_PUBLIC_KEY;
  Object.assign(process.env, env);
  return require("./tracking-consent") as typeof import("./tracking-consent");
};

/** The secure-store mock as the freshly loaded module sees it. */
const secureStore = async () =>
  require("expo-secure-store") as typeof import("expo-secure-store");
/* eslint-enable @typescript-eslint/no-require-imports */

afterEach(() => {
  delete process.env.EXPO_PUBLIC_POSTHOG_KEY;
  delete process.env.EXPO_PUBLIC_KLAVIYO_PUBLIC_KEY;
});

describe("tracking consent", () => {
  it("is denied outright when there's nothing to track, and never asks", async () => {
    const consent = await load({});
    expect(consent.TRACKING_AVAILABLE).toBe(false);
    expect(consent.trackingConsent()).toBe("denied");
    await consent.loadTrackingConsent();
    expect(consent.trackingConsent()).toBe("denied");
  });

  it("is loading, then unset, until the shopper chooses", async () => {
    const consent = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    expect(consent.trackingConsent()).toBe("loading");
    await consent.loadTrackingConsent();
    expect(consent.trackingConsent()).toBe("unset");
  });

  it("remembers the choice across launches", async () => {
    let consent = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    await consent.setTrackingConsent("granted");
    consent = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    await consent.loadTrackingConsent();
    expect(consent.trackingConsent()).toBe("granted");
  });

  it("⚠️ stops tracking on Decline even if the choice can't be saved", async () => {
    const consent = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    await consent.setTrackingConsent("granted");
    jest
      .mocked((await secureStore()).setItemAsync)
      .mockRejectedValueOnce(new Error("keychain locked"));
    const saved = await consent.setTrackingConsent("denied");
    expect(saved).toBe(false);
    expect(consent.trackingConsent()).toBe("denied");
    // The saved grant was deleted instead, so the next launch asks again
    // rather than restoring it.
    const relaunched = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    await relaunched.loadTrackingConsent();
    expect(relaunched.trackingConsent()).toBe("unset");
  });

  it("⚠️ doesn't start tracking on Accept unless the choice was saved", async () => {
    const consent = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    await consent.loadTrackingConsent();
    jest
      .mocked((await secureStore()).setItemAsync)
      .mockRejectedValueOnce(new Error("keychain locked"));
    expect(await consent.setTrackingConsent("granted")).toBe(false);
    expect(consent.trackingConsent()).toBe("unset");
  });

  it("tells listeners, and lets the shopper reopen the choice", async () => {
    const consent = await load({ EXPO_PUBLIC_POSTHOG_KEY: "phc_test" });
    const listener = jest.fn();
    const unsubscribe = consent.subscribeToTrackingConsent(listener);
    await consent.setTrackingConsent("denied");
    consent.reopenTrackingChoice();
    consent.closeTrackingChoice();
    unsubscribe();
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

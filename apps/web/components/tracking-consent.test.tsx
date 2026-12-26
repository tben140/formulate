import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠️ PECR consent (ADR 0008). The banner shows until a choice; Klaviyo's script
 * loads only after Accept; Decline wipes what Klaviyo and PostHog kept and
 * tells other tabs.
 */
const mocks = vi.hoisted(() => ({
  writeConsent: vi.fn(),
  readConsent: vi.fn(() => "granted"),
  pageview: vi.fn(),
  forgetProductAnalytics: vi.fn(),
  discardQueuedEvents: vi.fn(),
  forgetCartAnalytics: vi.fn(async () => true),
}));

vi.mock("next/script", () => ({
  default: ({ src }: { src: string }) => (
    <script data-testid="klaviyo-script" data-src={src} />
  ),
}));
vi.mock("@/app/actions/cart", () => ({ forgetCartAnalytics: mocks.forgetCartAnalytics }));
vi.mock("@/lib/consent", () => ({
  readConsent: mocks.readConsent,
  writeConsent: mocks.writeConsent,
}));
vi.mock("@/lib/product-analytics", () => ({
  POSTHOG_KEY: "phc_test",
  analytics: () => ({ pageview: mocks.pageview }),
  forgetProductAnalytics: mocks.forgetProductAnalytics,
  notifyAnalyticsConsentChanged: vi.fn(),
}));
vi.mock("@/lib/klaviyo", () => ({
  KLAVIYO_PUBLIC_KEY: "Pk_Test",
  KLAVIYO_SCRIPT_URL:
    "https://static.klaviyo.com/onsite/js/klaviyo.js?company_id=Pk_Test",
  discardQueuedEvents: mocks.discardQueuedEvents,
}));

const { CookiePreferencesButton, TrackingConsentProvider } =
  await import("./tracking-consent");

const renderWith = async (initialConsent: "granted" | "denied" | "unset") =>
  act(async () => {
    render(
      <TrackingConsentProvider initialConsent={Promise.resolve(initialConsent)}>
        <CookiePreferencesButton />
      </TrackingConsentProvider>,
    );
  });

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  document.cookie = "__kla_id=abc; Path=/";
  window.localStorage.setItem("klaviyoOnsite", "x");
});

describe("TrackingConsentProvider", () => {
  it("asks before anything is tracked, and loads no Klaviyo script", async () => {
    await renderWith("unset");
    expect(screen.getByRole("region", { name: "Cookies" })).toBeInTheDocument();
    expect(screen.queryByTestId("klaviyo-script")).not.toBeInTheDocument();
  });

  it("doesn't ask again once the shopper has chosen", async () => {
    await renderWith("denied");
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
  });

  it("drops events queued before another tab's refusal was seen", async () => {
    mocks.readConsent.mockReturnValue("denied");
    await renderWith("granted");
    mocks.readConsent.mockReturnValue("granted");
    expect(mocks.discardQueuedEvents).toHaveBeenCalledOnce();
  });

  it("drops them too when the server read no choice but the cookie now says no", async () => {
    mocks.readConsent.mockReturnValue("denied");
    await renderWith("unset");
    mocks.readConsent.mockReturnValue("granted");
    expect(mocks.discardQueuedEvents).toHaveBeenCalledOnce();
  });

  it("keeps listening to other tabs while the choice is reopened", async () => {
    const opened = vi.fn();
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        constructor() {
          opened();
        }
        postMessage() {}
        close() {}
      },
    );
    try {
      await renderWith("granted");
      await userEvent.click(screen.getByRole("button", { name: "Cookie preferences" }));
      expect(opened).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("loads nothing if another tab withdrew while this one was loading", async () => {
    mocks.readConsent.mockReturnValueOnce("denied");
    await renderWith("granted");
    expect(screen.queryByTestId("klaviyo-script")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
  });

  it("on Accept: records it, loads Klaviyo, sends the page view, hides the banner", async () => {
    const user = userEvent.setup();
    await renderWith("unset");
    await user.click(screen.getByRole("button", { name: "Accept" }));
    expect(mocks.writeConsent).toHaveBeenCalledWith("granted");
    expect(screen.getByTestId("klaviyo-script")).toHaveAttribute(
      "data-src",
      expect.stringContaining("static.klaviyo.com"),
    );
    expect(mocks.pageview).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
  });

  it("on Decline: records it, drops queued events, and wipes Klaviyo and PostHog storage", async () => {
    const user = userEvent.setup();
    await renderWith("unset");
    await user.click(screen.getByRole("button", { name: "Decline" }));
    expect(mocks.writeConsent).toHaveBeenCalledWith("denied");
    expect(mocks.discardQueuedEvents).toHaveBeenCalled();
    expect(mocks.forgetProductAnalytics).toHaveBeenCalled();
    expect(mocks.forgetCartAnalytics).toHaveBeenCalled();
    expect(document.cookie).not.toContain("__kla_id");
    expect(window.localStorage.getItem("klaviyoOnsite")).toBeNull();
    expect(mocks.pageview).not.toHaveBeenCalled();
    expect(screen.queryByTestId("klaviyo-script")).not.toBeInTheDocument();
  });

  it("lets the shopper reopen the choice from the footer", async () => {
    const user = userEvent.setup();
    await renderWith("granted");
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cookie/i }));
    expect(screen.getByRole("region", { name: "Cookies" })).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    await renderWith("unset");
    expect(await axe(document.body)).toHaveNoViolations();
  });
});

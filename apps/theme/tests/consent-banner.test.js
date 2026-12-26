import { screen, waitFor } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

/** assets/consent-banner.js against markup shaped like snippets/consent-banner.liquid. */
await import("@theme/consent-banner");

const mount = () => {
  document.body.innerHTML = `
    <consent-banner>
      <button type="button" ref="decline">Decline</button>
      <button type="button" ref="accept">Accept</button>
    </consent-banner>`;
};
const banner = () =>
  /** @type {HTMLElement} */ (document.querySelector("consent-banner"));
const hidesShopifys = () =>
  document.documentElement.classList.contains("has-consent-banner");

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.className = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("lets Shopify's banner back in when the consent API can't load", async () => {
  vi.stubGlobal("Shopify", {
    /** @param {unknown} _ @param {(error: Error) => void} done */
    loadFeatures: (_, done) => done(new Error("blocked")),
  });
  mount();
  expect(hidesShopifys()).toBe(true);
  await waitFor(() => expect(hidesShopifys()).toBe(false));
  // A choice it can't record leaves the banner up and its buttons usable.
  await userEvent.click(screen.getByRole("button", { name: "Accept" }));
  expect(banner().hidden).toBe(false);
  await waitFor(() => expect(banner()).toHaveAttribute("aria-busy", "false"));
  expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
});

it("records the choice, saying it's busy meanwhile", async () => {
  /** @type {(result?: { error: string }) => void} */
  let finish = () => {};
  const setTrackingConsent = vi.fn((_, done) => (finish = done));
  vi.stubGlobal("Shopify", {
    customerPrivacy: { shouldShowBanner: () => true, setTrackingConsent },
  });
  mount();
  await userEvent.click(screen.getByRole("button", { name: "Decline" }));
  expect(banner()).toHaveAttribute("aria-busy", "true");
  finish();
  expect(setTrackingConsent.mock.calls[0]?.[0]).toMatchObject({ marketing: false });
  expect(banner().hidden).toBe(true);
  expect(hidesShopifys()).toBe(true);
});

it("gives up on a consent API that never answers", async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal("Shopify", { loadFeatures: () => {} });
    mount();
    screen.getByRole("button", { name: "Accept" }).click();
    expect(banner()).toHaveAttribute("aria-busy", "true");
    await vi.advanceTimersByTimeAsync(10_000);
    // Usable again, with Shopify's own banner let back in.
    expect(banner()).toHaveAttribute("aria-busy", "false");
    expect(hidesShopifys()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("⚠️ lets the visitor choose again when saving is never confirmed", async () => {
  vi.useFakeTimers();
  try {
    /** @type {(() => void)[]} */
    const answers = [];
    vi.stubGlobal("Shopify", {
      customerPrivacy: {
        shouldShowBanner: () => true,
        /** @param {unknown} _ @param {() => void} done */
        setTrackingConsent: (_, done) => answers.push(done),
      },
    });
    mount();
    const press = async (/** @type {string} */ name) => {
      screen.getByRole("button", { name }).click();
      await vi.advanceTimersByTimeAsync(0);
    };
    await press("Accept");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(banner()).toHaveAttribute("aria-busy", "false");
    expect(banner().hidden).toBe(false);

    await press("Decline");
    // The first answer arrives late: the newer choice is still being saved.
    answers[0]?.();
    expect(banner().hidden).toBe(false);
    expect(banner()).toHaveAttribute("aria-busy", "true");
    answers[1]?.();
    expect(banner().hidden).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

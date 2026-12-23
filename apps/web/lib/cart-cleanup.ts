import { forgetCartAnalytics } from "@/app/actions/cart";

/**
 * Taking the analytics id off the cart after a withdrawal of consent, carried
 * across the reload that follows it (components/tracking-consent.tsx).
 *
 * The marker is session-scoped, and stays until the clean-up succeeds, so a
 * failure is retried on the next page.
 */
const CART_CLEANUP_KEY = "formulate_cart_cleanup";

/** Longest a shopper waits at Checkout for it. */
const CHECKOUT_WAIT_MS = 2000;

export const leaveCartCleanup = () => {
  try {
    window.sessionStorage.setItem(CART_CLEANUP_KEY, "1");
  } catch {
    // Storage blocked: the next add takes the id off instead.
  }
};

const isCartCleanupDue = (): boolean => {
  try {
    return window.sessionStorage.getItem(CART_CLEANUP_KEY) !== null;
  } catch {
    return false;
  }
};

export const clearCartCleanup = () => {
  try {
    window.sessionStorage.removeItem(CART_CLEANUP_KEY);
  } catch {
    // Storage blocked: nothing was left there.
  }
};

let running: Promise<void> | null = null;

/** Runs the clean-up if one is due, joining one already running; null if not. */
export const finishCartCleanup = (): Promise<void> | null => {
  if (!isCartCleanupDue()) return null;
  running ??= forgetCartAnalytics()
    .then((done) => {
      if (done) clearCartCleanup();
    })
    .catch(() => undefined)
    .finally(() => {
      running = null;
    });
  return running;
};

/** Goes to a page outside this app, in this tab or one already opened for it. */
export const leaveTo = (url: string, tab: Window | null = null) => {
  if (tab) tab.opener = null;
  (tab ?? window).location.assign(url);
};

/**
 * For the Checkout link: what to wait for before leaving, so the order doesn't
 * carry the id. Null, nearly always, means go now.
 */
export const beforeCheckout = (): Promise<unknown> | null => {
  const cleanup = finishCartCleanup();
  return (
    cleanup &&
    Promise.race([
      cleanup,
      new Promise((resolve) => setTimeout(resolve, CHECKOUT_WAIT_MS)),
    ])
  );
};

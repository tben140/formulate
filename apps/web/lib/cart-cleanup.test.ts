import { beforeEach, expect, it, vi } from "vitest";

const forget = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock("@/app/actions/cart", () => ({ forgetCartAnalytics: forget }));

const { beforeCheckout, finishCartCleanup, leaveCartCleanup } =
  await import("./cart-cleanup");

beforeEach(() => {
  forget.mockReset();
  window.sessionStorage.clear();
});

it("lets checkout go straight away when nothing is due", () => {
  expect(beforeCheckout()).toBeNull();
  expect(forget).not.toHaveBeenCalled();
});

it("⚠️ makes checkout wait for a clean-up already running, once", async () => {
  let finish = (_done: boolean) => {};
  forget.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  leaveCartCleanup();
  void finishCartCleanup();

  let left = false;
  const waiting = beforeCheckout()?.then(() => (left = true));
  await Promise.resolve();
  expect(left).toBe(false);
  finish(true);
  await waiting;
  expect(left).toBe(true);
  expect(forget).toHaveBeenCalledOnce();
  expect(beforeCheckout()).toBeNull();
});

it("tries again on the next page after a failure, and never strands the shopper", async () => {
  vi.useFakeTimers();
  try {
    leaveCartCleanup();
    forget.mockResolvedValueOnce(false);
    await finishCartCleanup();
    forget.mockReturnValue(new Promise(() => {}));
    const waiting = beforeCheckout();
    expect(waiting).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    await waiting;
  } finally {
    vi.useRealTimers();
  }
});

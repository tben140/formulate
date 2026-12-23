import { afterEach, expect, it, vi } from "vitest";

/** The SDK's chunk: missing on the first try (offline), there on the second. */
const sdk = vi.hoisted(() => ({
  attempts: 0,
  init: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock("@sentry/nextjs", () => {
  sdk.attempts += 1;
  if (sdk.attempts === 1) throw new Error("chunk failed to load");
  return { init: sdk.init, captureException: sdk.captureException };
});
vi.mock("@/lib/sentry", () => ({ sentryOptions: { enabled: true } }));

afterEach(() => vi.unstubAllGlobals());

it("tries again on the next uncaught error after a failed load", async () => {
  vi.stubGlobal("requestIdleCallback", (run: () => void) => run());
  const { startSentry } = await import("./sentry-client");
  const fail = (message: string) =>
    window.dispatchEvent(new ErrorEvent("error", { error: new Error(message) }));

  startSentry();
  await vi.waitFor(() => expect(sdk.attempts).toBe(1));
  // Let the failed attempt settle.
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(sdk.init).not.toHaveBeenCalled();

  // A page stuck in a failing loop: only the first few are kept.
  fail("after the failure");
  for (let i = 0; i < 50; i += 1) fail(`again ${i}`);
  await vi.waitFor(() => expect(sdk.captureException).toHaveBeenCalledTimes(10));
  expect(sdk.captureException.mock.calls[0]?.[0]).toMatchObject({
    message: "after the failure",
  });
});

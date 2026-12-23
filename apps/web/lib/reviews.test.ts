import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("gives up on a Worker that starts an answer and never finishes it", async () => {
  vi.stubEnv("FORMULATE_API_URL", "https://worker.example");
  const { fetchReviews } = await import("./reviews");
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve({
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("timed out")));
          }),
      }),
    ),
  );
  const result = fetchReviews("whey");
  await Promise.resolve();
  deadline.abort();
  expect(await result).toBeNull();
});

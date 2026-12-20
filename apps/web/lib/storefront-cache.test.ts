import { cacheLife } from "next/cache";
import { expect, it, vi } from "vitest";

import { setStorefrontLifetime } from "./storefront-cache";

vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));

it("bounds fallback reuse while preserving hourly revalidation for successful reads", () => {
  setStorefrontLifetime(false);
  expect(cacheLife).toHaveBeenLastCalledWith({ stale: 30, revalidate: 60, expire: 300 });
  setStorefrontLifetime(true);
  expect(cacheLife).toHaveBeenLastCalledWith("hours");
});

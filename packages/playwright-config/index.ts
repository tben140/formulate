import { defineConfig } from "@playwright/test";

/**
 * The settings every app's Playwright suite shares: web, theme and mobile.
 * Each app passes this to `defineConfig` first and its own config second:
 *
 *   export default defineConfig(base, { testDir: "./e2e", ... });
 *
 * Playwright merges them: top-level keys and `use` / `expect` entries from the
 * app win, so an app overrides only what differs (mobile runs one worker with
 * longer timeouts, for one shared Metro bundle).
 */
export const base = defineConfig({
  // The suites run against the real store, which is shared: two at a time
  // keeps the Storefront API well inside its rate limits.
  workers: 2,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});

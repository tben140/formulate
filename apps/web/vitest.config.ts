import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Unit and component tests (SHO-221). Playwright (e2e/) covers pages, and with
 * them the Server Components, which Testing Library can't render. This covers
 * lib/, the client components, Route Handlers and Server Actions, in jsdom.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "jsdom",
    include: ["{lib,components,app}/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
    restoreMocks: true,
  },
});

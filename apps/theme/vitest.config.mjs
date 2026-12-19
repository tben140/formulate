import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Unit tests for the theme's custom elements (SHO-223), in jsdom.
 *
 * `@theme/*` resolves to assets/, as the import map in snippets/scripts.liquid
 * does in the browser and tsconfig.json's `paths` does for tsc. The tests live
 * in tests/, outside the folders the Shopify CLI uploads.
 */
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@theme\/(.*)$/,
        replacement: fileURLToPath(new URL("./assets/$1.js", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.js"],
    setupFiles: ["./tests/setup.js"],
    restoreMocks: true,
  },
});

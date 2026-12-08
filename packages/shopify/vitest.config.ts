import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Coverage on every run (SHO-225), over every source file, tested or
    // not. The floors are what was measured on 3 Dec 2026, rounded down. A
    // ratchet: raise them when coverage rises, never lower them to merge.
    coverage: {
      enabled: true,
      provider: "v8",
      include: ["src/**/*.ts"],
      // fixtures.ts is Storybook's sample data (@formulate/shopify/fixtures),
      // not code a storefront runs.
      exclude: ["src/**/*.test.ts", "src/generated/**", "src/fixtures.ts"],
      reporter: ["text-summary", "json-summary"],
      thresholds: { statements: 95, branches: 87, functions: 96, lines: 96 },
    },
  },
});

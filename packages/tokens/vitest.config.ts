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
      exclude: ["src/**/*.test.ts"],
      reporter: ["text-summary", "json-summary"],
      thresholds: { statements: 84, branches: 100, functions: 100, lines: 84 },
    },
  },
});

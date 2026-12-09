import { defineConfig } from "vitest/config";

/**
 * `cloudflare:workers` is a runtime module that only exists inside `workerd`,
 * so Node cannot resolve it and any test importing the Worker fails to load.
 *
 * ⚠️ The proper fix is `@cloudflare/vitest-pool-workers`, which runs tests in
 * the real runtime. It was tried and backed out because it peers on vitest
 * ^4.1 while the monorepo was on 3.x. The monorepo is on 4.1 now, so that
 * blocker has gone; moving to it is a follow-up, not part of the upgrade.
 *
 * So the base class is stubbed, and the limiting *rule* lives in
 * src/rate-limit-policy.ts as a pure function that needs no runtime at all.
 * What remains untested here is the wiring between them — verified against the
 * deployed Worker instead, which is the only place the previous limiter's
 * failure was visible anyway.
 */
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
      thresholds: { statements: 97, branches: 93, functions: 100, lines: 97 },
    },
  },
  resolve: {
    alias: {
      "cloudflare:workers": new URL("./test/workers-stub.ts", import.meta.url).pathname,
    },
  },
  // Every source file, loaded by a test or not, and not the test stub.
  test: { coverage: { include: ["src/**/*.ts"], exclude: ["src/**/*.test.ts"] } },
});

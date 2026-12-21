import { defineConfig } from "vitest/config";

/**
 * `cloudflare:workers` is a runtime module that only exists inside `workerd`,
 * so Node cannot resolve it and any test importing the Worker fails to load.
 *
 * The Workers pool previously required a newer Vitest. The security
 * upgrade removes that blocker, but replacing the runtime stub also
 * changes the test environment and needs independent verification.
 *
 * The base class is stubbed, and the limiting *rule* lives in
 * src/rate-limit-policy.ts as a pure function that needs no runtime at all.
 * What remains untested here is the wiring between them — verified against the
 * deployed Worker instead, which is the only place the previous limiter's
 * failure was visible anyway.
 */
export default defineConfig({
  resolve: {
    alias: { "cloudflare:workers": new URL("./test/workers-stub.ts", import.meta.url).pathname },
  },
});

import { describe, expect, it } from "vitest";

import { buildPolicy, securityHeaders, sentryOrigin } from "./security-headers";

const directives = (policy: string) =>
  new Map(
    policy.split("; ").map((directive) => {
      const [name = "", ...sources] = directive.split(" ");
      return [name, sources] as const;
    }),
  );

describe("buildPolicy", () => {
  it("locks down framing, plugins and the base URL", () => {
    const policy = directives(buildPolicy(false));
    expect(policy.get("frame-src")).toEqual(["'none'"]);
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'self'"]);
  });

  it("never lets Vercel's toolbar into production", () => {
    expect(buildPolicy(false)).not.toContain("vercel");
  });

  it("adds the toolbar on previews, dropping 'none' where a host joins", () => {
    const policy = directives(buildPolicy(true));
    expect(policy.get("frame-src")).toEqual(["https://vercel.live"]);
    expect(policy.get("script-src")).toContain("https://vercel.live");
    // Untouched directives keep 'none'.
    expect(policy.get("object-src")).toEqual(["'none'"]);
  });
});

describe("buildPolicy's extras", () => {
  it("lets browser errors reach the DSN's ingest host, and no other Sentry host", () => {
    const dsn = "https://abc123@o42.ingest.de.sentry.io/7";
    const policy = directives(buildPolicy(false, { sentryDsn: dsn }));
    expect(policy.get("connect-src")).toContain("https://o42.ingest.de.sentry.io");
    expect(policy.get("connect-src")?.some((s) => s.includes("*.sentry.io"))).toBe(false);
    expect(sentryOrigin("not a url")).toBeUndefined();
    expect(sentryOrigin(undefined)).toBeUndefined();
  });

  it("⚠️ allows no host that isn't Sentry's own ingest address", () => {
    expect(sentryOrigin("https://k@o42.ingest.us.sentry.io/7")).toBe(
      "https://o42.ingest.us.sentry.io",
    );
    expect(sentryOrigin("https://k@o42.ingest.sentry.io/7")).toBe(
      "https://o42.ingest.sentry.io",
    );
    for (const dsn of [
      "https://k@errors.example/7",
      "http://k@o42.ingest.de.sentry.io/7",
      "https://k@o42.ingest.de.sentry.io.example/7",
      "https://k@o42.ingest.de.sentry.io:8443/7",
    ])
      expect(sentryOrigin(dsn)).toBeUndefined();
  });

  it("allows eval under next dev only", () => {
    expect(directives(buildPolicy(false, { dev: true })).get("script-src")).toContain(
      "'unsafe-eval'",
    );
    expect(directives(buildPolicy(false)).get("script-src")).not.toContain(
      "'unsafe-eval'",
    );
  });
});

describe("securityHeaders", () => {
  const header = (key: string) => securityHeaders.find((h) => h.key === key)?.value;

  it("sends the headers docs/security.md promises", () => {
    expect(header("X-Frame-Options")).toBe("DENY");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(header("Strict-Transport-Security")).toMatch(/max-age=63072000/);
    expect(header("Permissions-Policy")).toContain("camera=()");
  });

  it("enforces the CSP (SHO-192), with no report-only copy beside it", () => {
    expect(header("Content-Security-Policy")).toBeDefined();
    expect(header("Content-Security-Policy-Report-Only")).toBeUndefined();
  });
});

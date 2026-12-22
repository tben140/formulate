import { describe, expect, it } from "vitest";

import { buildPolicy, securityHeaders } from "./security-headers";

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

  it("lets Judge.me's review photos load, and nothing else of theirs", () => {
    const policy = directives(buildPolicy(false));
    expect(policy.get("img-src")).toContain("https://pub-images.judge.me");
    expect(policy.get("script-src")?.join(" ")).not.toContain("judge");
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

import { describe, expect, it } from "vitest";

import { formatOrderDate } from "@formulate/shopify";

import { requestOrigin, safeReturnTo } from "./customer-account";

describe("safeReturnTo", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeReturnTo("/account/orders?page=2#latest")).toBe(
      "/account/orders?page=2#latest",
    );
  });

  it("falls back to the account page when there's nothing usable", () => {
    for (const value of [null, undefined, "", "account", "https://example.com/"]) {
      expect(safeReturnTo(value)).toBe("/account");
    }
  });

  it("⚠️ refuses every open-redirect trick", () => {
    for (const value of [
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "/a/..//evil.example",
      "/%5C%5Cevil.example",
    ]) {
      const result = safeReturnTo(value);
      expect(result.startsWith("//")).toBe(false);
      expect(new URL(result, "https://www.example.co.uk").host).toBe("www.example.co.uk");
    }
  });
});

describe("requestOrigin", () => {
  it("prefers the forwarded host and scheme Vercel sets", () => {
    const headers = new Headers({
      "x-forwarded-host": "www.example.co.uk, proxy",
      "x-forwarded-proto": "https, http",
      host: "internal:3000",
    });
    expect(requestOrigin(headers, "http://localhost:3000")).toBe(
      "https://www.example.co.uk",
    );
  });

  it("falls back to Host, then to the fallback", () => {
    expect(
      requestOrigin(new Headers({ host: "127.0.0.1:3210" }), "http://localhost:3210"),
    ).toBe("http://127.0.0.1:3210");
    expect(requestOrigin(new Headers(), "http://localhost:3000")).toBe(
      "http://localhost:3000",
    );
  });
});

describe("formatOrderDate", () => {
  it("uses UK time, so a late-night order keeps its UK date", () => {
    // 23:30 UTC on 31 Jul is 00:30 on 1 Aug in London (BST).
    expect(formatOrderDate("2026-07-31T23:30:00Z")).toBe("1 August 2026");
    expect(formatOrderDate("2026-12-02T10:00:00Z")).toBe("2 December 2026");
  });
});

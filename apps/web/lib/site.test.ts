import { describe, expect, it, vi } from "vitest";

import { absoluteUrl, parseSiteUrl } from "./site";

describe("parseSiteUrl", () => {
  it("adds the scheme people leave out", () => {
    expect(parseSiteUrl("www.example.co.uk")?.href).toBe("https://www.example.co.uk/");
  });

  it("keeps only the origin, so canonicals and JSON-LD agree", () => {
    expect(parseSiteUrl("https://example.com/store/")?.href).toBe("https://example.com/");
  });

  it("ignores empty and unusable values instead of throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseSiteUrl(undefined)).toBeNull();
    expect(parseSiteUrl("   ")).toBeNull();
    expect(parseSiteUrl("ftp://example.com")).toBeNull();
    expect(parseSiteUrl("https://exa mple.com")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("absoluteUrl", () => {
  it("resolves from the site root", () => {
    expect(absoluteUrl("/products/creatine")).toMatch(
      /^https?:\/\/[^/]+\/products\/creatine$/,
    );
  });
});

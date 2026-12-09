import { describe, expect, it } from "vitest";

import { describeError, describeForShopper, type StorefrontError } from "./errors";

const errors: StorefrontError[] = [
  { kind: "config", message: "SHOPIFY_STOREFRONT_TOKEN is empty" },
  { kind: "network", message: "fetch failed", cause: null },
  { kind: "http", status: 401, message: "Unauthorized" },
  { kind: "graphql", errors: [{ message: "Field 'x' doesn't exist" }] },
];

describe("describeError (for logs)", () => {
  it("names the kind and keeps the detail", () => {
    expect(describeError(errors[2]!)).toBe("Storefront HTTP 401: Unauthorized");
    expect(describeError(errors[3]!)).toContain("Field 'x' doesn't exist");
  });
});

describe("describeForShopper", () => {
  it("⚠️ never shows a shopper a token, status code or GraphQL detail", () => {
    for (const error of errors) {
      const text = describeForShopper(error);
      expect(text).not.toMatch(/SHOPIFY|401|Unauthorized|Field|fetch failed/);
    }
  });

  it("tells a shopper with no connection to check it", () => {
    expect(describeForShopper(errors[1]!)).toMatch(/Check your connection/);
  });

  it("passes Shopify's own words through for a refused add, which are written for shoppers", () => {
    expect(
      describeForShopper({ kind: "userError", errors: [{ message: "Only 2 left in stock." }] }),
    ).toBe("Only 2 left in stock.");
  });

  it("hides a refusal that quotes an internal id", () => {
    expect(
      describeForShopper({
        kind: "userError",
        errors: [{ message: "Merchandise gid://shopify/ProductVariant/1 not found" }],
      }),
    ).toBe("That item can't be added to your cart right now.");
  });
});

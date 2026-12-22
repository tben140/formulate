import { describe, expect, it } from "vitest";

import drawer from "../../../apps/theme/sections/cart-drawer.liquid?raw";
import { FREE_SHIPPING_THRESHOLD, freeShippingProgress } from "../src/free-shipping";

interface DrawerSchema {
  readonly settings: readonly { readonly id: string; readonly default: unknown }[];
}

// Liquid settings can change without a TypeScript change. Read the actual
// merchant defaults so a one-sided edit fails even on a clean checkout.
const schema = drawer.match(/{%-?\s*schema\s*-?%}([\s\S]+?){%-?\s*endschema\s*-?%}/)?.[1];
if (!schema) throw new Error("Cart drawer schema missing");
const { settings } = JSON.parse(schema) as DrawerSchema;
const setting = (id: string) => settings.find((entry) => entry.id === id)?.default;

describe("UK standard delivery on one-time purchases", () => {
  it("shares the currency and threshold with the Liquid drawer", () => {
    expect(setting("free_shipping_currency")).toBe(FREE_SHIPPING_THRESHOLD.currencyCode);
    expect(setting("free_shipping_threshold")).toBe(
      Number(FREE_SHIPPING_THRESHOLD.amount),
    );
  });

  it.each([
    { subtotal: "39.99", currencyCode: "GBP", expected: "away" },
    { subtotal: "40.00", currencyCode: "GBP", expected: "unlocked" },
    { subtotal: "40.01", currencyCode: "GBP", expected: "unlocked" },
    { subtotal: "40.01", currencyCode: "EUR", expected: "hidden" },
  ])("$currencyCode $subtotal is $expected", ({ subtotal, currencyCode, expected }) => {
    const result = freeShippingProgress({ amount: subtotal, currencyCode });
    expect(result?.kind ?? "hidden").toBe(expected);
    if (result?.kind === "away") expect(result.remaining.amount).toBe("0.01");
  });
});

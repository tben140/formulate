import { describe, expect, it } from "vitest";

import { mixedCartFixture } from "@/test/fixtures/cart";

import { toClientCart } from "./client-cart";

describe("toClientCart", () => {
  it("leaves out the cart's id, its attributes and the buyer", () => {
    const secret = "private-marker";
    const cart = {
      ...mixedCartFixture,
      id: `gid://shopify/Cart/example?key=${secret}`,
      attributes: [{ key: "_posthog_id", value: secret }],
      buyerIdentity: { countryCode: "GB" as const, customer: { id: secret } },
    };
    const sent = toClientCart(cart);
    expect(JSON.stringify(sent)).not.toContain(secret);
    expect(sent.lines).toEqual(mixedCartFixture.lines);
    expect(sent.checkoutUrl).toBe(mixedCartFixture.checkoutUrl);
  });
});

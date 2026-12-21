import assert from "node:assert/strict";
import { test } from "node:test";

import type { Cart } from "@formulate/shopify";

import { toClientCart } from "../lib/client-cart.ts";

test("cart props and action state omit server fields and retain checkout details", () => {
  const money = { amount: "12.00", currencyCode: "GBP" } as const;
  const cart = {
    id: "gid://shopify/Cart/example?key=private-marker",
    buyerIdentity: { countryCode: null, email: "private-marker" },
    checkoutUrl: "https://shop.example/checkout?session=keep",
    totalQuantity: 1,
    cost: { subtotalAmount: money, totalAmount: money, totalTaxAmount: null },
    lines: {
      nodes: [
        {
          id: "line",
          quantity: 1,
          cost: { totalAmount: money },
          merchandise: {
            id: "variant",
            title: "Small",
            availableForSale: true,
            image: null,
            price: money,
            selectedOptions: [],
            product: { handle: "tea", title: "Tea" },
          },
          sellingPlanAllocation: { sellingPlan: { id: "plan", name: "Monthly" } },
        },
      ],
    },
  };
  const result = toClientCart(cart satisfies Cart);
  assert.doesNotMatch(JSON.stringify(result), /private-marker|buyerIdentity/);
  assert.equal("id" in result, false);
  assert.equal(result.checkoutUrl, cart.checkoutUrl);
  assert.equal(result.lines.nodes[0]?.sellingPlanAllocation?.sellingPlan.name, "Monthly");
  assert.equal(result.lines.nodes[0]?.merchandise.product.handle, "tea");
  assert.equal(result.cost.subtotalAmount.amount, "12.00");
});

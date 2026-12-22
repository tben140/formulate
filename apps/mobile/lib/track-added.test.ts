import type { Cart } from "@formulate/shopify";

import { trackAdded } from "./track-added";

const mockCapture = jest.fn();
const mockTrack = jest.fn();
jest.mock("./product-analytics", () => ({
  analytics: () => ({ capture: mockCapture }),
}));
jest.mock("./klaviyo", () => ({
  trackEvent: (...args: unknown[]) => mockTrack(...args),
}));
jest.mock("./site", () => ({ SITE_ORIGIN: "https://www.example.co.uk" }));

const money = (amount: string) => ({ amount, currencyCode: "GBP" });
const line = (planId: string | null) => ({
  id: `line-${planId}`,
  quantity: 5,
  cost: { totalAmount: money("50.00"), amountPerQuantity: money("10.00") },
  sellingPlanAllocation: planId ? { sellingPlan: { id: planId, name: planId } } : null,
  merchandise: {
    id: "v1",
    title: "Default Title",
    price: money("10.00"),
    selectedOptions: [],
    product: { id: "p1", handle: "creatine", title: "Creatine" },
  },
});
const cart = {
  id: "c",
  checkoutUrl: "https://shop.example.co.uk/c",
  cost: { subtotalAmount: money("100.00"), totalAmount: money("100.00") },
  lines: { nodes: [line(null), line("plan-90")] },
} as unknown as Cart;

beforeEach(() => jest.clearAllMocks());

it("reports the units added, not the line's total, to both services", () => {
  trackAdded(cart, { variantId: "v1", planId: "plan-90", quantity: 3 });
  expect(mockCapture.mock.calls[0]?.[1]).toMatchObject({ quantity: 3 });
  expect(JSON.stringify(mockTrack.mock.calls[0])).toMatch(/"AddedItemQuantity":3/);
});

it("reports the line paid for, not the same product given free", () => {
  const free = {
    ...line(null),
    cost: { totalAmount: money("0.00"), amountPerQuantity: money("0.00") },
    parentRelationship: { parent: { id: "line-other" } },
  };
  const both = { ...cart, lines: { nodes: [free, line(null)] } } as unknown as Cart;
  trackAdded(both, { variantId: "v1", quantity: 1 });
  expect(mockCapture.mock.calls[0]?.[1]).toMatchObject({ price: 10 });
});

it("reports nothing for a line that isn't there", () => {
  trackAdded(cart, { variantId: "v2", quantity: 1 });
  expect(mockCapture).not.toHaveBeenCalled();
  expect(mockTrack).not.toHaveBeenCalled();
});

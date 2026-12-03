import { fireEvent, render, screen } from "@testing-library/react-native";

import { CartSheet } from "./cart-sheet";

/**
 * The app's cart, with the cart hooks stubbed: the hooks themselves are
 * lib/use-cart.test.tsx's job. This is the sheet: lines, subscription label,
 * quantity buttons, line errors, checkout handed to Shopify's sheet.
 */

const mockUpdate = jest.fn();
const mockPresent = jest.fn();
let mockState: {
  cart: unknown;
  busy: Set<string>;
  isPending: boolean;
  lineError: Error | null;
};

jest.mock("../lib/use-cart", () => ({
  useOptimisticCart: () => mockState,
  useUpdateCartLine: () => ({ mutate: mockUpdate, lineError: mockState.lineError }),
  useClearCart: () => ({ mutate: jest.fn() }),
}));
jest.mock("../lib/checkout", () => ({
  useCheckout: () => ({
    present: mockPresent,
    addEventListener: () => ({ remove() {} }),
  }),
}));
jest.mock("../lib/klaviyo", () => ({ trackEvent: jest.fn() }));
jest.mock("../lib/product-analytics", () => ({ analytics: () => null }));
jest.mock("../lib/site", () => ({ SITE_ORIGIN: "https://www.example.co.uk" }));
jest.mock("./shop-image", () => ({ ShopImage: () => null }));

const money = (amount: string) => ({ amount, currencyCode: "GBP" });
const CART = {
  id: "c",
  checkoutUrl: "https://shop.example.co.uk/cart/c/abc",
  totalQuantity: 3,
  cost: { subtotalAmount: money("32.40"), totalAmount: money("32.40") },
  lines: {
    nodes: [
      {
        id: "line-1",
        quantity: 1,
        cost: { totalAmount: money("14.40") },
        sellingPlanAllocation: {
          sellingPlan: { name: "Deliver every 30 days, save 10%" },
        },
        merchandise: {
          id: "gid://shopify/ProductVariant/11",
          title: "60 capsules",
          image: null,
          price: money("14.40"),
          product: {
            id: "gid://shopify/Product/1",
            handle: "magnesium-glycinate",
            title: "Magnesium Glycinate",
          },
        },
      },
      {
        id: "line-2",
        quantity: 2,
        cost: { totalAmount: money("18.00") },
        sellingPlanAllocation: null,
        merchandise: {
          id: "gid://shopify/ProductVariant/21",
          title: "Default Title",
          image: null,
          price: money("9.00"),
          product: {
            id: "gid://shopify/Product/2",
            handle: "creatine",
            title: "Creatine",
          },
        },
      },
    ],
  },
};

beforeEach(() => {
  mockUpdate.mockReset();
  mockPresent.mockReset();
  mockState = { cart: CART, busy: new Set(), isPending: false, lineError: null };
});

describe("CartSheet", () => {
  it("says the cart is empty", async () => {
    mockState.cart = null;
    await render(<CartSheet visible onClose={jest.fn()} />);
    expect(screen.getByText("Your cart is empty.")).toBeOnTheScreen();
  });

  it("lists lines with the subscription named, and no 'Default Title'", async () => {
    await render(<CartSheet visible onClose={jest.fn()} />);
    expect(screen.getByText("Magnesium Glycinate")).toBeOnTheScreen();
    expect(screen.getByText("Deliver every 30 days, save 10%")).toBeOnTheScreen();
    expect(screen.queryByText("Default Title")).toBeNull();
    expect(screen.getByLabelText("Quantity 2")).toBeOnTheScreen();
  });

  it("changes a quantity by one either way", async () => {
    await render(<CartSheet visible onClose={jest.fn()} />);
    await fireEvent.press(
      screen.getByRole("button", { name: "Increase quantity of Creatine" }),
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Decrease quantity of Creatine" }),
    );
    expect(mockUpdate.mock.calls).toEqual([
      [{ lineId: "line-2", quantity: 3 }],
      [{ lineId: "line-2", quantity: 1 }],
    ]);
  });

  it("shows a failed change as an alert", async () => {
    mockState.lineError = new Error("Only 2 left in stock.");
    await render(<CartSheet visible onClose={jest.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Only 2 left in stock.");
  });

  it("hands checkout to Shopify's sheet with the cart's URL", async () => {
    await render(<CartSheet visible onClose={jest.fn()} />);
    await fireEvent.press(screen.getByText("Checkout"));
    expect(mockPresent).toHaveBeenCalledWith(CART.checkoutUrl);
  });

  it("holds checkout while a line change is in flight", async () => {
    mockState.busy = new Set(["line-2"]);
    await render(<CartSheet visible onClose={jest.fn()} />);
    expect(screen.getByText("Updating your cart…")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Updating your cart…"));
    expect(mockPresent).not.toHaveBeenCalled();
  });

  it("closes", async () => {
    const onClose = jest.fn();
    await render(<CartSheet visible onClose={onClose} />);
    await fireEvent.press(screen.getByRole("button", { name: "Close cart" }));
    expect(onClose).toHaveBeenCalled();
  });
});

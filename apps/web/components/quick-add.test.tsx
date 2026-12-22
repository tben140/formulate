import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { axe } from "jest-axe";
import { beforeEach, expect, it, vi } from "vitest";

import { QuickAdd } from "./quick-add";

const openCart = vi.hoisted(() => vi.fn());

vi.mock("./cart-provider", () => ({ useCartUi: () => ({ openCart }) }));
vi.mock("./analytics-id-field", () => ({ AnalyticsIdField: () => null }));
vi.mock("@/lib/klaviyo", () => ({ track: vi.fn() }));
vi.mock("@/lib/product-analytics", () => ({ analytics: vi.fn() }));
const addToCart = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/cart", () => ({ addToCart }));

beforeEach(() => {
  openCart.mockReset();
  addToCart.mockResolvedValue({
    status: "success",
    addedQuantity: 0,
    message: "No more stock is available.",
  });
});

it("hands a gift warning to the cart, which outlives this form", async () => {
  const message = "Product added. We couldn't add your free gift.";
  addToCart.mockResolvedValue({ status: "success", giftMissing: true, message });
  render(<QuickAdd variantId="42" productTitle="Vitamin D" />);
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(openCart).toHaveBeenCalledWith(message));
});

it("keeps the stock warning visible and announces it without opening the drawer", async () => {
  render(<QuickAdd variantId="42" productTitle="Vitamin D" />);
  fireEvent.click(screen.getByRole("button"));
  const warning = "No more stock is available.";
  expect(
    await screen.findByText(warning, { selector: '[aria-hidden="true"]' }),
  ).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(warning);
  expect(openCart).not.toHaveBeenCalled();
});

it("has no axe violations after a stock warning", async () => {
  const { container } = render(<QuickAdd variantId="42" productTitle="Vitamin D" />);
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText("No more stock is available.", {
    selector: '[aria-hidden="true"]',
  });
  expect(await axe(container)).toHaveNoViolations();
});

import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { expect, it } from "vitest";

import { CartButton, CartCount } from "./cart-button";
import { CartProvider } from "./cart-provider";

const button = (quantity: number | null) => (
  <CartProvider siteOrigin="https://www.example.co.uk">
    <CartButton>
      <CartCount quantity={quantity} />
    </CartButton>
  </CartProvider>
);

it("names the count, and never calls a cart that's still loading empty", async () => {
  const { container, rerender } = render(button(null));
  const trigger = screen.getByRole("button", { name: "Open cart, loading" });
  for (const [quantity, name] of [
    [0, "Open cart, empty"],
    [1, "Open cart, 1 item"],
    [3, "Open cart, 3 items"],
  ] as const) {
    rerender(button(quantity));
    expect(screen.getByRole("button", { name })).toBe(trigger);
  }
  expect(await axe(container)).toHaveNoViolations();
});

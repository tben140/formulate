import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { CartProvider, useCartUi } from "./cart-provider";
import { CartDrawer } from "./cart-drawer";

vi.mock("@/app/actions/cart", () => ({}));
vi.mock("@/lib/klaviyo", () => ({ track: vi.fn() }));
vi.mock("@/lib/product-analytics", () => ({ analytics: () => null }));

// jsdom's dialog has neither method.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const Opener = () => {
  const { openCart } = useCartUi();
  return (
    <>
      <button onClick={() => openCart("Only 2 were added.")}>Add</button>
      <button onClick={() => openCart()}>View</button>
    </>
  );
};

it("shows an add's message inside the drawer, and forgets it on close", async () => {
  const user = userEvent.setup();
  render(
    <CartProvider siteOrigin="https://www.example.co.uk">
      <Opener />
      <CartDrawer reference="" cart={null} />
    </CartProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByRole("dialog")).toContainElement(screen.getByRole("alert"));
  expect(screen.getByRole("alert")).toHaveTextContent("Only 2 were added.");

  await user.click(screen.getByRole("button", { name: /^Close/ }));
  await user.click(screen.getByRole("button", { name: "View" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

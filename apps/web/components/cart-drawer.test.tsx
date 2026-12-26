import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mixedCartFixture } from "@/test/fixtures/cart";

const mocks = vi.hoisted(() => ({
  removeCartLine: vi.fn(),
  updateCartLine: vi.fn(),
  track: vi.fn(),
  closeCart: vi.fn(),
}));

vi.mock("@/app/actions/cart", () => ({
  removeCartLine: mocks.removeCartLine,
  updateCartLine: mocks.updateCartLine,
}));
vi.mock("@/lib/klaviyo", () => ({ track: mocks.track }));
vi.mock("@/lib/product-analytics", () => ({ analytics: () => null }));
vi.mock("./cart-provider", () => ({
  CART_DRAWER_TITLE_ID: "cart-drawer-title",
  useCartUi: () => ({
    open: true,
    closeCart: mocks.closeCart,
    siteOrigin: "https://www.example.co.uk",
  }),
}));

const { CartDrawer } = await import("./cart-drawer");

// jsdom's dialog has no showModal; the drawer only needs it to open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const drawer = () => screen.getByRole("dialog", { name: "Shopping cart" });

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});

describe("CartDrawer", () => {
  it("says the cart is empty, with no checkout link", () => {
    render(<CartDrawer cart={null} />);
    expect(within(drawer()).getByText("Your cart is empty.")).toBeInTheDocument();
    expect(
      within(drawer()).queryByRole("link", { name: "Checkout" }),
    ).not.toBeInTheDocument();
  });

  it("lists each line, marks the subscription, and totals the cart", () => {
    render(<CartDrawer cart={mixedCartFixture} />);
    const view = within(drawer());
    expect(view.getByRole("heading", { name: /Cart\s+3 items/ })).toBeInTheDocument();
    expect(view.getByText("Magnesium Glycinate")).toBeInTheDocument();
    expect(view.getByText("Deliver every 30 days, save 10%")).toBeInTheDocument();
    // Shopify's "Default Title" is never shown as a variant name.
    expect(view.queryByText("Default Title")).not.toBeInTheDocument();
    expect(view.getByText("£32.40")).toBeInTheDocument();
    expect(view.getByLabelText("Quantity for Creatine Monohydrate")).toHaveValue(2);
  });

  it("checks out on Shopify with a real link, and tells Klaviyo", async () => {
    const user = userEvent.setup();
    render(<CartDrawer cart={mixedCartFixture} />);
    const checkout = within(drawer()).getByRole("link", { name: "Checkout" });
    expect(checkout).toHaveAttribute("href", mixedCartFixture.checkoutUrl);
    checkout.addEventListener("click", (event) => event.preventDefault());
    await user.click(checkout);
    expect(mocks.track).toHaveBeenCalledWith("Started Checkout", expect.any(Object));
  });

  it("removes a line straight away, before Shopify answers", async () => {
    let finish: (value: object) => void = () => {};
    mocks.removeCartLine.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<CartDrawer cart={mixedCartFixture} />);
    await user.click(
      within(drawer()).getByRole("button", {
        name: /^Remove\s*Creatine Monohydrate from cart$/,
      }),
    );
    expect(within(drawer()).queryByText("Creatine Monohydrate")).not.toBeInTheDocument();
    // Checkout waits until the change has landed.
    expect(within(drawer()).getByText("Updating your cart…")).toBeInTheDocument();
    const form = mocks.removeCartLine.mock.calls[0]![0] as FormData;
    expect(form.get("lineId")).toBe("gid://shopify/CartLine/2");
    finish({});
  });

  it("moves focus to the heading when a line goes, by Remove or by 0", async () => {
    mocks.removeCartLine.mockResolvedValue({});
    mocks.updateCartLine.mockResolvedValue({});
    const user = userEvent.setup();
    render(<CartDrawer cart={mixedCartFixture} />);
    const heading = within(drawer()).getByRole("heading", { level: 2 });
    await user.click(
      within(drawer()).getByRole("button", {
        name: /^Remove\s*Creatine Monohydrate from cart$/,
      }),
    );
    expect(heading).toHaveFocus();

    const quantity = await within(drawer()).findByLabelText(
      "Quantity for Magnesium Glycinate",
    );
    await user.clear(quantity);
    await user.type(quantity, "0{Enter}");
    expect(mocks.updateCartLine).toHaveBeenCalled();
    expect(heading).toHaveFocus();
  });

  it("doesn't take an emptied quantity box as a removal", async () => {
    const user = userEvent.setup();
    render(<CartDrawer cart={mixedCartFixture} />);
    const quantity = within(drawer()).getByLabelText("Quantity for Magnesium Glycinate");
    await user.clear(quantity);
    await user.click(within(drawer()).getAllByRole("button", { name: "Update" })[0]!);
    expect(quantity).toBeInvalid();
    expect(mocks.updateCartLine).not.toHaveBeenCalled();
    expect(within(drawer()).getByText("Magnesium Glycinate")).toBeInTheDocument();
  });

  it("explains a failed change", async () => {
    mocks.updateCartLine.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<CartDrawer cart={mixedCartFixture} />);
    const quantity = within(drawer()).getByLabelText("Quantity for Magnesium Glycinate");
    await user.clear(quantity);
    await user.type(quantity, "3");
    await user.click(within(drawer()).getAllByRole("button", { name: "Update" })[0]!);
    expect(await within(drawer()).findByRole("alert")).toHaveTextContent(
      "Your cart couldn't be updated",
    );
  });

  it("closes from its Close button", async () => {
    const user = userEvent.setup();
    render(<CartDrawer cart={mixedCartFixture} />);
    await user.click(within(drawer()).getByRole("button", { name: /^Close\s*cart$/ }));
    expect(mocks.closeCart).toHaveBeenCalled();
  });

  it("has no axe violations", async () => {
    const { container } = render(<CartDrawer cart={mixedCartFixture} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

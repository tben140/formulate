import type { CartSuggestion } from "@formulate/shopify";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mixedCartFixture } from "@/test/fixtures/cart";

const mocks = vi.hoisted(() => ({
  addToCart: vi.fn(),
  removeCartLine: vi.fn(),
  updateCartLine: vi.fn(),
  track: vi.fn(),
  closeCart: vi.fn(),
}));

vi.mock("@/app/actions/cart", () => ({
  addToCart: mocks.addToCart,
  removeCartLine: mocks.removeCartLine,
  updateCartLine: mocks.updateCartLine,
}));
// The real button renders nothing until its script loads.
vi.mock("@shopify/hydrogen/react", () => ({
  ShopPayButton: () => <button type="button">Shop Pay</button>,
}));
vi.mock("@/lib/klaviyo", () => ({ track: mocks.track }));
vi.mock("@/lib/product-analytics", () => ({ analytics: () => null }));
vi.mock("./analytics-id-field", () => ({ AnalyticsIdField: () => null }));
vi.mock("./cart-provider", async () => {
  const { useState } = await import("react");
  return {
    CART_DRAWER_TITLE_ID: "cart-drawer-title",
    useCartUi: () => {
      const [notice, setNotice] = useState<string | null>(null);
      return {
        open: true,
        closeCart: mocks.closeCart,
        notice,
        setNotice,
        siteOrigin: "https://www.example.co.uk",
      };
    },
  };
});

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
    render(<CartDrawer reference="shown" cart={null} />);
    expect(within(drawer()).getByText("Your cart is empty.")).toBeInTheDocument();
    expect(
      within(drawer()).queryByRole("link", { name: "Checkout" }),
    ).not.toBeInTheDocument();
  });

  it("lists each line, marks the subscription, and totals the cart", () => {
    render(<CartDrawer reference="shown" cart={mixedCartFixture} />);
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
    render(<CartDrawer reference="shown" cart={mixedCartFixture} />);
    const checkout = within(drawer()).getByRole("link", { name: "Checkout" });
    expect(checkout).toHaveAttribute("href", "/checkout?basket=shown");
    checkout.addEventListener("click", (event) => event.preventDefault());
    await user.click(checkout);
    expect(mocks.track).toHaveBeenCalledWith("Started Checkout", expect.any(Object));
  });

  it("removes a line straight away, before Shopify answers", async () => {
    let finish: (value: object) => void = () => {};
    mocks.removeCartLine.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<CartDrawer reference="shown" cart={mixedCartFixture} />);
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

  it("explains a failed change", async () => {
    mocks.updateCartLine.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<CartDrawer reference="shown" cart={mixedCartFixture} />);
    const quantity = within(drawer()).getByLabelText("Quantity for Magnesium Glycinate");
    await user.clear(quantity);
    await user.type(quantity, "3");
    await user.click(within(drawer()).getAllByRole("button", { name: "Update" })[0]!);
    expect(await within(drawer()).findByRole("alert")).toHaveTextContent(
      "Your cart couldn't be updated",
    );
    // Any way of closing fires this; reopening mustn't show the old error.
    fireEvent(drawer(), new Event("close"));
    expect(within(drawer()).queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.closeCart).toHaveBeenCalled();
  });

  it("forgets a change that fails after the drawer closed", async () => {
    let fail = (_reason: Error) => {};
    mocks.removeCartLine.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const user = userEvent.setup();
    render(<CartDrawer reference="shown" cart={mixedCartFixture} />);
    await user.click(
      screen.getByRole("button", { name: /^Remove\s*Creatine Monohydrate from cart$/ }),
    );
    fireEvent(drawer(), new Event("close"));
    fail(new Error("offline"));
    // The change has finished once Checkout is back.
    expect(
      await within(drawer()).findByRole("link", { name: "Checkout" }),
    ).toBeInTheDocument();
    expect(within(drawer()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closes from its Close button", async () => {
    const user = userEvent.setup();
    render(<CartDrawer reference="shown" cart={mixedCartFixture} />);
    await user.click(within(drawer()).getByRole("button", { name: /^Close\s*cart$/ }));
    expect(mocks.closeCart).toHaveBeenCalled();
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <CartDrawer reference="shown" cart={mixedCartFixture} />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});

const product: CartSuggestion["product"] = {
  id: "extra",
  title: "Extra",
  handle: "extra",
  availableForSale: true,
  featuredImage: null,
  variants: { nodes: [{ id: "v", availableForSale: true }] },
  priceRange: { minVariantPrice: { amount: "12", currencyCode: "GBP" } },
};

it("⚠️ forgets a suggestion's message that arrives after the drawer closed", async () => {
  let finish: (state: object) => void = () => {};
  mocks.addToCart.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  render(
    <CartDrawer
      reference="shown"
      cart={mixedCartFixture}
      suggestions={[{ kind: "add", product, variantId: "v" }]}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: /Add\s*Extra/ }));
  fireEvent(drawer(), new Event("close"));
  finish({ status: "success", message: "Only 2 were in stock." });
  // The add has finished once its button is ready again.
  expect(await screen.findByRole("button", { name: /^Add\s*Extra/ })).toBeEnabled();
  expect(screen.queryByText("Only 2 were in stock.")).not.toBeInTheDocument();
});

it("keeps a gift warning after the added suggestion disappears", async () => {
  const user = userEvent.setup();
  mocks.addToCart.mockResolvedValueOnce({
    status: "success",
    message: "Check the gift.",
    giftMissing: true,
  });
  mocks.removeCartLine.mockResolvedValueOnce({ message: "That didn't work." });
  const { rerender } = render(
    <CartDrawer
      reference="shown"
      cart={mixedCartFixture}
      suggestions={[{ kind: "add", product, variantId: "v" }]}
    />,
  );
  await user.click(screen.getByRole("button", { name: /Add\s*Extra/ }));
  expect(await screen.findByText("Check the gift.")).toBeInTheDocument();
  rerender(<CartDrawer reference="shown" cart={mixedCartFixture} />);
  expect(screen.getByText("Check the gift.")).toBeInTheDocument();

  // Another change, and its own error, don't settle the gift.
  await user.click(
    screen.getByRole("button", { name: /^Remove\s*Creatine Monohydrate from cart$/ }),
  );
  expect(await screen.findByText("That didn't work.")).toBeInTheDocument();
  expect(screen.getByText("Check the gift.")).toBeInTheDocument();
});

it("offers Shop Pay only when every line is loaded and none is a subscription", async () => {
  const oneTime = mixedCartFixture.lines.nodes.filter(
    (line) => !line.sellingPlanAllocation,
  );
  const loaded = oneTime.reduce((sum, line) => sum + line.quantity, 0);
  const cart = { ...mixedCartFixture, lines: { nodes: oneTime }, totalQuantity: loaded };
  const { rerender } = render(<CartDrawer reference="shown" cart={cart} />);
  // The button's code loads once the drawer is open.
  expect(await screen.findByRole("button", { name: "Shop Pay" })).toBeInTheDocument();
  rerender(
    <CartDrawer reference="shown" cart={{ ...cart, totalQuantity: loaded + 1 }} />,
  );
  expect(screen.queryByRole("button", { name: "Shop Pay" })).not.toBeInTheDocument();
});

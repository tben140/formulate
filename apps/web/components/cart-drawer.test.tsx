import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mixedCartFixture } from "@/test/fixtures/cart";

const mocks = vi.hoisted(() => ({
  removeCartLine: vi.fn(),
  updateCartLine: vi.fn(),
  track: vi.fn(),
  closeCart: vi.fn(),
  beforeCheckout: vi.fn<() => Promise<unknown> | null>(() => null),
  leaveTo: vi.fn(),
}));

vi.mock("@/app/actions/cart", () => ({
  removeCartLine: mocks.removeCartLine,
  updateCartLine: mocks.updateCartLine,
}));
vi.mock("@/lib/cart-cleanup", () => ({
  beforeCheckout: mocks.beforeCheckout,
  leaveTo: mocks.leaveTo,
}));
vi.mock("@/lib/klaviyo", () => ({ track: mocks.track }));
vi.mock("@/lib/product-analytics", () => ({ analytics: () => null }));
vi.mock("./cart-provider", () => ({
  CART_BUTTON_ID: "cart-button",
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
  it("announces a pending cart without claiming it is empty", () => {
    render(<CartDrawer cart={null} loading />);
    expect(within(drawer()).getByText("Loading your cart…")).toHaveAttribute(
      "role",
      "status",
    );
    expect(within(drawer()).queryByText("Your cart is empty.")).not.toBeInTheDocument();
    expect(within(drawer()).getByRole("button", { name: "Close cart" })).toBeEnabled();
  });
  it("on closing, sends focus to the cart button only if it was lost", () => {
    render(
      <>
        <button id="cart-button">Cart</button>
        <button>Add to cart</button>
        <CartDrawer cart={null} />
      </>,
    );
    const opener = screen.getByRole("button", { name: "Add to cart" });
    opener.focus();
    fireEvent(drawer(), new Event("close"));
    expect(opener).toHaveFocus();
    opener.blur();
    fireEvent(drawer(), new Event("close"));
    expect(screen.getByRole("button", { name: "Cart" })).toHaveFocus();
  });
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

  describe("while a withdrawal of consent is being cleaned up", () => {
    const url = mixedCartFixture.checkoutUrl;
    const setUp = () => {
      let finish: (value?: unknown) => void = () => {};
      mocks.beforeCheckout.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      render(<CartDrawer cart={mixedCartFixture} />);
      const settle = async () => {
        finish();
        await new Promise((resolve) => setTimeout(resolve));
      };
      return { settle, link: within(drawer()).getByRole("link", { name: "Checkout" }) };
    };

    it("leaves for checkout only once it's done", async () => {
      const { settle, link } = setUp();
      expect(fireEvent.click(link)).toBe(false);
      expect(mocks.leaveTo).not.toHaveBeenCalled();
      await settle();
      expect(mocks.leaveTo).toHaveBeenCalledExactlyOnceWith(url, null);
    });

    it.each([
      ["Ctrl", (link: HTMLElement) => fireEvent.click(link, { ctrlKey: true })],
      ["Meta", (link: HTMLElement) => fireEvent.click(link, { metaKey: true })],
      [
        "middle",
        (link: HTMLElement) =>
          fireEvent(
            link,
            new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }),
          ),
      ],
    ])("keeps a %s click in a new tab", async (_name, click) => {
      const tab = { close: vi.fn() } as unknown as Window;
      const open = vi.spyOn(window, "open").mockReturnValue(tab);
      const { settle, link } = setUp();
      expect(click(link)).toBe(false);
      expect(open).toHaveBeenCalledOnce();
      await settle();
      expect(mocks.leaveTo).toHaveBeenCalledExactlyOnceWith(url, tab);
      open.mockRestore();
    });

    it("starts it when the link's menu opens, which can open checkout without a click", () => {
      const { link } = setUp();
      expect(fireEvent.contextMenu(link)).toBe(true);
      expect(mocks.beforeCheckout).toHaveBeenCalled();
    });

    it("tells the page it's closed as soon as Escape is pressed", () => {
      setUp();
      fireEvent(drawer(), new Event("cancel"));
      expect(mocks.closeCart).toHaveBeenCalledOnce();
    });

    // The dialog's own `close` event only follows later.
    it.each([
      ["closed", () => fireEvent(drawer(), new Event("close"))],
      ["dismissed with Escape", () => fireEvent(drawer(), new Event("cancel"))],
      [
        "dismissed with Close",
        () =>
          fireEvent.click(within(drawer()).getByRole("button", { name: "Close cart" })),
      ],
      ["dismissed from the backdrop", () => fireEvent.click(drawer())],
    ])("stays when the drawer is %s first", async (_name, leave) => {
      const { settle, link } = setUp();
      fireEvent.click(link);
      leave();
      await settle();
      expect(mocks.leaveTo).not.toHaveBeenCalled();
    });

    it("⚠️ stays when a cart change starts first", async () => {
      let finishChange: (value: object) => void = () => {};
      mocks.removeCartLine.mockReturnValue(
        new Promise((resolve) => (finishChange = resolve)),
      );
      const { settle, link } = setUp();
      fireEvent.click(link);
      await userEvent.click(
        within(drawer()).getByRole("button", { name: /^Remove\s*Creatine/ }),
      );
      await settle();
      expect(mocks.leaveTo).not.toHaveBeenCalled();
      finishChange({});
    });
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

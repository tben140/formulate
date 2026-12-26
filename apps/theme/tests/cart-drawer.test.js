import { screen, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addItem: vi.fn(),
  changeItem: vi.fn(),
  readCart: vi.fn(),
}));
vi.mock("@theme/cart-api", async (original) => ({
  ...(await original()),
  addItem: mocks.addItem,
  changeItem: mocks.changeItem,
  readCart: mocks.readCart,
}));

const { CartRefusal } = await import("@theme/cart-api");
const { openCartDrawer, replaceCartDrawer, showHeldNotice } =
  await import("@theme/cart-drawer");

// jsdom's dialog has no showModal.
HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function () {
  this.removeAttribute("open");
};

/** A cart-drawer section, shaped like sections/cart-drawer.liquid. */
const section = (count, freeShipping, lines = "") => `
  <div class="cart-drawer-section" data-item-count="${count}">
    <p data-free-shipping-message>${freeShipping}</p>
    <ul>${lines}</ul>
    <form action="/cart" method="post"><button type="submit" name="checkout">Checkout</button></form>
    <div class="cart-drawer__express" data-testid="wallets"></div>
  </div>`;

const line = (key, title) => `
  <li class="cart-line"><div class="cart-line__body">
    <p class="cart-line__title">${title}</p>
    <form><input type="hidden" name="id" value="${key}">
      <label>Quantity for ${title}<input name="quantity" type="number" value="1"></label>
      <button type="submit">Update</button>
    </form>
  </div></li>`;

const mount = (
  inner = section(1, "£25.60 away from free delivery", line("12:a", "Creatine")),
) => {
  document.body.innerHTML = `
    <cart-drawer data-change-error-label="Your cart couldn't be updated.">
      <dialog aria-label="Cart">
        <button type="button" class="cart-drawer__close">Close</button>
        ${inner}
      </dialog>
    </cart-drawer>`;
};

/** Mounts and opens: a closed dialog's contents aren't in the accessibility tree. */
const mountOpen = (inner) => {
  mount(inner);
  openCartDrawer();
};

const dialog = () => /** @type {HTMLDialogElement} */ (document.querySelector("dialog"));

beforeEach(() => {
  mocks.addItem.mockReset();
  mocks.changeItem.mockReset();
  mocks.readCart.mockReset();
  vi.stubGlobal("requestAnimationFrame", (/** @type {FrameRequestCallback} */ cb) => {
    cb(0);
    return 1;
  });
});

it("shows a held gift warning on the cart page, once", () => {
  const load = () => {
    document.body.innerHTML = `<p role="alert" data-cart-notice hidden></p>`;
    showHeldNotice();
  };
  sessionStorage.setItem("cart-notice", "We couldn't add your free gift.");
  load();
  expect(screen.getByRole("alert")).toHaveTextContent("We couldn't add your free gift.");
  load();
  expect(screen.queryByRole("alert")).toBeNull();
});

describe("<cart-drawer>", () => {
  it("opens and closes", async () => {
    const user = userEvent.setup();
    mount();
    openCartDrawer();
    expect(dialog().open).toBe(true);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog().open).toBe(false);
  });

  it("swaps in Shopify's re-rendered section and tells the header the new count", () => {
    mount();
    const updated = vi.fn();
    document.addEventListener("cart:updated", updated);
    replaceCartDrawer({
      "cart-drawer": section(3, "You've got free delivery", line("13:b", "Omega-3")),
    });
    expect(screen.getByText("Omega-3")).toBeInTheDocument();
    expect(screen.queryByText("Creatine")).not.toBeInTheDocument();
    expect(updated.mock.calls[0]?.[0].detail).toEqual({ itemCount: 3 });
  });

  it("announces a change in the free-delivery message once the drawer opens", () => {
    mount();
    replaceCartDrawer({ "cart-drawer": section(2, "You've got free delivery") });
    const announcer = within(dialog()).getAllByRole("status", { hidden: true })[0];
    expect(announcer).toHaveTextContent("");
    openCartDrawer();
    expect(announcer).toHaveTextContent("You've got free delivery");
  });

  it("changes a line's quantity by its key", async () => {
    mocks.changeItem.mockResolvedValue({ sections: { "cart-drawer": section(2, "") } });
    const user = userEvent.setup();
    mountOpen();
    const quantity = screen.getByLabelText("Quantity for Creatine");
    await user.clear(quantity);
    await user.type(quantity, "2");
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(mocks.changeItem).toHaveBeenCalledWith("12:a", 2);
  });

  it("reads the cart again when another change redrew it first", async () => {
    mountOpen();
    /** @type {(value: unknown) => void} */
    let answer = () => {};
    mocks.changeItem.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    mocks.readCart.mockResolvedValue({
      sections: { "cart-drawer": section(2, "", line("41:a", "Omega-3")) },
    });
    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    replaceCartDrawer({ "cart-drawer": section(1, "", line("40:a", "Whey")) });
    answer({ sections: { "cart-drawer": section(1, "", line("12:a", "Creatine")) } });
    expect(await screen.findByText("Omega-3")).toBeInTheDocument();
    expect(screen.queryByText("Whey")).toBeNull();
    expect(screen.queryByText("Creatine")).toBeNull();
  });

  it("⚠️ holds the wallet buttons until every change is saved", async () => {
    mountOpen();
    /** @type {((value: unknown) => void)[]} */
    const answers = [];
    mocks.changeItem.mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const sections = { "cart-drawer": section(1, "", line("12:a", "Creatine")) };
    mocks.readCart.mockResolvedValue({ sections });
    expect(screen.getByTestId("wallets")).not.toHaveAttribute("inert");
    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    const before = screen.getByTestId("wallets");
    answers[0]?.({ sections });
    await vi.waitFor(() => expect(screen.getByTestId("wallets")).not.toBe(before));
    expect(screen.getByTestId("wallets")).toHaveAttribute("inert");
    answers[1]?.({ sections });
    await vi.waitFor(() =>
      expect(screen.getByTestId("wallets")).not.toHaveAttribute("inert"),
    );
  });

  it("explains a refused change in Shopify's words, beside the line", async () => {
    mocks.changeItem.mockRejectedValue(new CartRefusal("Only 2 left."));
    const user = userEvent.setup();
    mountOpen();
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Only 2 left.");
  });

  it("explains a network failure in its own words", async () => {
    mocks.changeItem.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    mountOpen();
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Your cart couldn't be updated.");
  });

  it("leaves the checkout form to the browser", async () => {
    const user = userEvent.setup();
    mountOpen();
    /** @type {boolean | undefined} */
    let cancelled;
    // Cancelled here only so jsdom doesn't try to navigate; what matters is
    // whether the drawer cancelled it first.
    const submitted = vi.fn((/** @type {Event} */ event) => {
      cancelled = event.defaultPrevented;
      event.preventDefault();
    });
    document.addEventListener("submit", submitted);
    await user.click(screen.getByRole("button", { name: "Checkout" }));
    expect(submitted).toHaveBeenCalled();
    expect(cancelled).toBe(false);
    expect(mocks.changeItem).not.toHaveBeenCalled();
    document.removeEventListener("submit", submitted);
  });
});

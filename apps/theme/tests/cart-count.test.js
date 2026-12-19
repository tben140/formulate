import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ openCartDrawer: vi.fn() }));
vi.mock("@theme/cart-drawer", () => ({ openCartDrawer: mocks.openCartDrawer }));
await import("@theme/cart-count");

const mount = () => {
  document.body.innerHTML = `
    <cart-count>
      <a ref="link" href="/cart" aria-label="Open cart, empty">Cart
        <span ref="badge" aria-hidden="true" hidden>0</span></a>
    </cart-count>`;
};

const update = (itemCount) =>
  document.dispatchEvent(new CustomEvent("cart:updated", { detail: { itemCount } }));

describe("<cart-count>", () => {
  it("opens the drawer instead of following the link", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("link"));
    expect(mocks.openCartDrawer).toHaveBeenCalledOnce();
  });

  it("keeps the badge and the spoken name in step with the cart", () => {
    mount();
    update(1);
    expect(screen.getByRole("link", { name: "Open cart, 1 item" })).toBeInTheDocument();
    update(3);
    expect(screen.getByRole("link", { name: "Open cart, 3 items" })).toBeInTheDocument();
    expect(document.querySelector("[ref=badge]")).toHaveTextContent("3");
    update(0);
    expect(screen.getByRole("link", { name: "Open cart, empty" })).toBeInTheDocument();
    expect(document.querySelector("[ref=badge]")).not.toBeVisible();
  });
});

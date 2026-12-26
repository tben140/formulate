import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { productFixture, SEED_PLAN, SUBSCRIBE_PLAN } from "@/test/fixtures/product";

const mocks = vi.hoisted(() => ({ addToCart: vi.fn(), openCart: vi.fn() }));

vi.mock("@/app/actions/cart", () => ({ addToCart: mocks.addToCart }));
vi.mock("@/lib/klaviyo", () => ({ track: vi.fn(), notifyWhenBackInStock: vi.fn() }));
vi.mock("@/lib/product-analytics", () => ({
  analytics: () => null,
  storedDistinctId: () => null,
  subscribeToStoredDistinctId: () => () => {},
}));
vi.mock("./cart-provider", () => ({
  useCartUi: () => ({
    openCart: mocks.openCart,
    siteOrigin: "https://www.example.co.uk",
  }),
}));

const { AddToCartForm } = await import("./add-to-cart-form");

const hidden = (container: HTMLElement, name: string) =>
  (container.querySelector(`input[type=hidden][name=${name}]`) as HTMLInputElement).value;

beforeEach(() => {
  mocks.addToCart.mockReset();
  mocks.openCart.mockReset();
  mocks.addToCart.mockResolvedValue({ status: "idle" });
});

describe("AddToCartForm", () => {
  it("starts on the first available variant, one-time, at its price", () => {
    const { container } = render(<AddToCartForm product={productFixture} />);
    expect(screen.getByRole("radio", { name: "60 capsules" })).toBeChecked();
    expect(screen.getByRole("radio", { name: /One-time purchase/ })).toBeChecked();
    expect(hidden(container, "merchandiseId")).toBe("gid://shopify/ProductVariant/11");
    expect(hidden(container, "sellingPlanId")).toBe("");
    expect(screen.getAllByText("£16.00").length).toBeGreaterThan(0);
  });

  it("⚠️ never offers a selling plan no app manages", () => {
    render(<AddToCartForm product={productFixture} />);
    expect(screen.queryByText("Seed plan nobody manages")).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(SEED_PLAN);
  });

  it("switches to the subscription price and sends the plan id", async () => {
    const user = userEvent.setup();
    const { container } = render(<AddToCartForm product={productFixture} />);
    await user.click(screen.getByRole("radio", { name: /Deliver every 30 days/ }));
    expect(hidden(container, "sellingPlanId")).toBe(SUBSCRIBE_PLAN);
    expect(screen.getAllByText("£14.40").length).toBeGreaterThan(0);
  });

  it("keeps a sold-out size selectable, says so, and offers a restock email", async () => {
    const user = userEvent.setup();
    render(<AddToCartForm product={productFixture} />);
    const soldOut = screen.getByRole("radio", { name: /^120 capsules\s*\(sold out\)$/ });
    await user.click(soldOut);
    expect(soldOut).toBeChecked();
    const button = screen.getByRole("button", { name: "Sold out" });
    // aria-disabled, never disabled, so focus isn't dropped (SHO-134).
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    expect(screen.getByLabelText("Email me when it's back")).toBeInTheDocument();
  });

  it("doesn't submit a sold-out variant", async () => {
    const user = userEvent.setup();
    render(<AddToCartForm product={productFixture} />);
    await user.click(
      screen.getByRole("radio", { name: /^120 capsules\s*\(sold out\)$/ }),
    );
    await user.click(screen.getByRole("button", { name: "Sold out" }));
    expect(mocks.addToCart).not.toHaveBeenCalled();
  });

  it("⚠️ still shows what it will buy after an add fails", async () => {
    mocks.addToCart.mockResolvedValue({ status: "error", message: "Sold out." });
    const user = userEvent.setup();
    const { container } = render(<AddToCartForm product={productFixture} />);
    const plan = screen.getByRole("radio", { name: /Deliver every 30 days/ });
    await user.click(plan);
    await user.click(screen.getAllByRole("button", { name: "Add to cart" })[0]!);
    expect(await screen.findAllByText("Sold out.")).not.toHaveLength(0);
    expect(hidden(container, "sellingPlanId")).toBe(SUBSCRIBE_PLAN);
    expect(plan).toBeChecked();
  });

  it("submits the chosen variant and plan, then opens the cart and announces it", async () => {
    mocks.addToCart.mockResolvedValue({ status: "success", token: 1 });
    const user = userEvent.setup();
    render(<AddToCartForm product={productFixture} />);
    await user.click(screen.getByRole("radio", { name: /Deliver every 30 days/ }));
    await user.click(screen.getAllByRole("button", { name: "Add to cart" })[0]!);
    expect(mocks.addToCart).toHaveBeenCalledOnce();
    const form = mocks.addToCart.mock.calls[0]![1] as FormData;
    expect(form.get("merchandiseId")).toBe("gid://shopify/ProductVariant/11");
    expect(form.get("sellingPlanId")).toBe(SUBSCRIBE_PLAN);
    expect(await screen.findByText("Added to your cart.")).toBeInTheDocument();
    expect(mocks.openCart).toHaveBeenCalled();
  });

  it("shows Shopify's refusal to the shopper", async () => {
    mocks.addToCart.mockResolvedValue({
      status: "error",
      message: "Only 2 left in stock.",
    });
    const user = userEvent.setup();
    render(<AddToCartForm product={productFixture} />);
    await user.click(screen.getAllByRole("button", { name: "Add to cart" })[0]!);
    expect((await screen.findAllByText("Only 2 left in stock.")).length).toBeGreaterThan(
      0,
    );
    expect(mocks.openCart).not.toHaveBeenCalled();
  });

  it("has no axe violations", async () => {
    const { container } = render(<AddToCartForm product={productFixture} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

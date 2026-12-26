import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const VARIANTS = [{ id: "gid://shopify/ProductVariant/12", quantity: 3 }];

beforeEach(() => vi.resetModules());

it("loads Hydrogen's button", async () => {
  vi.doMock("@shopify/hydrogen/react", () => ({
    ShopPayButton: () => <span>Shop Pay</span>,
  }));
  const { ShopPayProductButton } = await import("./shop-pay-button");
  render(<ShopPayProductButton variants={VARIANTS} />);
  expect(await screen.findByText("Shop Pay")).toBeInTheDocument();
});

it("⚠️ leaves the page alone when the button can't be loaded", async () => {
  const failed = vi.fn(() => {
    throw new Error("Failed to fetch dynamically imported module");
  });
  vi.doMock("@shopify/hydrogen/react", failed);
  const { ShopPayProductButton } = await import("./shop-pay-button");
  render(
    <>
      <button type="button">Add to cart</button>
      <ShopPayProductButton variants={VARIANTS} />
    </>,
  );
  await vi.waitFor(() => expect(failed).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getByRole("button", { name: "Add to cart" })).toBeInTheDocument();
});

it("sends a plain link for a shopper without JavaScript", async () => {
  const { ShopPayProductButton } = await import("./shop-pay-button");
  expect(renderToString(<ShopPayProductButton variants={VARIANTS} />)).toMatch(
    /<noscript><a href="\/cart\/12:3\?payment=shop_pay"/,
  );
});

it("⚠️ names the size that link buys, as it can't follow the options", async () => {
  const { ShopPayProductButton } = await import("./shop-pay-button");
  expect(
    renderToString(<ShopPayProductButton variants={VARIANTS} buys="375 mg" />),
  ).toContain("Buy 375 mg with Shop Pay");
});

it("has no axe violations", async () => {
  vi.doMock("@shopify/hydrogen/react", () => ({
    ShopPayButton: () => <button type="button">Shop Pay</button>,
  }));
  const { ShopPayProductButton } = await import("./shop-pay-button");
  const { container } = render(<ShopPayProductButton variants={VARIANTS} />);
  await screen.findByText("Shop Pay");
  expect(await axe(container)).toHaveNoViolations();
});

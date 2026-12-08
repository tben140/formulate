import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ notifyWhenBackInStock: vi.fn() }));
vi.mock("@/lib/klaviyo", () => ({ notifyWhenBackInStock: mocks.notifyWhenBackInStock }));

const { BackInStockForm } = await import("./back-in-stock-form");

const VARIANT = "gid://shopify/ProductVariant/12";
const renderForm = () =>
  render(
    <BackInStockForm variantId={VARIANT} itemName="Magnesium Glycinate, 120 capsules" />,
  );
const field = () => screen.getByLabelText("Email me when it's back");

beforeEach(() => mocks.notifyWhenBackInStock.mockReset());

describe("BackInStockForm", () => {
  it("says it's one email, not a marketing sign-up", () => {
    renderForm();
    expect(field()).toHaveAccessibleDescription(
      expect.stringContaining("This doesn't sign you up for marketing."),
    );
  });

  it("asks Klaviyo about this exact variant and confirms", async () => {
    mocks.notifyWhenBackInStock.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderForm();
    await user.type(field(), "sam@example.co.uk");
    await user.click(screen.getByRole("button", { name: "Notify me" }));
    expect(mocks.notifyWhenBackInStock).toHaveBeenCalledWith(
      "sam@example.co.uk",
      VARIANT,
    );
    expect(
      await screen.findByText("We'll email you when it's back."),
    ).toBeInTheDocument();
    expect(field()).toHaveValue("");
  });

  it("explains a failure and keeps what was typed", async () => {
    mocks.notifyWhenBackInStock.mockResolvedValue({
      ok: false,
      reason: "not-configured",
    });
    const user = userEvent.setup();
    renderForm();
    await user.type(field(), "sam@example.co.uk");
    await user.click(screen.getByRole("button", { name: "Notify me" }));
    expect(
      await screen.findByText("Restock alerts aren't available at the moment."),
    ).toBeInTheDocument();
    expect(field()).toHaveValue("sam@example.co.uk");
    expect(field()).toHaveAttribute("aria-invalid", "true");
  });

  it("has no axe violations", async () => {
    const { container } = renderForm();
    expect(await axe(container)).toHaveNoViolations();
  });
});

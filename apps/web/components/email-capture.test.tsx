import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ subscribe: vi.fn(), identifyBuyer: vi.fn() }));
vi.mock("@/lib/klaviyo", () => ({ subscribe: mocks.subscribe }));
vi.mock("@/app/actions/cart", () => ({ identifyBuyer: mocks.identifyBuyer }));

const { EmailCapture } = await import("./email-capture");

const field = () => screen.getByLabelText("Get restock and subscription news");

beforeEach(() => {
  mocks.subscribe.mockReset();
  mocks.identifyBuyer.mockReset();
});

describe("EmailCapture", () => {
  it("says what the shopper is consenting to, before they sign up", () => {
    render(<EmailCapture />);
    expect(field()).toHaveAccessibleDescription(
      expect.stringContaining("Marketing emails about restocks and subscription offers"),
    );
  });

  it("subscribes, confirms, clears the field and links the cart to the buyer", async () => {
    mocks.subscribe.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<EmailCapture />);
    await user.type(field(), "sam@example.co.uk");
    await user.click(screen.getByRole("button", { name: "Sign up" }));
    expect(mocks.subscribe).toHaveBeenCalledWith("sam@example.co.uk");
    expect(await screen.findByRole("status")).toHaveTextContent("You're on the list.");
    expect(field()).toHaveValue("");
    expect(mocks.identifyBuyer).toHaveBeenCalledWith("sam@example.co.uk");
  });

  it.each([
    ["invalid-email", "That doesn't look like an email address"],
    ["rate-limited", "Too many attempts"],
    ["network", "We couldn't reach our email service"],
    ["rejected", "Something went wrong at our end"],
  ])("explains a %s failure and marks the field invalid", async (reason, message) => {
    mocks.subscribe.mockResolvedValue({ ok: false, reason });
    const user = userEvent.setup();
    render(<EmailCapture />);
    await user.type(field(), "sam@");
    await user.click(screen.getByRole("button", { name: "Sign up" }));
    expect(await screen.findByText(new RegExp(message))).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(mocks.identifyBuyer).not.toHaveBeenCalled();
  });

  it("has no axe violations", async () => {
    const { container } = render(<EmailCapture />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

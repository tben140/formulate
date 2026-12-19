import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/link", () => import("@/test/link-mock"));

const { ErrorState } = await import("./error-state");

describe("ErrorState", () => {
  it("offers a retry and a way back, and logs the error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn();
    const error = Object.assign(new Error("boom"), { digest: "abc123" });
    const user = userEvent.setup();
    render(<ErrorState error={error} unstable_retry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Back to shopping" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByText("Reference: abc123")).toBeInTheDocument();
    expect(log).toHaveBeenCalledWith(error);
  });

  it("never shows the error's own message to the shopper", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorState error={new Error("SHOPIFY_TOKEN invalid")} unstable_retry={() => {}} />,
    );
    expect(screen.queryByText(/SHOPIFY_TOKEN/)).not.toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(
      <ErrorState error={new Error("boom")} unstable_retry={() => {}} />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});

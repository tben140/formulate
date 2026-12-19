import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShareButton } from "./share-button";

const URL = "https://www.example.co.uk/products/creatine";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "share");
});

describe("ShareButton", () => {
  it("uses the phone's share sheet when there is one", async () => {
    const share = vi.fn(async () => {});
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const user = userEvent.setup();
    render(<ShareButton url={URL} title="Creatine" />);
    await user.click(screen.getByRole("button", { name: "Share Creatine" }));
    expect(share).toHaveBeenCalledWith({ title: "Creatine", url: URL });
  });

  it("copies the link otherwise, and says so", async () => {
    const user = userEvent.setup();
    render(<ShareButton url={URL} title="Creatine" />);
    await user.click(screen.getByRole("button", { name: "Share Creatine" }));
    expect(await navigator.clipboard.readText()).toBe(URL);
    expect(screen.getByText("Link copied")).toBeInTheDocument();
  });

  it("does nothing more when the shopper cancels the share sheet", async () => {
    const share = vi.fn(async () => {
      throw new DOMException("cancelled", "AbortError");
    });
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const user = userEvent.setup();
    render(<ShareButton url={URL} title="Creatine" />);
    await user.click(screen.getByRole("button", { name: "Share Creatine" }));
    expect(screen.queryByText("Link copied")).not.toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = render(<ShareButton url={URL} title="Creatine" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

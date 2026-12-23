import type { NavGroup, NavLink } from "@formulate/shopify";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/link", () => import("@/test/link-mock"));

const { ShopMenu } = await import("./shop-menu");

const link = (id: string, title: string, handle: string): NavLink => ({
  id,
  title,
  kind: "collection",
  handle,
  path: `/collections/${handle}`,
});

const GROUPS: readonly NavGroup[] = [
  {
    title: "Goals",
    links: [
      link("1", "Gut Health", "gut-health"),
      link("2", "Mind & Focus", "mind-focus"),
    ],
  },
  { title: "Formats", links: [link("3", "Powders", "powders")] },
];

describe("ShopMenu", () => {
  it("stays open when the page becomes known, and closes on a new page", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ShopMenu groups={GROUPS} pathname="" />);
    const button = screen.getByRole("button", { name: "Shop" });
    await user.click(button);
    rerender(<ShopMenu groups={GROUPS} pathname="/search" />);
    expect(button).toHaveAttribute("aria-expanded", "true");
    rerender(<ShopMenu groups={GROUPS} pathname="/account" />);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("is a disclosure: closed, then open on click", async () => {
    const user = userEvent.setup();
    render(<ShopMenu groups={GROUPS} pathname="/collections/gut-health" />);
    const button = screen.getByRole("button", { name: "Shop" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Powders" })).not.toBeInTheDocument();
    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Powders" })).toBeInTheDocument();
  });

  it("marks the page the shopper is on", async () => {
    const user = userEvent.setup();
    render(<ShopMenu groups={GROUPS} pathname="/collections/gut-health" />);
    await user.click(screen.getByRole("button", { name: "Shop" }));
    expect(screen.getByRole("link", { name: "Gut Health" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Mind & Focus" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("closes on Escape and gives focus back to the button", async () => {
    const user = userEvent.setup();
    render(<ShopMenu groups={GROUPS} pathname="/collections/gut-health" />);
    const button = screen.getByRole("button", { name: "Shop" });
    await user.click(button);
    await user.tab();
    await user.keyboard("{Escape}");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });

  it("closes when the shopper clicks elsewhere", async () => {
    const user = userEvent.setup();
    render(
      <>
        <ShopMenu groups={GROUPS} pathname="/collections/gut-health" />
        <p>Elsewhere</p>
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Shop" }));
    await user.click(screen.getByText("Elsewhere"));
    expect(screen.getByRole("button", { name: "Shop" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("has no axe violations when open", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ShopMenu groups={GROUPS} pathname="/collections/gut-health" />,
    );
    await user.click(screen.getByRole("button", { name: "Shop" }));
    expect(await axe(container)).toHaveNoViolations();
  });
});

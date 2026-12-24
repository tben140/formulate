import type { NavLink } from "@formulate/shopify";
import { act, render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({
  ready: false,
  arrive: () => {},
  wait: null as Promise<void> | null,
}));

vi.mock("@/components/link", () => import("@/test/link-mock"));
vi.mock("next/navigation", async () => {
  const { use } = await import("react");
  pathname.wait = new Promise((resolve) => {
    pathname.arrive = resolve;
  });
  return {
    usePathname: () => {
      if (!pathname.ready && pathname.wait) use(pathname.wait);
      return "/collections/powders";
    },
  };
});

const { SiteNav } = await import("./site-nav");

const POWDERS: NavLink = {
  id: "1",
  title: "Powders",
  kind: "collection",
  handle: "powders",
  path: "/collections/powders",
};

it("marks the page once it's known, without losing the shopper's place", async () => {
  const { container } = await act(async () =>
    render(
      <SiteNav
        links={[POWDERS]}
        shopGroups={[{ title: "Formats", links: [{ ...POWDERS, id: "2" }] }]}
      />,
    ),
  );
  const link = screen.getByRole("link", { name: "Powders" });
  const shop = screen.getByRole("button", { name: "Shop" });
  expect(link).not.toHaveAttribute("aria-current");
  act(() => shop.click());
  act(() => link.focus());

  await act(async () => {
    pathname.ready = true;
    pathname.arrive();
  });

  expect(link).toHaveAttribute("aria-current", "page");
  expect(link).toHaveFocus();
  expect(shop).toHaveAttribute("aria-expanded", "true");
  expect(await axe(container)).toHaveNoViolations();
});

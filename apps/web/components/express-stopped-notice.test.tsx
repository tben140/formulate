import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { expect, it, vi } from "vitest";

import { ExpressStoppedNotice } from "./express-stopped-notice";

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

it.each([
  ["stock", /isn't enough stock/],
  ["failed", /Try again/],
])("explains a %s stop and moves focus to it", async (reason, message) => {
  search.value = `express-stopped=${reason}`;
  const { container } = render(<ExpressStoppedNotice />);
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(screen.getByRole("alert")).toHaveFocus();
  expect(await axe(container)).toHaveNoViolations();
});

it.each(["", "express-stopped=Call+this+number", "express-stopped=toString"])(
  "says nothing for %j",
  (value) => {
    search.value = value;
    render(<ExpressStoppedNotice />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  },
);

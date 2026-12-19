import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { ProductDetails, ProductSummary } from "./product-description";

it("keeps links and table headers together without trusting imported markup", () => {
  const html = `<p><a href="/pages/guide">Guide</a></p>
    <table><caption>Per serving</caption><tbody><tr><th scope="row">Protein</th>
    <td>5 g</td></tr></tbody></table>
    <a href="javascript:alert(1)">Unsafe</a><script>alert(1)</script>`;
  const { container } = render(
    <>
      <ProductSummary html={html} />
      <ProductDetails html={html} />
    </>,
  );
  fireEvent.click(screen.getByText("Details"));
  expect(screen.getByRole("link", { name: "Guide" })).toHaveAttribute(
    "href",
    "/pages/guide",
  );
  expect(screen.getByRole("table", { name: "Per serving" })).toBeVisible();
  expect(screen.getByRole("rowheader")).toHaveTextContent("Protein");
  expect(screen.getByText("Unsafe")).not.toHaveAttribute("href");
  expect(container.querySelector("script")).toBeNull();
});

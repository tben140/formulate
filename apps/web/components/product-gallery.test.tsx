import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { ProductGallery } from "./product-gallery";

const image = (n: number, altText: string | null = null) => ({
  url: `https://cdn.shopify.com/s/files/${n}.jpg`,
  width: 1200,
  height: 1200,
  altText,
});

beforeAll(() => {
  // jsdom doesn't scroll.
  Element.prototype.scrollTo ??= vi.fn() as unknown as typeof Element.prototype.scrollTo;
});

describe("ProductGallery", () => {
  it("shows a placeholder, hidden from screen readers, when there's no image", () => {
    const { container } = render(<ProductGallery images={[]} title="Creatine" />);
    expect(container).toHaveTextContent("No image");
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("is a plain image, not a carousel, with one picture", () => {
    render(<ProductGallery images={[image(1)]} title="Creatine" />);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Creatine");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("names slides by position, keeping the merchant's alt text where there is one", () => {
    render(
      <ProductGallery
        images={[image(1, "Tub, front"), image(2), image(3)]}
        title="Creatine"
      />,
    );
    expect(screen.getByRole("region", { name: "Creatine images" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Tub, front" })).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Creatine, image 2 of 3" }),
    ).toBeInTheDocument();
  });

  it("moves to a picture from its thumbnail, and announces where it is", async () => {
    const user = userEvent.setup();
    render(<ProductGallery images={[image(1), image(2), image(3)]} title="Creatine" />);
    const third = screen.getByRole("button", { name: "Show image 3 of 3" });
    await user.click(third);
    expect(third).toHaveAttribute("aria-current", "true");
    expect(
      screen.getByText("Image 3 of 3", { selector: ".sr-only" }),
    ).toBeInTheDocument();
  });

  it("wraps round from the first picture to the last", async () => {
    const user = userEvent.setup();
    render(<ProductGallery images={[image(1), image(2), image(3)]} title="Creatine" />);
    await user.click(screen.getByRole("button", { name: "Previous image" }));
    expect(screen.getByRole("button", { name: "Show image 3 of 3" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <ProductGallery images={[image(1), image(2)]} title="Creatine" />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});

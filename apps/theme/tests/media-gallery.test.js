import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

await import("@theme/media-gallery");

const slide = (n) =>
  n === 1
    ? `<div class="product__slide"><img alt="Photo 1" src="1.png" srcset="1.png 600w"></div>`
    : `<div class="product__slide"><img alt="Photo ${n}" data-src="${n}.png" data-srcset="${n}.png 600w"></div>`;

const mount = () => {
  document.body.innerHTML = `
    <media-gallery data-position-text="Image [index] of [count]">
      <div ref="track">${[1, 2, 3, 4].map(slide).join("")}</div>
      <button ref="previous" hidden>Previous</button>
      <button ref="next" hidden>Next</button>
      <p ref="count" hidden><span ref="countText"></span><span ref="countShort"></span></p>
      <div ref="thumbnails" hidden>
        ${[1, 2, 3, 4].map((n) => `<button ref="thumbnail">Show ${n}</button>`).join("")}
      </div>
    </media-gallery>`;
};
const loading = () =>
  screen.getAllByRole("img").map((photo) => photo.hasAttribute("srcset"));

describe("<media-gallery>", () => {
  beforeEach(() => {
    // The first photo is still on its way when the gallery starts.
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    Element.prototype.scrollTo = vi.fn();
    mount();
  });

  it("⚠️ leaves the other photos alone until the first has appeared", () => {
    expect(loading()).toEqual([true, false, false, false]);
    screen.getByAltText("Photo 1").dispatchEvent(new Event("load"));
    expect(loading()).toEqual([true, true, false, false]);
  });

  it("starts a photo as the shopper heads for its thumbnail", async () => {
    await userEvent.setup().hover(screen.getByRole("button", { name: "Show 3" }));
    expect(loading()).toEqual([true, false, true, false]);
    expect(screen.getByAltText("Photo 3")).toHaveAttribute("src", "3.png");
  });
});

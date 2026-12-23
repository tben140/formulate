import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** assets/quick-add.js against markup shaped like snippets/product-grid.liquid. */
const mocks = vi.hoisted(() => ({
  addItem: vi.fn(),
  addGift: vi.fn(),
  showCartNotice: vi.fn(),
  openCartDrawer: vi.fn(),
  replaceCartDrawer: vi.fn(),
}));
vi.mock("@theme/cart-api", async (original) => ({
  ...(await original()),
  addItem: mocks.addItem,
  addGift: mocks.addGift,
}));
vi.mock("@theme/cart-drawer", () => ({
  openCartDrawer: mocks.openCartDrawer,
  replaceCartDrawer: mocks.replaceCartDrawer,
  showCartNotice: mocks.showCartNotice,
}));

const { CartRefusal } = await import("@theme/cart-api");
await import("@theme/quick-add");

const add = async (attributes = "") => {
  document.body.innerHTML = `
    <quick-add ${attributes}><form>
      <input type="hidden" name="id" value="12">
      <button ref="button" type="submit">Add to cart</button>
      <p ref="status" role="status" data-added-label="Added." data-error-label="Couldn't add it."></p>
      <p ref="error" data-testid="error" hidden></p>
    </form></quick-add>`;
  await userEvent.click(screen.getByRole("button"));
};
const assign = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("location", { assign });
});
afterEach(() => vi.unstubAllGlobals());

it("shows the updated drawer", async () => {
  const sections = { "cart-drawer": "<div></div>" };
  mocks.addItem.mockResolvedValue({ sections });
  await add();
  expect(mocks.replaceCartDrawer).toHaveBeenCalledWith(sections);
  expect(mocks.openCartDrawer).toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("Added.");
  expect(assign).not.toHaveBeenCalled();
});

it("adds the product's free gift too, and says so when it can't", async () => {
  mocks.addItem.mockResolvedValue({ sections: { "cart-drawer": "<div></div>" } });
  const sections = { "cart-drawer": "<p>as it stands</p>" };
  mocks.addGift.mockResolvedValue({ status: "rejected", cart: { sections } });
  await add('data-gift-id="99"');
  expect(mocks.addGift).toHaveBeenCalledWith("12", "", "99");
  expect(mocks.replaceCartDrawer).toHaveBeenCalledWith(sections);
  const message = "Product added. We couldn't add your free gift.";
  expect(mocks.showCartNotice).toHaveBeenCalledWith(message);
  expect(screen.getByRole("status").textContent).toBe(message);
});

it("goes to the cart when Shopify added it but sent no drawer", async () => {
  mocks.addItem.mockResolvedValue({ sections: { "cart-drawer": null } });
  await add();
  expect(assign).toHaveBeenCalledWith("/cart");
  expect(mocks.openCartDrawer).not.toHaveBeenCalled();
});

it("goes to the cart when a gift is in doubt and the cart can't be read", async () => {
  mocks.addItem.mockResolvedValue({ sections: { "cart-drawer": "<div></div>" } });
  mocks.addGift.mockResolvedValue({ status: "unconfirmed" });
  await add('data-gift-id="99"');
  expect(assign).toHaveBeenCalledWith("/cart");
  expect(mocks.replaceCartDrawer).not.toHaveBeenCalled();
});

it("shows why it failed, in words for shoppers", async () => {
  for (const [error, message] of [
    [new CartRefusal("Sold out."), "Sold out."],
    [new CartRefusal(""), "Couldn't add it."],
    [new TypeError("Failed to fetch"), "Couldn't add it."],
  ]) {
    mocks.addItem.mockRejectedValueOnce(error);
    await add();
    expect(screen.getByRole("status").textContent).toBe(message);
    expect(screen.getByTestId("error").textContent).toBe(message);
    expect(screen.getByTestId("error").hidden).toBe(false);
  }
});

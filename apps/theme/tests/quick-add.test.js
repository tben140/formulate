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
  newestSections: vi.fn(),
}));
vi.mock("@theme/cart-api", async (original) => ({
  ...(await original()),
  addItem: mocks.addItem,
  addGift: mocks.addGift,
}));
vi.mock("@theme/cart-drawer", () => ({
  openCartDrawer: mocks.openCartDrawer,
  replaceCartDrawer: mocks.replaceCartDrawer,
  cartDrawerRenders: () => 3,
  newestSections: mocks.newestSections,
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
  sessionStorage.clear();
  vi.resetAllMocks();
  mocks.newestSections.mockImplementation(async (_since, sections) => sections);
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

it("shows the cart as read again when the drawer changed while it was adding", async () => {
  const sections = { "cart-drawer": "<div>stale</div>" };
  const fresh = { "cart-drawer": "<div>fresh</div>" };
  mocks.addItem.mockResolvedValue({ sections });
  mocks.newestSections.mockResolvedValue(fresh);
  await add();
  expect(mocks.newestSections).toHaveBeenCalledWith(3, sections);
  expect(mocks.replaceCartDrawer).toHaveBeenCalledWith(fresh);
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
  // The cart page says why (cart-drawer.js).
  expect(sessionStorage.getItem("cart-notice")).toMatch(/couldn't confirm the gift/);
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

it("adds one at a time across cards", async () => {
  const sections = { "cart-drawer": "<div></div>" };
  /** @type {(value: unknown) => void} */
  let answerFirst = () => {};
  mocks.addItem
    .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    .mockResolvedValue({ sections });
  document.body.innerHTML = ["12", "13"]
    .map(
      (id) => `<quick-add><form>
        <input type="hidden" name="id" value="${id}">
        <button ref="button" type="submit">Add ${id}</button>
      </form></quick-add>`,
    )
    .join("");
  await userEvent.click(screen.getByRole("button", { name: "Add 12" }));
  await userEvent.click(screen.getByRole("button", { name: "Add 13" }));
  expect(mocks.addItem.mock.calls).toEqual([["12", 1]]);
  answerFirst({ sections });
  await vi.waitFor(() => expect(mocks.addItem).toHaveBeenLastCalledWith("13", 1));
});

it("⚠️ goes to the cart, and frees the other cards, when an add never answers", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    mocks.addItem.mockReturnValue(new Promise(() => {}));
    await add();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(assign).toHaveBeenCalledWith("/cart");
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-disabled");
    await add();
    expect(mocks.addItem).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

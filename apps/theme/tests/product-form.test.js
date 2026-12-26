import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * assets/product-form.js against markup shaped like snippets/product-form.liquid:
 * refs, the option pills and the variant JSON. Only what the element reads.
 */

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
  showCartNotice: mocks.showCartNotice,
  cartDrawerRenders: () => 3,
  newestSections: mocks.newestSections,
}));

const { CartRefusal } = await import("@theme/cart-api");
await import("@theme/product-form");

/** A purchase option's card, as snippets/plan-card.liquid builds it. */
const card = (id, title, price, cents, extra = {}) => ({
  id,
  title,
  detail: id === "" ? "Delivered once" : "Delivered every 30 days",
  perDay: "50p a day",
  percent: null,
  units: 1,
  price,
  cents,
  was: price,
  saving: null,
  ...extra,
});

const VARIANTS = [
  {
    id: 11,
    title: "200 mg",
    available: false,
    options: ["200 mg"],
    price: "£17.95",
    cents: 1795,
    oneTime: card("", "One-time purchase", "£17.95", 1795),
    plans: [card(501, "Deliver every 30 days", "£15.26", 1526, { percent: 15 })],
  },
  {
    id: 12,
    title: "375 mg",
    available: true,
    options: ["375 mg"],
    price: "£24.95",
    cents: 2495,
    oneTime: card("", "One-time purchase", "£24.95", 2495),
    plans: [card(501, "Deliver every 30 days", "£21.21", 2121, { percent: 15 })],
  },
];

const pill = (value, checked) => `
  <label class="product-form__pill">
    <input ref="optionInput" type="radio" class="visually-hidden" name="option1"
      value="${value}" data-option-position="1" ${checked ? "checked" : ""}>
    <span>${value}</span>
    <span class="visually-hidden" data-sold-out-note hidden>(sold out)</span>
  </label>`;

const mount = (extra = {}) => {
  document.body.innerHTML = `
    <div>
      <product-form>
        <form>
          <input ref="variantId" type="hidden" name="id" value="12">
          <input ref="quantity" type="hidden" name="quantity" value="1">
          <fieldset><legend>Strength</legend>${pill("200 mg", false)}${pill("375 mg", true)}</fieldset>
          <fieldset ref="plans"><legend>Purchase options</legend>
            <div ref="planList" data-built-for="0" data-one-time-label="One-time purchase"></div>
          </fieldset>
          <p ref="price">£24.95</p>
          <button ref="submit" type="submit" data-add-label="Add to cart"
            data-subscribe-label="Subscribe – %PRICE%"
            data-subscribe-save-label="Subscribe and save %PERCENT%% – %PRICE%"
            data-sold-out-label="Sold out" data-unavailable-label="Unavailable">Add to cart</button>
          <p ref="status" role="status" data-added-label="Added to your cart."
            data-error-label="Your cart couldn't be updated."></p>
        </form>
      </product-form>
      <script type="application/json" data-product-variants>${JSON.stringify(VARIANTS.map((v) => ({ ...v, ...extra })))}</script>
    </div>`;
};

const variantId = () =>
  /** @type {HTMLInputElement} */ (document.querySelector('input[name="id"]')).value;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.newestSections.mockImplementation(async (_since, sections) => sections);
  mocks.addItem.mockResolvedValue({ sections: { "cart-drawer": "<div></div>" } });
});

describe("<product-form>", () => {
  it("builds the purchase options for the selected variant, with plan prices", () => {
    mount();
    expect(screen.getByRole("radio", { name: /^One-time purchase/ })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: /^Deliver every 30 days/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("£21.21")).toBeInTheDocument();
  });

  it("sends the plan's packs, and one again for a one-time purchase", async () => {
    const user = userEvent.setup();
    const oneTime = card("", "One-time purchase", "£24.95", 2495);
    mount({ oneTime, plans: [card(502, "90-day supply", "£59.88", 5988, { units: 3 })] });
    const quantity = () =>
      /** @type {HTMLInputElement} */ (document.querySelector('input[name="quantity"]'))
        .value;
    await user.click(screen.getByRole("radio", { name: /^90-day supply/ }));
    expect(quantity()).toBe("3");
    await user.click(screen.getByRole("radio", { name: /^One-time purchase/ }));
    expect(quantity()).toBe("1");
  });

  it("shows the price on its own only when no cards show it", () => {
    const price = () => document.querySelector('[ref="price"]');
    mount();
    expect(price()).toHaveAttribute("hidden");
    mount({ plans: [] });
    expect(price()).not.toHaveAttribute("hidden");
  });

  it("marks the sold-out size for screen readers too", () => {
    mount();
    const note = document.querySelectorAll("[data-sold-out-note]")[0];
    expect(note).not.toHaveAttribute("hidden");
    expect(screen.getByRole("radio", { name: /^200 mg/ }).closest("label")).toHaveClass(
      "product-form__pill--sold-out",
    );
  });

  it("follows the chosen size: id, price and button", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("radio", { name: /^200 mg/ }));
    expect(variantId()).toBe("11");
    expect(screen.getByText("£17.95", { selector: "[ref=price]" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sold out" })).toBeDisabled();
  });

  it("shows the plan price when the shopper subscribes", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("radio", { name: /^Deliver every 30 days/ }));
    expect(screen.getByText("£21.21", { selector: "[ref=price]" })).toBeInTheDocument();
  });

  it("adds the variant with its plan, then opens the drawer and says so", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("radio", { name: /^Deliver every 30 days/ }));
    // The button names the deal once a plan is chosen.
    await user.click(
      screen.getByRole("button", { name: "Subscribe and save 15% – £21.21" }),
    );
    expect(mocks.addItem).toHaveBeenCalledWith("12", 1, "501");
    expect(mocks.replaceCartDrawer).toHaveBeenCalled();
    expect(mocks.openCartDrawer).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Added to your cart.");
  });

  it("says so, in the drawer too, when the free gift couldn't be added", async () => {
    mocks.addGift.mockResolvedValue({
      status: "rejected",
      cart: { sections: { "cart-drawer": "<p>without the gift</p>" } },
    });
    const user = userEvent.setup();
    mount({ gift: { id: 99, title: "Shaker", image: null } });
    await user.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(mocks.addGift).toHaveBeenCalledWith("12", "", "99");
    expect(mocks.replaceCartDrawer).toHaveBeenCalledWith({
      "cart-drawer": "<p>without the gift</p>",
    });
    const message = "Product added. We couldn't add your free gift.";
    expect(mocks.showCartNotice).toHaveBeenCalledWith(message);
    expect(screen.getByRole("status")).toHaveTextContent(message);
  });

  it("goes to the cart when a gift is in doubt and the cart can't be read", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    mocks.addGift.mockResolvedValue({ status: "unconfirmed" });
    const user = userEvent.setup();
    mount({ gift: { id: 99, title: "Shaker", image: null } });
    await user.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(assign).toHaveBeenCalledWith("/cart");
    expect(mocks.replaceCartDrawer).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("⚠️ goes to the cart, with the warning, when Shopify sent no drawer", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    mocks.addGift.mockResolvedValue({
      status: "rejected",
      cart: { sections: { "cart-drawer": null } },
    });
    const user = userEvent.setup();
    mount({ gift: { id: 99, title: "Shaker", image: null } });
    await user.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(assign).toHaveBeenCalledWith("/cart");
    expect(sessionStorage.getItem("cart-notice")).toMatch(/couldn't add your free gift/);
    expect(mocks.openCartDrawer).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("shows Shopify's refusal in Shopify's words", async () => {
    mocks.addItem.mockRejectedValue(new CartRefusal("All 3 Creatine are in your cart."));
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "All 3 Creatine are in your cart.",
    );
    expect(mocks.openCartDrawer).not.toHaveBeenCalled();
  });

  it("shows its own line, not the browser's, when the network fails", async () => {
    mocks.addItem.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your cart couldn't be updated.",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent("Failed to fetch");
  });

  it("ignores a second click while the first add is in flight", async () => {
    /** @type {(value: unknown) => void} */
    let finish = () => {};
    mocks.addItem.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mount();
    const button = screen.getByRole("button", { name: "Add to cart" });
    button.click();
    button.click();
    expect(mocks.addItem).toHaveBeenCalledOnce();
    finish({ sections: {} });
  });
});

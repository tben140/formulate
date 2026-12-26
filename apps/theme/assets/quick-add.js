import {
  addGift,
  addItem,
  CartRefusal,
  giftNotice,
  goToCart,
  orGoToCart,
} from "@theme/cart-api";
import {
  cartDrawerRenders,
  newestSections,
  openCartDrawer,
  replaceCartDrawer,
  showCartNotice,
} from "@theme/cart-drawer";
import { Component } from "@theme/component";

/**
 * @typedef {{ button?: HTMLButtonElement, status?: HTMLElement, error?: HTMLElement }} QuickAddRefs
 */

/**
 * The last add from any card. Each waits its turn: two at once could each start
 * a cart, or the slower answer could redraw the drawer as it was before the other.
 * @type {Promise<unknown>}
 */
let lastAdd = Promise.resolve();

/**
 * Add to cart from a product card (snippets/product-grid.liquid), for a
 * product with one variant: a one-time purchase, as cardOffer does on web and
 * the app. Without JavaScript the form posts to /cart/add and Shopify takes
 * the shopper to the cart.
 *
 * @extends {Component<QuickAddRefs>}
 */
class QuickAdd extends Component {
  #adding = false;

  /** @override */
  connectedCallback() {
    super.connectedCallback();
    const form = this.querySelector("form");
    form?.addEventListener("submit", (event) => this.#add(event, form), {
      signal: this.signal,
    });
  }

  /**
   * @param {SubmitEvent} event
   * @param {HTMLFormElement} form
   */
  async #add(event, form) {
    event.preventDefault();
    // aria-disabled, not disabled, so focus stays on the button (SHO-134).
    if (this.#adding) return;
    this.#adding = true;
    const { button, status, error: problem } = this.refs;
    button?.setAttribute("aria-disabled", "true");
    if (status) status.textContent = "";
    if (problem) problem.hidden = true;

    try {
      const variantId = String(new FormData(form).get("id") ?? "");
      const turn = lastAdd.then(() => orGoToCart(this.#addToCart(variantId)));
      lastAdd = turn.catch(() => {});
      await turn;
    } catch (error) {
      this.#showProblem(error);
    } finally {
      this.#adding = false;
      button?.removeAttribute("aria-disabled");
    }
  }

  /** @param {string} variantId */
  async #addToCart(variantId) {
    const { status } = this.refs;
    const since = cartDrawerRenders();
    const result = await addItem(variantId, 1);
    // A gift that can't be added doesn't fail the add (free-gift.ts).
    const { giftId } = this.dataset;
    const gift = giftId ? await addGift(variantId, "", giftId) : null;
    // Without a fresh cart after an uncertain gift, the drawer from before it
    // could hide a gift that's charged for.
    const unsure = gift?.status === "unconfirmed" && !gift.cart;
    const sections = unsure
      ? null
      : await newestSections(since, (gift?.cart ?? result).sections);
    const notice = giftNotice(gift?.status, status?.dataset);
    // Shopify can add the item yet fail to render the drawer. An old drawer
    // would look as if nothing was added, so go to the cart page instead.
    if (!sections?.["cart-drawer"]) {
      goToCart(notice);
      return;
    }
    replaceCartDrawer(sections);
    openCartDrawer();
    // In the drawer too: it covers the card.
    if (notice) showCartNotice(notice);
    if (status)
      status.textContent = notice || (status.dataset.addedLabel ?? "Added to your cart.");
  }

  /** @param {unknown} error */
  #showProblem(error) {
    const { status, error: problem } = this.refs;
    // Only a refusal's message is for shoppers, and it can be empty.
    const message =
      (error instanceof CartRefusal && error.message) ||
      status?.dataset.errorLabel ||
      "Could not update your cart.";
    if (status) status.textContent = message;
    // The status is for screen readers only; this is the same text, visible.
    if (problem) {
      problem.textContent = message;
      problem.hidden = false;
    }
  }
}

if (!customElements.get("quick-add")) customElements.define("quick-add", QuickAdd);

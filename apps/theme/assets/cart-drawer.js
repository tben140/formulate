import { Component } from "@theme/component";
import {
  addItem,
  CART_NOTICE_KEY,
  CartRefusal,
  changeItem,
  readCart,
} from "@theme/cart-api";

/**
 * @typedef {Object} CartDrawerRefs
 * @property {HTMLButtonElement} [close]
 */

const DRAWER_SECTION = "cart-drawer";
const SUGGESTIONS_SECTION = "cart-recommendations";

/** The storefront's root, "/" or a locale prefix such as "/fr/". */
const ROOT =
  /** @type {{ Shopify?: { routes?: { root?: string } } }} */ (window).Shopify?.routes
    ?.root ?? "/";

/**
 * The free-delivery sentence in rendered drawer markup, or "" when the bar is
 * not showing.
 *
 * @param {ParentNode | null} root
 * @returns {string}
 */
const freeShippingMessage = (root) =>
  root?.querySelector("[data-free-shipping-message]")?.textContent?.trim() ?? "";

/**
 * The slide-in cart.
 *
 * The panel itself is a native `<dialog>` opened with `showModal()`, exactly as
 * apps/web does it — focus trapping, Escape, page inerting and a real
 * `::backdrop` all come from the platform rather than from code here.
 *
 * The contents are Liquid, re-rendered by the Section Rendering API and swapped
 * in. Nothing in this file builds markup.
 *
 * @extends {Component<CartDrawerRefs>}
 */
class CartDrawer extends Component {
  /** @type {HTMLDialogElement | null} */
  #dialog = null;

  /**
   * A polite live region that lives for as long as the drawer does.
   *
   * The drawer's contents are replaced wholesale on every change, and a live
   * region that arrives already filled in is often not announced. So the
   * free-delivery sentence is copied into this one, which is never replaced,
   * and only its text changes.
   *
   * @type {HTMLParagraphElement | null}
   */
  #announcer = null;

  /** @override */
  connectedCallback() {
    super.connectedCallback();

    this.#dialog = this.querySelector("dialog");

    // Inside the dialog, not beside it: a modal dialog makes everything outside
    // it inert, live regions included.
    this.#announcer = document.createElement("p");
    this.#announcer.className = "visually-hidden";
    this.#announcer.setAttribute("role", "status");
    this.#dialog?.prepend(this.#announcer);

    // Seeded silently from the first render, so only a later *change* is
    // announced — never the message that was already there on page load.
    this.#lastAnnounced = freeShippingMessage(this.#dialog);

    this.addEventListener("click", this.#onClick, { signal: this.signal });
    this.addEventListener("submit", this.#onSubmit, { signal: this.signal });

    void this.#loadSuggestions();

    // A click landing on the dialog element itself is a click on the backdrop:
    // the element fills the viewport, the visible panel is a child of it.
    this.#dialog?.addEventListener(
      "click",
      (event) => {
        if (event.target === this.#dialog) this.close();
      },
      { signal: this.signal },
    );
  }

  open() {
    if (!this.#dialog || this.#dialog.open) return;
    this.#dialog.showModal();

    // A change made while the drawer was closed (the product page updates it
    // and then opens it) is spoken now. Cleared and set a frame later, so the
    // live region sees a real change once the dialog is in the
    // accessibility tree.
    const pending = this.#pendingAnnouncement;
    if (pending === null || !this.#announcer) return;
    this.#pendingAnnouncement = null;
    const announcer = this.#announcer;
    announcer.textContent = "";
    this.#announceFrame = requestAnimationFrame(() => {
      this.#announceFrame = 0;
      announcer.textContent = pending;
    });
  }

  close() {
    if (this.#dialog?.open) this.#dialog.close();
  }

  /**
   * Swaps in freshly rendered Liquid and tells the header its new count.
   *
   * Parsed with `DOMParser` and adopted as nodes rather than assigned through
   * `innerHTML`. Two reasons, and the second is the important one:
   *
   * 1. `innerHTML` would mean parsing the markup twice — once to find the
   *    section, once to insert it.
   * 2. `DOMParser` builds an **inert** document. Scripts in it never run, and
   *    moving those nodes into the live document does not run them either.
   *    `innerHTML` is inert for `<script>` too, but not for markup that
   *    executes on insertion, so adopting nodes keeps the safe property
   *    explicit rather than incidental.
   *
   * The content is Shopify rendering our own Liquid, so this is not untrusted
   * input in the usual sense — but a cart carries line-item properties and
   * product titles, and Liquid does not escape by default. Not handing any of
   * it to a parser that can execute is the cheap correct habit.
   *
   * @param {string} html Rendered `sections/cart-drawer.liquid`.
   */
  replace(html) {
    const dialog = this.#dialog;
    if (!dialog) return;

    const parsed = new DOMParser().parseFromString(html, "text/html");
    const next = parsed.querySelector(".cart-drawer-section");
    if (!next) return;

    // The dialog element itself survives, so its open state, its position in
    // the top layer and any running transition are all preserved — only the
    // section changes. The announcer beside it is left alone on purpose.
    this.renders += 1;
    const current = dialog.querySelector(".cart-drawer-section");
    const imported = document.importNode(next, true);
    if (current) current.replaceWith(imported);
    else dialog.append(imported);
    this.#holdWallets();

    this.#announce(freeShippingMessage(imported));
    void this.#loadSuggestions();

    // The count lives in the swapped markup, so the header updates from the
    // same response. No second request for a number already in hand.
    const count = next.getAttribute("data-item-count");
    if (count !== null) {
      document.dispatchEvent(
        new CustomEvent("cart:updated", { detail: { itemCount: Number(count) } }),
      );
    }
  }

  /**
   * Says something about the change just made, at the top of the open drawer.
   * It goes with the next change, which re-renders the drawer.
   *
   * @param {string} message
   */
  notify(message) {
    const section = this.#dialog?.querySelector(".cart-drawer-section");
    const notice = document.createElement("p");
    notice.className = "cart-drawer__notice";
    notice.setAttribute("role", "alert");
    notice.textContent = message;
    (section?.querySelector(".cart-drawer__scroll") ?? section)?.prepend(notice);
  }

  /** @type {string} */
  #lastAnnounced = "";

  /** Bumped per request, so a slow response for an older cart is dropped. */
  #suggestionsRequest = 0;

  /**
   * Fills the drawer's suggestions slot from sections/cart-recommendations.liquid
   * (SHO-116), rendered by Shopify's recommendations endpoint for the cart's
   * first line.
   *
   * Markup still comes from Liquid, as everywhere else in this file: the
   * response is parsed inertly and its nodes adopted. A failed request leaves
   * the slot empty. Suggestions are an extra, and must never break the cart.
   */
  async #loadSuggestions() {
    const section = this.#dialog?.querySelector(".cart-drawer-section");
    const slot = section?.querySelector("[data-cart-suggestions]");
    const productId = section?.getAttribute("data-recommend-from");
    if (!slot || !productId) return;

    const request = ++this.#suggestionsRequest;
    const params = new URLSearchParams({
      product_id: productId,
      limit: "10",
      intent: "related",
      section_id: SUGGESTIONS_SECTION,
    });

    try {
      const response = await fetch(`${ROOT}recommendations/products?${params}`);
      if (!response.ok) return;
      const html = await response.text();
      if (request !== this.#suggestionsRequest) return;

      const parsed = new DOMParser().parseFromString(html, "text/html");
      const content = parsed.querySelector(".cart-suggestions");
      slot.replaceChildren(...(content ? [document.importNode(content, true)] : []));
    } catch {
      // Leave the slot as it is; see above.
    }
  }

  /**
   * An empty message (the cart was emptied, so the bar is gone) clears the
   * region without announcing anything. Otherwise the old sentence would linger
   * for a screen reader moving through the drawer.
   *
   * @param {string} message
   */
  #announce(message) {
    if (!this.#announcer || message === this.#lastAnnounced) return;
    this.#lastAnnounced = message;

    // A newer message supersedes one open() is still waiting a frame to
    // write, which would otherwise overwrite this one (an emptied cart would
    // get its old delivery message back). Cancelled before the closed check
    // below: a message held while the drawer is closed must also stop a frame
    // open() scheduled just before it closed.
    if (this.#announceFrame) {
      cancelAnimationFrame(this.#announceFrame);
      this.#announceFrame = 0;
    }

    // A closed dialog is hidden, so a live region inside it isn't announced,
    // and the message would then count as said (review of #27). Held until
    // open() instead.
    if (!this.#dialog?.open) {
      this.#pendingAnnouncement = message;
      return;
    }
    this.#pendingAnnouncement = null;
    this.#announcer.textContent = message;
  }

  /** The frame open() writes a held message in, while it's pending. */
  #announceFrame = 0;

  /**
   * A message from a change made while the drawer was closed, waiting for
   * open().
   *
   * @type {string | null}
   */
  #pendingAnnouncement = null;

  /** How many times the section has been swapped; see newestSections. */
  renders = 0;

  /**
   * @param {number} since `renders` when the change was sent.
   * @param {Record<string, string> | undefined} sections Its answer.
   */
  async #replaceSince(since, sections) {
    const newest = await newestSections(since, sections);
    // Its own answer still beats the drawer from before it.
    this.replace((newest ?? sections)?.[DRAWER_SECTION] ?? "");
  }

  /** Changes sent and not yet answered. */
  #saving = 0;

  /**
   * A wallet button takes the cart straight to payment, so it waits until the
   * cart holds what the shopper asked for.
   */
  #holdWallets() {
    this.querySelector(".cart-drawer__express")?.toggleAttribute(
      "inert",
      this.#saving > 0,
    );
  }

  /**
   * @template T
   * @param {Promise<T>} change
   */
  async #save(change) {
    this.#saving += 1;
    this.#holdWallets();
    try {
      return await change;
    } finally {
      this.#saving -= 1;
      this.#holdWallets();
    }
  }

  /** @param {Event} event */
  #onClick = (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest(".cart-drawer__close")) this.close();
  };

  /**
   * Intercepts the quantity and remove forms.
   *
   * Both are real forms posting to /cart/change, so with JavaScript off they
   * submit and Shopify redirects to the cart page. This turns them into an
   * in-place update.
   *
   * @param {SubmitEvent} event
   */
  #onSubmit = async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    // The checkout form must post normally — that handoff belongs to Shopify.
    if (form.querySelector('[name="checkout"]')) return;

    event.preventDefault();

    await this.#save(
      form.hasAttribute("data-cart-suggestion-add")
        ? this.#addSuggestion(form)
        : this.#changeLine(form),
    );
  };

  /** @param {HTMLFormElement} form */
  async #changeLine(form) {
    const data = new FormData(form);
    const key = String(data.get("id") ?? "");
    if (!key) return;

    try {
      const since = this.renders;
      const result = await changeItem(key, Number(data.get("quantity") ?? 0));
      await this.#replaceSince(since, result.sections);
    } catch (error) {
      // A failed quantity change leaves the drawer showing the previous state,
      // which is accurate — the change did not happen. Reloading would be
      // worse: it would close the drawer and lose the shopper's place. But the
      // shopper is told, as on web and in the app: Shopify's description when
      // it gives one (a quantity rule), otherwise a connection message.
      // Found again by its key: a change that succeeded meanwhile re-rendered
      // the drawer, and `form` may now be a detached copy.
      const line = [...this.querySelectorAll('.cart-line input[name="id"]')]
        .find((input) => input instanceof HTMLInputElement && input.value === key)
        ?.closest(".cart-line");
      const body = line?.querySelector(".cart-line__body");
      if (body) {
        let message = body.querySelector(".cart-line__error");
        if (!message) {
          message = document.createElement("p");
          message.className = "cart-line__error";
          message.setAttribute("role", "alert");
          body.append(message);
        }
        message.textContent =
          (error instanceof CartRefusal && error.message) ||
          this.dataset.changeErrorLabel ||
          "Your cart couldn't be updated. Check your connection and try again.";
      }
    }
  }

  /**
   * One-tap add from a suggestion. The drawer stays open and is re-rendered
   * in place, which also refreshes the suggestions without the one just added.
   *
   * The button stays focusable while the add runs (aria-disabled, not
   * disabled) for the reason given in product-form.js (SHO-134).
   *
   * @param {HTMLFormElement} form
   */
  async #addSuggestion(form) {
    const button = form.querySelector("button");
    if (button?.getAttribute("aria-disabled") === "true") return;
    button?.setAttribute("aria-disabled", "true");

    const variantId = String(new FormData(form).get("id") ?? "");
    try {
      const since = this.renders;
      const result = await addItem(variantId, 1, "");
      await this.#replaceSince(since, result.sections);
      // The re-render replaced the button that had focus, which would leave
      // focus nowhere inside the modal. The drawer's heading takes it: it
      // states the new count, which is also the confirmation a screen reader
      // needs. Matches apps/web's cart-suggestions.tsx.
      const title = this.querySelector(".cart-drawer__title");
      if (title instanceof HTMLElement) {
        title.tabIndex = -1;
        title.focus();
      }
    } catch (error) {
      // The drawer still shows the true state, but the shopper needs to know
      // the tap failed (sold out, a quantity rule): Shopify's description is
      // written for shoppers, as on the product page.
      button?.removeAttribute("aria-disabled");
      const body = form
        .closest(".cart-suggestion")
        ?.querySelector(".cart-suggestion__body");
      if (body) {
        let message = body.querySelector(".cart-suggestion__error");
        if (!message) {
          message = document.createElement("p");
          message.className = "cart-suggestion__error";
          message.setAttribute("role", "alert");
          body.append(message);
        }
        // A refusal's message only: a network failure's is the browser's.
        message.textContent =
          (error instanceof CartRefusal && error.message) ||
          this.dataset.addErrorLabel ||
          "Could not add this to your cart.";
      }
    }
  }
}

customElements.define("cart-drawer", CartDrawer);

/** @returns {CartDrawer | null} */
const drawer = () => document.querySelector("cart-drawer");

export const cartDrawerRenders = () => drawer()?.renders ?? 0;

/**
 * The sections to show for a change that was sent at `since`. If the drawer
 * was redrawn meanwhile, the answer may be older or newer than what's on
 * screen (they can arrive out of order), so the cart is read again.
 *
 * @param {number} since
 * @param {Record<string, string> | undefined} sections
 */
export const newestSections = async (since, sections) =>
  cartDrawerRenders() === since ? sections : (await readCart())?.sections;

export const openCartDrawer = () => drawer()?.open();

/**
 * @param {Record<string, string> | undefined} sections
 */
export const replaceCartDrawer = (sections) => {
  const html = sections?.[DRAWER_SECTION];
  if (html) drawer()?.replace(html);
};

/** @param {string} message */
export const showCartNotice = (message) => drawer()?.notify(message);

/** A gift warning held for the cart page (goToCart in cart-api.js), said once. */
export const showHeldNotice = () => {
  const place = document.querySelector("[data-cart-notice]");
  if (!(place instanceof HTMLElement)) return;
  try {
    const notice = sessionStorage.getItem(CART_NOTICE_KEY);
    if (!notice) return;
    sessionStorage.removeItem(CART_NOTICE_KEY);
    place.hidden = false;
    place.textContent = notice;
  } catch {
    // Storage is off, so nothing was held.
  }
};
showHeldNotice();

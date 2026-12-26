import { Component } from "@theme/component";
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

/**
 * @typedef {Object} VariantData
 * @property {number} id
 * @property {string} title
 * @property {boolean} available
 * @property {string[]} options Option values, in the product's option order.
 * @property {string} price Already formatted by Liquid's `money` filter.
 * @property {number} cents The same price in minor units, for the price per day.
 * @property {{ id: number, title: string, image: string | null } | null} [gift]
 *   Its free gift, in stock; null for none (free-gift.ts).
 * @property {PlanData} oneTime The one-time card.
 * @property {PlanData[]} [plans] The plans it offers, shortest first: app-owned,
 *   and the pack size sets the plan (snippets/variant-plans.liquid).
 */

/**
 * @typedef {Object} PlanData A purchase option's card, built in Liquid
 *   (snippets/plan-card.liquid; purchaseCards in packages/shopify).
 * @property {number | ""} id The selling plan; "" for one-time.
 * @property {string} title "90-day supply", or "One-time purchase".
 * @property {string} detail "3 × 30-day packs, delivered every 90 days".
 * @property {string} perDay "45p a day", "£1.10 a serving".
 * @property {number | null} percent The saving against buying once.
 * @property {number} units Packs per delivery: the quantity added.
 * @property {string} price One delivery, for all its units, formatted by Liquid.
 * @property {number} cents The same in minor units.
 * @property {string} was The same units bought once, formatted.
 * @property {string | null} saving "Save £7.17 a delivery (15%)", or null.
 * @property {boolean} [bestValue] The one plan that saves the most.
 */

/**
 * @typedef {Object} ProductFormRefs
 * @property {HTMLInputElement} [variantId]
 * @property {HTMLInputElement} [quantity]
 * @property {HTMLElement} [price]
 * @property {HTMLElement} [perDay]
 * @property {HTMLElement} [renewal]
 * @property {HTMLElement} [express]
 * @property {HTMLElement} [gift]
 * @property {HTMLElement} [giftTitle]
 * @property {HTMLImageElement} [giftImage]
 * @property {HTMLInputElement} [giftId]
 * @property {HTMLInputElement} [giftParent]
 * @property {HTMLButtonElement} [submit]
 * @property {HTMLElement} [status]
 * @property {HTMLInputElement | HTMLInputElement[]} [optionInput]
 * @property {HTMLFieldSetElement} [plans]
 * @property {HTMLElement} [planList]
 * @property {HTMLElement} [stickyBar]
 * @property {HTMLElement} [stickyDetail]
 * @property {HTMLElement} [stickyRenewal]
 * @property {HTMLButtonElement} [stickySubmit]
 * @property {HTMLElement} [stickyError]
 */

/**
 * Add to cart, progressively enhanced.
 *
 * The form works without this component — it is a real POST to /cart/add that
 * Shopify handles and redirects. Everything here is the improvement: resolving
 * option pills to a variant, and swapping the page reload for a drawer.
 *
 * @extends {Component<ProductFormRefs>}
 */
class ProductForm extends Component {
  /** @type {VariantData[]} */
  #variants = [];

  /**
   * The plan the shopper chose, kept across variant changes.
   *
   * Mirrors `planId` versus `effectivePlanId` in apps/web's add-to-cart-form:
   * moving to a variant that doesn't offer this plan falls back to one-time
   * *without forgetting the choice*, so moving back restores it. "" is one-time.
   */
  #planId = "";

  /** The variant the plan list was last built for, so it is rebuilt only on a
   * real change. Rebuilding on a plan click would destroy the radio the shopper
   * just focused. */
  /** @type {number | null} */
  #plansBuiltFor = null;

  /**
   * The detail of the last `product-form:variant-change`, for a listener that
   * connects after it fired (the restock alert's script can load after this
   * one). undefined until the first sync.
   * @type {{ id: number, title: string, available: boolean } | null | undefined}
   */
  variantDetail = undefined;

  /** An add is in flight. Guards against a double add now that the buttons
   * stay enabled while it runs (see #onSubmit). */
  #adding = false;

  /** @override */
  connectedCallback() {
    super.connectedCallback();

    const json = this.parentElement?.querySelector("[data-product-variants]");
    if (json?.textContent) {
      this.#variants = JSON.parse(json.textContent);
    }

    // Listeners are bound with the component's own signal, so they are removed
    // when the element leaves the DOM without disconnectedCallback tracking
    // anything by hand. See assets/component.js.
    this.addEventListener("change", this.#onChange, { signal: this.signal });
    this.addEventListener("submit", this.#onSubmit, { signal: this.signal });

    const checkedPlan = this.querySelector('input[name="selling_plan"]:checked');
    this.#planId = checkedPlan instanceof HTMLInputElement ? checkedPlan.value : "";

    // When Liquid rendered plans for the initial variant they are already
    // right and are left alone. An empty list (this variant has none) is built
    // here, so the one-time radio exists for when the shopper moves to one that
    // does.
    //
    // Which variant Liquid built them for comes from the markup, never from
    // the variant-id input: browsers restore form fields on Back and reload
    // (Firefox restores hidden inputs too), so the input can already hold a
    // different variant. Trusting it skipped the rebuild, and an add could
    // send one variant's selling plan with another variant's id.
    const rendered = this.refs.planList?.querySelector('input[name="selling_plan"]');
    this.#plansBuiltFor = rendered
      ? Number(this.refs.planList?.dataset.builtFor) || null
      : null;
    this.#sync();
    this.#observeMainButton();
  }

  /**
   * Shows the sticky bar while the main button is off screen, above or below.
   *
   * An IntersectionObserver rather than a scroll threshold, which silently goes
   * wrong when content above the button changes height. Either direction,
   * because on a phone this page is image first with the button near the end;
   * see `useOffScreen` in apps/web's add-to-cart-form, where this was measured.
   */
  #observeMainButton() {
    const { submit, stickyBar } = this.refs;
    if (!submit || !stickyBar) return;

    const small = window.matchMedia("(max-width: 47.99rem)");
    let shown = false;

    // Pad the page so the bar never covers the last of it, only where the bar
    // exists at all (CSS hides it from 48rem up). Re-run when the viewport
    // crosses 48rem (rotating a phone) and when the bar's height changes (an
    // error line), not only when it shows or hides.
    const pad = () => {
      document.body.style.paddingBottom =
        shown && small.matches ? `${stickyBar.offsetHeight}px` : "";
    };

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      shown = !entry.isIntersecting;
      // Going inert drops focus to <body>, the top of the page, if the bar's
      // button had it. The main button is on screen by now, so hand it over.
      if (!shown && stickyBar.contains(document.activeElement)) {
        submit.focus({ preventScroll: true });
      }
      stickyBar.classList.toggle("is-visible", shown);
      stickyBar.inert = !shown;
      pad();
    });
    observer.observe(submit);

    const resize = new ResizeObserver(pad);
    resize.observe(stickyBar);
    // From 48rem up CSS hides the bar, which drops focus to <body> if its
    // button had it. Hand focus to the main button, scrolling to it.
    const breakpoint = () => {
      if (!small.matches && stickyBar.contains(document.activeElement)) submit.focus();
      pad();
    };
    small.addEventListener("change", breakpoint, { signal: this.signal });

    this.signal.addEventListener("abort", () => {
      observer.disconnect();
      resize.disconnect();
      document.body.style.paddingBottom = "";
    });
  }

  /** The option pills, as a flat array regardless of how many there are. */
  get #optionInputs() {
    const refs = this.refs.optionInput;
    if (!refs) return [];
    return Array.isArray(refs) ? refs : [refs];
  }

  /** The checked option values, in the product's option order. */
  get #chosen() {
    return this.#optionInputs
      .filter((input) => input.checked)
      .sort((a, b) => Number(a.dataset.optionPosition) - Number(b.dataset.optionPosition))
      .map((input) => input.value);
  }

  /**
   * Mirrors `findVariantByOptions` in packages/shopify: an exact match on every
   * axis, and no match rather than a guess. A combination that does not exist
   * disables the button instead of silently adding something else.
   *
   * @param {string[]} chosen
   * @returns {VariantData | undefined}
   */
  #find(chosen) {
    return this.#variants.find(
      (variant) =>
        variant.options.length === chosen.length &&
        variant.options.every((value, index) => value === chosen[index]),
    );
  }

  /** @param {Event} event */
  #onChange = (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    if (event.target.name === "selling_plan") this.#planId = event.target.value;
    this.#sync();
  };

  /** Brings every dependent part of the form into step with the selection. */
  #sync() {
    const chosen = this.#chosen;
    // A product with only Shopify's default variant renders no pills, so there
    // is nothing to resolve: its one variant is the match.
    const match = this.#optionInputs.length ? this.#find(chosen) : this.#variants[0];
    const plans = match?.plans ?? [];
    const effectivePlan = plans.find((plan) => String(plan.id) === this.#planId);

    const { variantId, price, submit } = this.refs;

    // Each option's legend shows its current value.
    for (const current of this.querySelectorAll("[data-option-current]")) {
      const value =
        chosen[Number(/** @type {HTMLElement} */ (current).dataset.optionCurrent) - 1];
      current.textContent = value ? `: ${value}` : "";
    }

    if (variantId) variantId.value = match ? String(match.id) : "";

    // The free gift: the offer, and the express button's fields for it.
    const gift = match?.gift ?? null;
    const { gift: giftCard, giftTitle, giftImage, giftId, giftParent } = this.refs;
    if (giftCard) giftCard.hidden = !gift;
    if (giftTitle) giftTitle.textContent = gift?.title ?? "";
    if (giftImage) {
      giftImage.hidden = !gift?.image;
      if (gift?.image) giftImage.src = gift.image;
    }
    for (const [input, value] of /** @type {const} */ ([
      [giftId, gift?.id],
      [giftParent, match?.id],
    ])) {
      if (!input) continue;
      input.disabled = !gift;
      input.value = gift && value ? String(value) : "";
    }
    // The plan sets the quantity: its supply (deliveryQuote in packages/shopify).
    if (this.refs.quantity) this.refs.quantity.value = String(effectivePlan?.units ?? 1);

    // The headline price follows the purchase option, as on web and mobile
    // (SHO-124). The per-option prices in the list were always right.
    if (price && match) {
      price.textContent = effectivePlan?.price ?? match.price;
      // The cards show the price, except for a variant with none.
      price.hidden = plans.length > 0;
    }
    const { perDay, renewal } = this.refs;
    if (perDay) {
      perDay.hidden = !match;
      if (match) perDay.textContent = `${match.oneTime.perDay} ·`;
    }
    // The renewal terms only while a subscription is selected; express
    // checkout only while it isn't (packages/shopify/src/express-checkout.ts).
    if (renewal) renewal.hidden = !effectivePlan;
    if (this.refs.express) this.refs.express.hidden = Boolean(effectivePlan);

    // The button names the deal: "Subscribe and save 15% – £40.68" or
    // "Add to cart – £15.95" (addButtonLabel in packages/shopify).
    const card = effectivePlan ?? match?.oneTime;
    const template = !effectivePlan
      ? submit?.dataset.addLabel
      : effectivePlan.percent
        ? submit?.dataset.subscribeSaveLabel
        : submit?.dataset.subscribeLabel;
    const label = !match
      ? (submit?.dataset.unavailableLabel ?? "Unavailable")
      : match.available
        ? (template ?? "Add to cart – %PRICE%")
            .replace("%PRICE%", card?.price ?? match.price)
            .replace("%PERCENT%", String(effectivePlan?.percent ?? ""))
        : (submit?.dataset.soldOutLabel ?? "Sold out");

    if (submit) {
      submit.disabled = !match || !match.available;
      submit.textContent = label;
    }

    this.#syncSticky(match, effectivePlan, label);

    if ((match?.id ?? null) !== this.#plansBuiltFor) {
      this.#buildPlans(match, plans, effectivePlan);
      this.#plansBuiltFor = match?.id ?? null;
    }

    this.#markSoldOut(chosen);

    // For the restock alert below the form (SHO-118), which follows whichever
    // variant is chosen. An event rather than a reference: the form doesn't
    // need to know the alert exists.
    this.variantDetail = match
      ? { id: match.id, title: match.title, available: match.available }
      : null;
    this.dispatchEvent(
      new CustomEvent("product-form:variant-change", {
        bubbles: true,
        detail: this.variantDetail,
      }),
    );
  }

  /**
   * Rebuilds the purchase options for a variant (SHO-123).
   *
   * Built from JSON with `textContent`, never HTML strings: plan names are
   * merchant data. A variant with no app-owned plans hides the fieldset, and
   * because a hidden radio is still submitted, one-time is re-checked first.
   *
   * @param {VariantData | undefined} match
   * @param {PlanData[]} plans
   * @param {PlanData | undefined} effectivePlan
   */
  #buildPlans(match, plans, effectivePlan) {
    const { plans: fieldset, planList } = this.refs;
    if (!fieldset || !planList) return;

    /**
     * @param {string} tag
     * @param {string} [className]
     * @param {...(Node | string)} children
     */
    const el = (tag, className, ...children) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      node.append(...children);
      return node;
    };
    const hidden = (/** @type {string} */ text) => el("span", "visually-hidden", text);

    /** The same markup as snippets/plan-card.liquid. @param {PlanData} plan */
    const card = (plan) => {
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "selling_plan";
      input.value = String(plan.id);
      input.checked = String(plan.id) === (effectivePlan ? String(effectivePlan.id) : "");

      const name = el(
        "span",
        "product-form__plan-name",
        input,
        " ",
        el("span", "product-form__plan-title", plan.title),
      );
      if (plan.percent) {
        name.append(
          " ",
          el(
            "span",
            "product-form__plan-badge",
            (planList.dataset.savePercent ?? "Save %PERCENT%%").replace(
              "%PERCENT%",
              String(plan.percent),
            ),
          ),
        );
      }

      if (plan.bestValue) {
        name.append(
          " ",
          el(
            "span",
            "product-form__plan-badge product-form__plan-badge--best",
            planList.dataset.bestValue ?? "Best value",
          ),
        );
      }

      const cost = el("span", "product-form__plan-price");
      if (plan.saving) {
        // The one-time price for the same supply, on sale now: a real comparison.
        cost.append(
          el(
            "s",
            "product-form__plan-was",
            hidden(`${planList.dataset.oneTimePriceLabel ?? "One-time price"} `),
            plan.was,
          ),
          hidden(` ${planList.dataset.subscriptionPriceLabel ?? "Subscription price"}`),
        );
      }
      cost.append(el("span", "product-form__plan-now", plan.price));

      const label = el(
        "label",
        "product-form__plan",
        el("span", "product-form__plan-head", name, cost),
        el(
          "span",
          "product-form__plan-detail",
          el("span", "", plan.detail),
          el("span", "product-form__plan-per-day", ` ${plan.perDay}`),
        ),
      );
      if (plan.id !== "") {
        // What subscribing gives, shown on the chosen plan only (CSS :has).
        const perks = [
          plan.saving,
          planList.dataset.perkDelivery,
          planList.dataset.perkCancel,
        ];
        label.append(
          el(
            "ul",
            "product-form__perks",
            ...perks.filter((perk) => perk).map((perk) => el("li", "", String(perk))),
          ),
        );
      }
      return label;
    };

    planList.replaceChildren(...plans.map(card), ...(match ? [card(match.oneTime)] : []));
    fieldset.hidden = plans.length === 0;
  }

  /**
   * Strikes through each pill whose combination, with the other axes as
   * currently chosen, is a real variant that is sold out. The same rule as
   * web; a combination that doesn't exist is not marked (SHO-124).
   *
   * @param {string[]} chosen
   */
  #markSoldOut(chosen) {
    for (const input of this.#optionInputs) {
      const position = Number(input.dataset.optionPosition) - 1;
      const candidate = chosen.map((value, index) =>
        index === position ? input.value : value,
      );
      const variant = this.#find(candidate);
      const soldOut = Boolean(variant && !variant.available);

      const label = input.closest(".product-form__pill");
      label?.classList.toggle("product-form__pill--sold-out", soldOut);
      const note = label?.querySelector("[data-sold-out-note]");
      if (note instanceof HTMLElement) note.hidden = !soldOut;
    }
  }

  /**
   * The sticky bar mirrors the main control from the same #sync call, so it
   * cannot hold a stale copy of the selection.
   *
   * @param {VariantData | undefined} match
   * @param {PlanData | undefined} effectivePlan
   * @param {string} label
   */
  #syncSticky(match, effectivePlan, label) {
    const { stickyBar, stickyDetail, stickyRenewal, stickySubmit } = this.refs;
    if (!stickyBar) return;

    const title = stickyBar.dataset.productTitle ?? "";
    const variantTitle =
      match && match.options.join(" / ") !== "Default Title"
        ? match.options.join(" / ")
        : "";
    const detail = [variantTitle, effectivePlan?.title].filter(Boolean).join(" · ");
    const priceText = match ? (effectivePlan?.price ?? match.price) : "";

    if (stickyDetail) {
      stickyDetail.textContent = [detail, priceText].filter(Boolean).join(" — ");
    }
    if (stickyRenewal) stickyRenewal.hidden = !effectivePlan;
    if (stickySubmit) {
      stickySubmit.disabled = !match || !match.available;
      stickySubmit.textContent = label;
      stickySubmit.setAttribute(
        "aria-label",
        [label, title, variantTitle].filter(Boolean).join(", "),
      );
    }
  }

  /**
   * Adds the pack and its free gift, then opens the drawer on the result.
   *
   * @param {string} variantId
   * @param {number} quantity
   * @param {string} sellingPlanId "" for one-time.
   */
  async #addToCart(variantId, quantity, sellingPlanId) {
    const { status } = this.refs;
    const since = cartDrawerRenders();
    const result = await addItem(variantId, quantity, sellingPlanId);

    // Its free gift, nested under it. A gift that can't be added doesn't fail
    // the add: the product is in the cart (free-gift.ts).
    const gift = this.#variants.find((v) => String(v.id) === variantId)?.gift;
    const outcome = gift
      ? await addGift(variantId, sellingPlanId, String(gift.id))
      : null;
    const notice = giftNotice(outcome?.status, status?.dataset);

    // The gift may be in the cart, and charged for, but the cart couldn't be
    // read again. The drawer from before it would hide that.
    const unsure = outcome?.status === "unconfirmed" && !outcome.cart;
    // The drawer is re-rendered from the response rather than refetched, so
    // the markup a shopper sees is the same Liquid the page would have
    // rendered on a full load. Unless the cart changed during the gift's wait.
    const sections = unsure
      ? null
      : await newestSections(since, (outcome?.cart ?? result).sections);
    // Shopify can save the change yet fail to render the drawer. An old drawer
    // would look as if nothing was added, so go to the cart page instead.
    if (!sections?.["cart-drawer"]) {
      goToCart(notice);
      return;
    }
    replaceCartDrawer(sections);
    openCartDrawer();

    // In the drawer too: it covers this form.
    if (notice) showCartNotice(notice);
    if (status) {
      status.textContent = notice || (status.dataset.addedLabel ?? "Added to your cart.");
    }
  }

  /** @param {SubmitEvent} event */
  #onSubmit = async (event) => {
    event.preventDefault();

    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    const data = new FormData(form);
    const variantId = String(data.get("id") ?? "");
    if (!variantId) return;

    if (this.#adding) return;
    this.#adding = true;

    /*
     * ⚠️ aria-disabled, not disabled, while the add runs (SHO-134). A focused
     * button that becomes disabled drops focus to <body>, and the cart drawer
     * returns focus to whatever had it when it opened, so a keyboard user
     * would land back at the top of the page on closing it. The #adding flag
     * does the job `disabled` used to: no second add.
     */
    const { submit, stickySubmit, status, stickyError } = this.refs;
    const buttons = [submit, stickySubmit].filter((button) => button !== undefined);
    for (const button of buttons) button.setAttribute("aria-disabled", "true");
    if (status) status.textContent = "";
    if (stickyError) {
      stickyError.textContent = "";
      stickyError.hidden = true;
    }

    try {
      await orGoToCart(
        this.#addToCart(
          variantId,
          Number(data.get("quantity") ?? 1),
          String(data.get("selling_plan") ?? ""),
        ),
      );
    } catch (error) {
      // Shopify's `description` is written for shoppers — "All 3 Ski Wax are in
      // your cart." — so it is shown rather than replaced with a generic line.
      // Only a refusal's, though: a network failure's message is the
      // browser's ("Failed to fetch"), untranslated and not for shoppers.
      const message =
        (error instanceof CartRefusal && error.message) ||
        status?.dataset.errorLabel ||
        "Could not update your cart.";
      if (status) status.textContent = message;
      // The status line sits by the main button, off screen whenever the bar
      // is up, so the bar shows the message too. Not a live region: the
      // status line already announces it.
      if (stickyError) {
        stickyError.textContent = message;
        stickyError.hidden = false;
      }
    } finally {
      this.#adding = false;
      for (const button of buttons) button.removeAttribute("aria-disabled");
      // Back to whatever the selection allows, for both buttons, rather than
      // a blanket re-enable.
      this.#sync();
    }
  };
}

customElements.define("product-form", ProductForm);

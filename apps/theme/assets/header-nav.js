import { Component } from "@theme/component";

/**
 * @typedef {Object} HeaderNavRefs
 * @property {HTMLDetailsElement} [shop]
 * @property {HTMLElement} [menu]
 */

/**
 * The header's Shop dropdown and sideways-scrolling menu, the counterpart of
 * apps/web's ShopMenu and SiteNav. Both work without JavaScript; this adds:
 *
 * - the dropdown closes on Escape and on a click elsewhere;
 * - the menu's edge fades while there's more to the right, and the current
 *   collection is brought into view.
 *
 * An element rather than inline scripts, so both come back when the theme
 * editor replaces the header after a setting changes.
 *
 * @extends {Component<HeaderNavRefs>}
 */
class HeaderNav extends Component {
  /** @type {ResizeObserver | undefined} */
  #resizes;

  /** @override */
  connectedCallback() {
    super.connectedCallback();
    const { shop, menu } = this.refs;
    if (shop) this.#closeShop(shop);
    if (menu) this.#watchMenu(menu);
  }

  /** @override */
  disconnectedCallback() {
    super.disconnectedCallback();
    this.#resizes?.disconnect();
  }

  /** @param {HTMLDetailsElement} shop */
  #closeShop(shop) {
    const { signal } = this;
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !shop.open) return;
        shop.open = false;
        shop.querySelector("summary")?.focus();
      },
      { signal },
    );
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.composedPath().includes(shop)) shop.open = false;
      },
      { signal },
    );
  }

  /** @param {HTMLElement} menu */
  #watchMenu(menu) {
    const fade = () => {
      const more = menu.scrollLeft + menu.clientWidth < menu.scrollWidth - 1;
      menu.toggleAttribute("data-overflowing", more);
    };
    // scrollLeft rather than scrollIntoView, which could also scroll the page.
    const current = menu.querySelector('[aria-current="page"]');
    if (current instanceof HTMLElement) {
      const left = current.offsetLeft - menu.offsetLeft;
      const right = left + current.offsetWidth;
      if (left < menu.scrollLeft || right > menu.scrollLeft + menu.clientWidth)
        menu.scrollLeft = left - (menu.clientWidth - current.offsetWidth) / 2;
    }
    menu.addEventListener("scroll", fade, { passive: true, signal: this.signal });
    // Its first call is on the next frame, so this also sets the fade to start.
    this.#resizes = new ResizeObserver(fade);
    this.#resizes.observe(menu);
  }
}

if (!customElements.get("header-nav")) {
  customElements.define("header-nav", HeaderNav);
}

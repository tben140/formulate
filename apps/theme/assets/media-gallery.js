import { Component } from "@theme/component";

/**
 * @typedef {object} Refs
 * @property {HTMLElement} [track] - The scroll-snapping row of images.
 * @property {HTMLButtonElement} [previous] - Previous-image arrow.
 * @property {HTMLButtonElement} [next] - Next-image arrow.
 * @property {HTMLElement} [count] - The "2 / 5" badge, a polite live region.
 * @property {HTMLElement} [countText] - Its screen-reader wording.
 * @property {HTMLElement} [countShort] - Its visible "2 / 5".
 * @property {HTMLButtonElement[] | HTMLButtonElement} [thumbnail] - Thumbnail buttons.
 * @property {HTMLElement} [thumbnails] - The thumbnail strip, hidden until this runs.
 */

/**
 * Product media gallery (sections/product.liquid), matching apps/web's
 * components/product-gallery.tsx.
 *
 * Every image is already in a scroll-snapping track, so without this script the
 * gallery still swipes on touch and scrolls with a trackpad. This adds:
 *
 * - arrows (wider screens) and a position count, which wrap at both ends;
 * - thumbnails that scroll the track to their image, kept in step with
 *   wherever the track has been swiped;
 * - roving tabindex on the thumbnails, so the strip is one Tab stop with
 *   arrow keys between items, the expected pattern for a group of related
 *   controls;
 * - the photos after the first: the second once the first has appeared, the
 *   others as the shopper heads towards them.
 *
 * @extends Component<Refs>
 */
export class MediaGallery extends Component {
  #active = 0;

  /**
   * The slide an arrow or thumbnail asked for, while the smooth scroll to it
   * runs. Scroll events on the way would otherwise round to the slide being
   * left and put the count, the thumbnails and the next arrow press back on
   * it. Cleared when the scroll arrives, or when the shopper takes over.
   *
   * @type {number | null}
   */
  #pending = null;

  /** @override */
  connectedCallback() {
    super.connectedCallback();

    const { track, previous, next, count, thumbnails } = this.refs;
    const slides = this.#slides;
    if (!track || slides.length < 2) return;

    previous?.removeAttribute("hidden");
    next?.removeAttribute("hidden");
    count?.removeAttribute("hidden");
    // Server-rendered, but buttons that do nothing until now, so hidden until
    // they work.
    thumbnails?.removeAttribute("hidden");

    previous?.addEventListener("click", () => this.#show(this.#active - 1), {
      signal: this.signal,
    });
    next?.addEventListener("click", () => this.#show(this.#active + 1), {
      signal: this.signal,
    });
    this.#thumbnails.forEach((thumbnail, index) => {
      thumbnail.addEventListener("click", () => this.#show(index), {
        signal: this.signal,
      });
    });
    track.addEventListener("scroll", this.#handleScroll, {
      passive: true,
      signal: this.signal,
    });
    // A swipe, a wheel or arrow keys on the focused track: the shopper's
    // scroll, not ours.
    for (const type of ["pointerdown", "wheel", "touchstart", "keydown"]) {
      track.addEventListener(
        type,
        () => {
          this.#pending = null;
        },
        { passive: true, signal: this.signal },
      );
    }
    this.addEventListener("keydown", this.#handleKeydown, { signal: this.signal });

    // A pointer over a control, or focus on it, is a head start on its photo.
    for (const type of ["pointerenter", "focus"]) {
      const options = { signal: this.signal };
      previous?.addEventListener(type, () => this.#load(this.#active - 1), options);
      next?.addEventListener(type, () => this.#load(this.#active + 1), options);
      this.#thumbnails.forEach((thumbnail, index) =>
        thumbnail.addEventListener(type, () => this.#load(index), options),
      );
    }
    const first = slides[0]?.querySelector("img");
    if (!first || first.complete) this.#load(1);
    for (const type of ["load", "error"]) {
      first?.addEventListener(type, () => this.#load(1), { signal: this.signal });
    }

    // From where the track is, not slide one: without JavaScript the track
    // already swipes, so the shopper may be on a later image by now.
    this.#mark(this.#scrolledIndex());
  }

  /** The slide the track is scrolled to, clamped to the slides there are. */
  #scrolledIndex() {
    const { track } = this.refs;
    if (!track || track.clientWidth === 0) return 0;
    const index = Math.round(track.scrollLeft / track.clientWidth);
    return Math.min(Math.max(index, 0), this.#slides.length - 1);
  }

  /** @returns {HTMLElement[]} */
  get #slides() {
    return Array.from(this.refs.track?.querySelectorAll(".product__slide") ?? []);
  }

  /** @returns {HTMLButtonElement[]} */
  get #thumbnails() {
    const { thumbnail } = this.refs;
    if (!thumbnail) return [];
    return Array.isArray(thumbnail) ? thumbnail : [thumbnail];
  }

  /**
   * Starts these slides' photos downloading, if they haven't.
   *
   * @param {...number} indexes - wrap at both ends
   */
  #load(...indexes) {
    const slides = this.#slides;
    for (const index of indexes) {
      const slide = slides[(index + slides.length) % slides.length];
      const photo = slide?.querySelector("img[data-srcset]");
      if (!(photo instanceof HTMLImageElement)) continue;
      photo.srcset = photo.dataset.srcset ?? "";
      photo.src = photo.dataset.src ?? "";
      delete photo.dataset.srcset;
      delete photo.dataset.src;
    }
  }

  /** Which image is in view, from the scroll position: swipes, trackpads and buttons alike. */
  #handleScroll = () => {
    if (!this.refs.track) return;
    const clamped = this.#scrolledIndex();
    if (this.#pending !== null) {
      if (clamped !== this.#pending) return;
      this.#pending = null;
    }
    if (clamped !== this.#active) this.#mark(clamped);
  };

  /**
   * Arrow keys move between thumbnails (roving tabindex) and bring the image
   * with them. On the focused track itself the browser scrolls natively.
   *
   * @param {KeyboardEvent} event
   */
  #handleKeydown = (event) => {
    const thumbnails = this.#thumbnails;
    const current = thumbnails.findIndex((t) => t === document.activeElement);
    if (current === -1) return;

    const offset = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (offset === undefined) return;

    event.preventDefault();
    // Wraps at both ends, so the strip is a loop rather than a dead end.
    const target = (current + offset + thumbnails.length) % thumbnails.length;
    this.#show(target);
    thumbnails[target]?.focus();
  };

  /** @param {number} index - wraps at both ends */
  #show(index) {
    const { track } = this.refs;
    const total = this.#slides.length;
    if (!track || total === 0) return;
    const target = (index + total) % total;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.#pending = target;
    track.scrollTo({
      left: target * track.clientWidth,
      behavior: reduced ? "auto" : "smooth",
    });
    this.#mark(target);
  }

  /**
   * Updates the count, the track's label and the thumbnails for `index`.
   *
   * @param {number} index
   */
  #mark(index) {
    this.#active = index;
    if (index > 0) this.#load(index, index + 1, index - 1);
    const total = this.#slides.length;
    const position = (this.dataset.positionText ?? "[index] / [count]")
      .replace("[index]", String(index + 1))
      .replace("[count]", String(total));

    const { track, countText, countShort } = this.refs;
    if (countText) countText.textContent = position;
    if (countShort) countShort.textContent = `${index + 1} / ${total}`;
    track?.setAttribute("aria-label", position);

    this.#thumbnails.forEach((thumbnail, i) => {
      const selected = i === index;
      if (selected) thumbnail.setAttribute("aria-current", "true");
      else thumbnail.removeAttribute("aria-current");
      // Roving tabindex: only the selected thumbnail is reachable by Tab.
      thumbnail.tabIndex = selected ? 0 : -1;
    });
    this.#revealThumbnail(index);
  }

  /**
   * Scrolls the thumbnail strip, and only the strip, so `index` is in view.
   * scrollIntoView would scroll the page too, on load when the strip is below
   * the fold. Measured with getBoundingClientRect, which also holds in RTL.
   *
   * @param {number} index
   */
  #revealThumbnail(index) {
    const { thumbnails: strip } = this.refs;
    const thumbnail = this.#thumbnails[index];
    if (!strip || !thumbnail) return;
    const box = strip.getBoundingClientRect();
    const item = thumbnail.getBoundingClientRect();
    if (item.left < box.left) strip.scrollLeft -= box.left - item.left;
    else if (item.right > box.right) strip.scrollLeft += item.right - box.right;
  }
}

if (!customElements.get("media-gallery")) {
  customElements.define("media-gallery", MediaGallery);
}

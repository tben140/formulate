import "@testing-library/jest-dom/vitest";

import { afterEach } from "vitest";

// jsdom has none of these. The elements only need them to exist.
class ObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
globalThis.IntersectionObserver ??= /** @type {any} */ (ObserverStub);
globalThis.ResizeObserver ??= /** @type {any} */ (ObserverStub);
window.matchMedia ??= (query) =>
  /** @type {MediaQueryList} */ ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });

afterEach(() => {
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
});

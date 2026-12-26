import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

await import("@theme/header-nav");

const mount = () => {
  document.body.innerHTML = `
    <header-nav>
      <details ref="shop"><summary>Shop</summary><a href="/a">By goal</a></details>
      <ul ref="menu">
        <li><a href="/b">Best Sellers</a></li>
        <li><a href="/c" aria-current="page">Cellular</a></li>
      </ul>
    </header-nav>
    <button>Elsewhere</button>`;
  return /** @type {HTMLDetailsElement} */ (document.querySelector("details"));
};

const size = (element, sizes) => {
  for (const [name, value] of Object.entries(sizes))
    Object.defineProperty(element, name, { configurable: true, value });
};

describe("<header-nav>", () => {
  it("closes Shop on Escape, returning focus, and on a click elsewhere", async () => {
    const user = userEvent.setup();
    const shop = mount();
    shop.open = true;
    await user.keyboard("{Escape}");
    expect(shop.open).toBe(false);
    expect(screen.getByText("Shop")).toHaveFocus();

    shop.open = true;
    await user.click(screen.getByText("By goal"));
    expect(shop.open).toBe(true);
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(shop.open).toBe(false);
  });

  it("⚠️ works again after the theme editor replaces the header, once each", async () => {
    const user = userEvent.setup();
    const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
    const old = mount();
    const shop = mount();
    expect(disconnect).toHaveBeenCalledOnce();
    old.open = true;
    shop.open = true;
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(shop.open).toBe(false);
    // The old header's listeners went with it.
    expect(old.open).toBe(true);
  });

  it("brings the current collection into view, and fades while there's more", () => {
    const nav = mount().parentElement;
    const menu = /** @type {HTMLElement} */ (document.querySelector("ul"));
    size(menu, { clientWidth: 200, scrollWidth: 600, offsetLeft: 0 });
    size(screen.getByText("Cellular"), { offsetLeft: 400, offsetWidth: 100 });
    // Moved within the page: connects again, now that it has sizes.
    nav.remove();
    document.body.append(nav);
    expect(menu.scrollLeft).toBe(350);

    menu.dispatchEvent(new Event("scroll"));
    expect(menu).toHaveAttribute("data-overflowing");
    menu.scrollLeft = 400;
    menu.dispatchEvent(new Event("scroll"));
    expect(menu).not.toHaveAttribute("data-overflowing");
  });
});
